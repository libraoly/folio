package library

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"folio/internal/media"
	"folio/internal/store"
	"folio/internal/store/sqlcgen"

	"github.com/google/uuid"
)

const insertAssetIDSQL = `INSERT INTO assets (
    uuid, rev, root_id, rel_path, filename, status, format, mime,
    size_bytes, mtime_ns, xxhash, width, height, orientation, thumbhash,
    captured_at, created_at, updated_at
) VALUES (?, 1, ?, ?, ?, 'online', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
RETURNING id`

const upsertExifSQL = `INSERT INTO asset_exif (
    asset_id, make, model, lens_model, focal_length_mm, focal_length_35mm,
    aperture, shutter_speed, iso, exposure_bias, captured_at, color_space,
    gps_lat, gps_lon, gps_alt, camera_serial, lens_serial
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(asset_id) DO UPDATE SET
    make = excluded.make,
    model = excluded.model,
    lens_model = excluded.lens_model,
    focal_length_mm = excluded.focal_length_mm,
    focal_length_35mm = excluded.focal_length_35mm,
    aperture = excluded.aperture,
    shutter_speed = excluded.shutter_speed,
    iso = excluded.iso,
    exposure_bias = excluded.exposure_bias,
    captured_at = excluded.captured_at,
    color_space = excluded.color_space,
    gps_lat = excluded.gps_lat,
    gps_lon = excluded.gps_lon,
    gps_alt = excluded.gps_alt,
    camera_serial = excluded.camera_serial,
    lens_serial = excluded.lens_serial`

type scanCountTracker struct {
	byRoot       map[int64]*RootCountSnapshot
	orderedIDs   []int64
	totalOnline  int64
	totalMissing int64
}

func newScanCountTracker() scanCountTracker {
	return scanCountTracker{
		byRoot: make(map[int64]*RootCountSnapshot),
	}
}

func (t *scanCountTracker) setFromSnapshot(snaps []RootCountSnapshot, online, missing int64) {
	clear(t.byRoot)
	t.orderedIDs = t.orderedIDs[:0]
	for i := range snaps {
		c := snaps[i]
		t.byRoot[c.RootID] = &c
		t.orderedIDs = append(t.orderedIDs, c.RootID)
	}
	t.totalOnline = online
	t.totalMissing = missing
}

func (t *scanCountTracker) snapshot() []RootCountSnapshot {
	out := make([]RootCountSnapshot, 0, len(t.orderedIDs))
	for _, id := range t.orderedIDs {
		if c := t.byRoot[id]; c != nil {
			out = append(out, *c)
		}
	}
	return out
}

func (t *scanCountTracker) hasExcluded(isExcluded func(int64) bool) bool {
	for _, id := range t.orderedIDs {
		if isExcluded(id) {
			return true
		}
	}
	return false
}

func (t *scanCountTracker) onMissingToOnline(rootID int64) {
	if c := t.byRoot[rootID]; c != nil {
		if c.MissingCount > 0 {
			c.MissingCount--
		}
		c.OnlineCount++
	}
	if t.totalMissing > 0 {
		t.totalMissing--
	}
	t.totalOnline++
}

func (t *scanCountTracker) onRelink(oldRootID, newRootID int64) {
	if c := t.byRoot[oldRootID]; c != nil && c.MissingCount > 0 {
		c.MissingCount--
	}
	if c := t.byRoot[newRootID]; c != nil {
		c.OnlineCount++
	}
	if t.totalMissing > 0 {
		t.totalMissing--
	}
	t.totalOnline++
}

func (t *scanCountTracker) onNewOnline(rootID int64) {
	if c := t.byRoot[rootID]; c != nil {
		c.OnlineCount++
	}
	t.totalOnline++
}

// Step 2b: Early Missing Sweep + unchanged touches before concurrent hash/probe.
// Running the missing sweep right after discovery preserves cross-root relinking
// while allowing subsequent new/changed candidates to stream in micro-batches.
func (r *scanRunner) commitInitialSweep(totalWork int) error {
	now := time.Now().UnixNano()
	r.maxCommitTime = now

	var initialBatch *ScanBatch
	if err := r.withCommitGate(func() error {
		if err := r.ctx.Err(); err != nil {
			return err
		}

		rq := r.sess.readQueries()
		var missingIDs []int64
		for _, wr := range r.walked {
			if !wr.walkClean || r.isExcluded(wr.root.ID) {
				continue
			}
			onlineAssets, err := rq.ListOnlineAssetsByRoot(r.ctx, wr.root.ID)
			if err != nil {
				return fmt.Errorf("list online assets for root %d: %w", wr.root.ID, err)
			}
			for _, oa := range onlineAssets {
				if _, seen := wr.visited[oa.RelPath]; !seen {
					missingIDs = append(missingIDs, oa.ID)
				}
			}
		}

		var touches []preparedFile
		if len(r.earlyTouches) > 0 {
			touches = make([]preparedFile, 0, len(r.earlyTouches))
			for _, t := range r.earlyTouches {
				if !r.isExcluded(t.file.rootID) {
					touches = append(touches, t)
				}
			}
		}

		// Free per-root visited sets and earlyTouches right after initial sweep inspection.
		r.earlyTouches = nil
		for i := range r.walked {
			r.walked[i].visited = nil
		}

		var touchedAssets []sqlcgen.Asset
		var counts []RootCountSnapshot

		needWrite := len(touches) > 0 || len(missingIDs) > 0
		needReadSnapshot := totalWork > 0 || r.opts.OnBatch != nil

		if !needWrite {
			if needReadSnapshot {
				var totalOnline, totalMissing int64
				var snapErr error
				counts, totalOnline, totalMissing, snapErr = queryCountsSnapshot(r.ctx, rq)
				if snapErr != nil {
					return snapErr
				}
				r.counts.setFromSnapshot(counts, totalOnline, totalMissing)
				if totalWork > 0 && r.counts.totalMissing > 0 {
					hashes, hErr := rq.ListMissingAssetHashes(r.ctx)
					if hErr != nil {
						return fmt.Errorf("list missing asset hashes: %w", hErr)
					}
					r.missingHashes = make(map[string]struct{}, len(hashes))
					for _, h := range hashes {
						r.missingHashes[h] = struct{}{}
					}
				}
			}
		} else {
			err := r.sess.Store.WithWriteTxConn(r.ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
				if len(touches) > 0 {
					touchedAssets = make([]sqlcgen.Asset, 0, len(touches))
					for _, t := range touches {
						updated, err := q.TouchAssetOnline(txCtx, sqlcgen.TouchAssetOnlineParams{
							MtimeNs:   t.file.mtimeNs,
							UpdatedAt: now,
							ID:        t.file.existing.ID,
						})
						if err != nil {
							return fmt.Errorf("touch asset %d: %w", t.file.existing.ID, err)
						}
						touchedAssets = append(touchedAssets, updated)
						r.report.Touched++
					}
				}

				if len(missingIDs) > 0 {
					if err := batchMarkAssetsMissing(txCtx, conn, missingIDs, now); err != nil {
						return err
					}
					r.report.Missing += len(missingIDs)
				}

				if needReadSnapshot {
					var totalOnline, totalMissing int64
					var snapErr error
					counts, totalOnline, totalMissing, snapErr = queryCountsSnapshot(txCtx, q)
					if snapErr != nil {
						return snapErr
					}
					r.counts.setFromSnapshot(counts, totalOnline, totalMissing)
					if totalWork > 0 && r.counts.totalMissing > 0 {
						hashes, hErr := q.ListMissingAssetHashes(txCtx)
						if hErr != nil {
							return fmt.Errorf("list missing asset hashes: %w", hErr)
						}
						r.missingHashes = make(map[string]struct{}, len(hashes))
						for _, h := range hashes {
							r.missingHashes[h] = struct{}{}
						}
					}
				}
				return nil
			})
			if err != nil {
				return err
			}
		}

		if r.opts.OnBatch != nil && (len(touchedAssets) > 0 || len(missingIDs) > 0 || totalWork > 0) {
			initialBatch = &ScanBatch{
				Assets:       touchedAssets,
				MissingIDs:   missingIDs,
				Scanned:      0,
				Total:        totalWork,
				Roots:        counts,
				TotalOnline:  r.counts.totalOnline,
				TotalMissing: r.counts.totalMissing,
			}
		}
		return nil
	}); err != nil {
		return err
	}

	if initialBatch != nil {
		r.opts.OnBatch(*initialBatch)
	}
	return nil
}

func batchMarkAssetsMissing(ctx context.Context, conn *sql.Conn, ids []int64, now int64) error {
	const chunkSize = 500
	for start := 0; start < len(ids); start += chunkSize {
		end := min(len(ids), start+chunkSize)
		chunk := ids[start:end]
		args := make([]any, 0, len(chunk)+2)
		args = append(args, now, now)
		for _, id := range chunk {
			args = append(args, id)
		}
		// #nosec G202 -- placeholders generated strictly from slice length.
		q := `UPDATE assets SET status = 'missing', missing_since = ?, updated_at = ? WHERE status = 'online' AND id IN (` + strings.Repeat("?, ", len(chunk)-1) + `?` + `)`
		if _, err := conn.ExecContext(ctx, q, args...); err != nil {
			return fmt.Errorf("batch mark assets missing: %w", err)
		}
	}
	return nil
}

func (r *scanRunner) commitPreparedBatch(cache *media.ThumbCache, toFlush []preparedFile, scannedCount, totalWork int) error {
	var committedAssets []sqlcgen.Asset
	var updatedUUIDs []string
	var counts []RootCountSnapshot
	var batchOnline, batchMissing int64
	commitNow := time.Now().UnixNano()
	if commitNow > r.maxCommitTime {
		r.maxCommitTime = commitNow
	}

	err := r.withCommitGate(func() error {
		if err := r.ctx.Err(); err != nil {
			return err
		}
		activeItems := make([]preparedFile, 0, len(toFlush))
		hasNewCandidate := false
		for _, item := range toFlush {
			if !r.isExcluded(item.file.rootID) {
				if item.action == actionNewCandidate {
					hasNewCandidate = true
				}
				activeItems = append(activeItems, item)
			}
		}
		if len(activeItems) == 0 {
			return nil
		}
		committedAssets = make([]sqlcgen.Asset, 0, len(activeItems))

		return r.sess.Store.WithWriteTxConn(r.ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
			var stmtInsert *sql.Stmt
			var stmtExif *sql.Stmt
			if hasNewCandidate {
				var prepErr error
				stmtInsert, prepErr = conn.PrepareContext(txCtx, insertAssetIDSQL)
				if prepErr != nil {
					return fmt.Errorf("prepare insert asset: %w", prepErr)
				}
				defer func() {
					if stmtInsert != nil {
						_ = stmtInsert.Close()
					}
				}()

				stmtExif, prepErr = conn.PrepareContext(txCtx, upsertExifSQL)
				if prepErr != nil {
					return fmt.Errorf("prepare upsert exif: %w", prepErr)
				}
				defer func() {
					if stmtExif != nil {
						_ = stmtExif.Close()
					}
				}()
			}

			for _, item := range activeItems {
				switch item.action {
				case actionTouch:
					updated, err := r.applyTouch(txCtx, q, item, commitNow)
					if err != nil {
						return err
					}
					committedAssets = append(committedAssets, updated)

				case actionUpdateContent:
					updated, err := r.applyUpdateContent(txCtx, q, item, commitNow)
					if err != nil {
						return err
					}
					committedAssets = append(committedAssets, updated)
					updatedUUIDs = append(updatedUUIDs, updated.Uuid)
					r.report.UpdatedUUIDs = append(r.report.UpdatedUUIDs, updated.Uuid)

				case actionNewCandidate:
					asset, err := r.applyNewCandidate(txCtx, q, stmtInsert, stmtExif, item, commitNow)
					if err != nil {
						return err
					}
					committedAssets = append(committedAssets, asset)
				}
			}

			if stmtInsert != nil {
				if err := stmtInsert.Close(); err != nil {
					return fmt.Errorf("close insert stmt: %w", err)
				}
				stmtInsert = nil
			}
			if stmtExif != nil {
				if err := stmtExif.Close(); err != nil {
					return fmt.Errorf("close exif stmt: %w", err)
				}
				stmtExif = nil
			}

			if r.opts.OnBatch != nil && len(committedAssets) > 0 {
				if r.counts.hasExcluded(r.isExcluded) {
					var totalOnline, totalMissing int64
					var snapErr error
					counts, totalOnline, totalMissing, snapErr = queryCountsSnapshot(txCtx, q)
					if snapErr != nil {
						return snapErr
					}
					r.counts.setFromSnapshot(counts, totalOnline, totalMissing)
				} else {
					counts = r.counts.snapshot()
				}
				batchOnline = r.counts.totalOnline
				batchMissing = r.counts.totalMissing
			}
			return nil
		})
	})
	if err != nil {
		return err
	}

	if len(updatedUUIDs) > 0 {
		if invErr := cache.InvalidateAssets(updatedUUIDs); invErr != nil {
			r.reportMu.Lock()
			r.report.Errors = append(r.report.Errors, fmt.Sprintf("invalidate thumbs: %v", invErr))
			r.reportMu.Unlock()
		}
	}
	if r.opts.OnBatch != nil && len(committedAssets) > 0 {
		r.opts.OnBatch(ScanBatch{
			Assets:       committedAssets,
			Scanned:      scannedCount,
			Total:        totalWork,
			Roots:        counts,
			TotalOnline:  batchOnline,
			TotalMissing: batchMissing,
		})
	}
	return nil
}

func (r *scanRunner) applyTouch(txCtx context.Context, q *sqlcgen.Queries, item preparedFile, commitNow int64) (sqlcgen.Asset, error) {
	updated, err := q.TouchAssetOnline(txCtx, sqlcgen.TouchAssetOnlineParams{
		MtimeNs:   item.file.mtimeNs,
		UpdatedAt: commitNow,
		ID:        item.file.existing.ID,
	})
	if err != nil {
		return sqlcgen.Asset{}, fmt.Errorf("touch asset %d: %w", item.file.existing.ID, err)
	}
	if item.file.existing.Status == "missing" {
		r.counts.onMissingToOnline(item.file.rootID)
	}
	r.report.Touched++
	return updated, nil
}

func (r *scanRunner) applyUpdateContent(txCtx context.Context, q *sqlcgen.Queries, item preparedFile, commitNow int64) (sqlcgen.Asset, error) {
	var override *sqlcgen.AssetExifOverride
	ov, ovErr := q.GetAssetExifOverride(txCtx, item.file.existing.ID)
	if ovErr == nil {
		override = &ov
	} else if !store.IsNotFound(ovErr) {
		return sqlcgen.Asset{}, fmt.Errorf("get exif override %d: %w", item.file.existing.ID, ovErr)
	}

	capturedAt := ResolveCapturedAt(item.file.mtimeNs, item.probe.Exif.CapturedAt, override)
	updated, err := q.UpdateAssetContent(txCtx, sqlcgen.UpdateAssetContentParams{
		Format:      item.file.format,
		Mime:        item.file.mime,
		SizeBytes:   item.file.size,
		MtimeNs:     item.file.mtimeNs,
		Xxhash:      item.hash,
		Width:       item.probe.Width,
		Height:      item.probe.Height,
		Orientation: item.probe.Orientation,
		Thumbhash:   item.probe.Thumbhash,
		CapturedAt:  capturedAt,
		UpdatedAt:   commitNow,
		ID:          item.file.existing.ID,
	})
	if err != nil {
		return sqlcgen.Asset{}, fmt.Errorf("update asset %d: %w", item.file.existing.ID, err)
	}
	if err := q.UpsertAssetExif(txCtx, upsertExifParams(item.file.existing.ID, item.probe.Exif)); err != nil {
		return sqlcgen.Asset{}, fmt.Errorf("upsert exif %d: %w", item.file.existing.ID, err)
	}
	if item.file.existing.Status == "missing" {
		r.counts.onMissingToOnline(item.file.rootID)
	}
	r.report.Updated++
	return updated, nil
}

func (r *scanRunner) applyNewCandidate(
	txCtx context.Context,
	q *sqlcgen.Queries,
	stmtInsert *sql.Stmt,
	stmtExif *sql.Stmt,
	item preparedFile,
	commitNow int64,
) (sqlcgen.Asset, error) {
	mayHaveMissing := r.counts.totalMissing > 0
	if mayHaveMissing && r.missingHashes != nil {
		_, mayHaveMissing = r.missingHashes[item.hash]
	}
	if mayHaveMissing {
		missingMatches, err := q.FindMissingAssetsByHash(txCtx, item.hash)
		if err != nil {
			return sqlcgen.Asset{}, fmt.Errorf("find missing by hash %s: %w", item.hash, err)
		}
		if match, ok := pickMissingMatch(missingMatches, item.file.rootID, item.file.filename); ok {
			relinked, err := q.RelinkAsset(txCtx, sqlcgen.RelinkAssetParams{
				RootID:    item.file.rootID,
				RelPath:   item.file.relPath,
				Filename:  item.file.filename,
				MtimeNs:   item.file.mtimeNs,
				UpdatedAt: commitNow,
				ID:        match.ID,
			})
			if err != nil {
				return sqlcgen.Asset{}, fmt.Errorf("relink asset %d: %w", match.ID, err)
			}
			r.counts.onRelink(match.RootID, item.file.rootID)
			r.report.Relinked++
			return relinked, nil
		}
	}

	id, err := uuid.NewV7()
	if err != nil {
		return sqlcgen.Asset{}, fmt.Errorf("generate asset uuid: %w", err)
	}
	uuidStr := id.String()
	capturedAt := ResolveCapturedAt(item.file.mtimeNs, item.probe.Exif.CapturedAt, nil)
	var assetID int64
	if err := stmtInsert.QueryRowContext(txCtx,
		uuidStr,
		item.file.rootID,
		item.file.relPath,
		item.file.filename,
		item.file.format,
		item.file.mime,
		item.file.size,
		item.file.mtimeNs,
		item.hash,
		item.probe.Width,
		item.probe.Height,
		item.probe.Orientation,
		item.probe.Thumbhash,
		capturedAt,
		commitNow,
		commitNow,
	).Scan(&assetID); err != nil {
		return sqlcgen.Asset{}, fmt.Errorf("insert asset %s: %w", item.file.relPath, err)
	}
	ex := item.probe.Exif
	if _, err := stmtExif.ExecContext(txCtx,
		assetID,
		ex.Make,
		ex.Model,
		ex.LensModel,
		ex.FocalLengthMM,
		ex.FocalLength35MM,
		ex.Aperture,
		ex.ShutterSpeed,
		ex.ISO,
		ex.ExposureBias,
		ex.CapturedAt,
		ex.ColorSpace,
		ex.GPSLat,
		ex.GPSLon,
		ex.GPSAlt,
		ex.CameraSerial,
		ex.LensSerial,
	); err != nil {
		return sqlcgen.Asset{}, fmt.Errorf("upsert exif %d: %w", assetID, err)
	}
	r.counts.onNewOnline(item.file.rootID)
	r.report.NewAssets++
	return sqlcgen.Asset{
		ID:          assetID,
		Uuid:        uuidStr,
		Rev:         1,
		RootID:      item.file.rootID,
		RelPath:     item.file.relPath,
		Filename:    item.file.filename,
		Status:      "online",
		Format:      item.file.format,
		Mime:        item.file.mime,
		SizeBytes:   item.file.size,
		MtimeNs:     item.file.mtimeNs,
		Xxhash:      item.hash,
		Width:       item.probe.Width,
		Height:      item.probe.Height,
		Orientation: item.probe.Orientation,
		Thumbhash:   item.probe.Thumbhash,
		PickStatus:  "none",
		CapturedAt:  capturedAt,
		CreatedAt:   commitNow,
		UpdatedAt:   commitNow,
	}, nil
}

func queryCountsSnapshot(ctx context.Context, q *sqlcgen.Queries) ([]RootCountSnapshot, int64, int64, error) {
	rows, err := q.ListRootsWithCounts(ctx)
	if err != nil {
		return nil, 0, 0, fmt.Errorf("list roots with counts: %w", err)
	}
	snapshots := make([]RootCountSnapshot, 0, len(rows))
	var totalOnline, totalMissing int64
	for _, r := range rows {
		snapshots = append(snapshots, RootCountSnapshot{
			RootID:       r.ID,
			Status:       r.Status,
			OnlineCount:  r.OnlineCount,
			MissingCount: r.MissingCount,
		})
		totalOnline += r.OnlineCount
		totalMissing += r.MissingCount
	}
	return snapshots, totalOnline, totalMissing, nil
}

func pickMissingMatch(candidates []sqlcgen.FindMissingAssetsByHashRow, rootID int64, filename string) (sqlcgen.FindMissingAssetsByHashRow, bool) {
	if len(candidates) == 0 {
		return sqlcgen.FindMissingAssetsByHashRow{}, false
	}
	best := candidates[0]
	for _, c := range candidates[1:] {
		if betterMissingMatch(c, best, rootID, filename) {
			best = c
		}
	}
	return best, true
}

func betterMissingMatch(a, b sqlcgen.FindMissingAssetsByHashRow, rootID int64, filename string) bool {
	aSameRoot := a.RootID == rootID
	bSameRoot := b.RootID == rootID
	if aSameRoot != bSameRoot {
		return aSameRoot
	}
	aSameName := a.Filename == filename
	bSameName := b.Filename == filename
	if aSameName != bSameName {
		return aSameName
	}
	if a.MissingSince.Int64 != b.MissingSince.Int64 {
		return a.MissingSince.Int64 > b.MissingSince.Int64
	}
	return a.ID < b.ID
}
