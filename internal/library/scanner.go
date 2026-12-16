package library

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"sync"
	"time"

	"folio/internal/media"
	"folio/internal/store"
	"folio/internal/store/sqlcgen"

	"github.com/google/uuid"
	"golang.org/x/sync/errgroup"
)

const (
	defaultScanBatchSize     = 50
	defaultScanBatchInterval = 200 * time.Millisecond
)

var errRootExcluded = errors.New("root excluded during scan")

// RootCountSnapshot captures per-root status and online/missing counts after a commit.
type RootCountSnapshot struct {
	RootID       int64
	Status       string
	OnlineCount  int64
	MissingCount int64
}

// ScanBatch carries an incremental micro-batch committed during a scan.
type ScanBatch struct {
	Assets       []sqlcgen.Asset
	MissingIDs   []int64
	Scanned      int
	Total        int
	Roots        []RootCountSnapshot
	TotalOnline  int64
	TotalMissing int64
}

// ScanOptions configures which roots to scan, concurrency, streaming, and dynamic exclusion.
type ScanOptions struct {
	RootIDs         []int64
	Workers         int
	BatchSize       int
	BatchInterval   time.Duration
	IsRootExcluded  func(rootID int64) bool
	RootContext     func(rootID int64) context.Context
	OnRootsResolved func(rootIDs []int64)
	OnBatch         func(batch ScanBatch)
	CommitGate      *sync.Mutex
}

// ScanReport summarizes changes applied by a scan run.
type ScanReport struct {
	OnlineRoots    int
	OfflineRoots   int
	NewAssets      int
	Relinked       int
	Updated        int
	Touched        int
	Missing        int
	UpdatedUUIDs   []string
	ScannedRootIDs []int64
	Errors         []string
}

type walkFile struct {
	rootID   int64
	absPath  string
	relPath  string
	filename string
	format   string
	mime     string
	size     int64
	mtimeNs  int64
	existing *sqlcgen.ListScanAssetsByRootRow
}

type preparedFile struct {
	file   walkFile
	hash   string
	probe  ProbeResult
	action scanAction
}

type scanAction int

const (
	actionTouch scanAction = iota
	actionUpdateContent
	actionNewCandidate
)

type walkedRoot struct {
	root      sqlcgen.Root
	walkClean bool
	visited   map[string]struct{}
}

// Scan runs the streaming two-phase Lightroom-style folder scan across
// registered roots in scope while holding a background job reference on the session.
func (s *Session) Scan(ctx context.Context, prober FileProber, opts ScanOptions) (ScanReport, error) {
	if prober == nil {
		prober = BasicImageProber{}
	}
	if err := s.acquireFollowOnJob(); err != nil {
		return ScanReport{}, err
	}
	defer s.ReleaseJob()

	var report ScanReport
	var reportMu sync.Mutex

	isExcluded := func(rootID int64) bool {
		return opts.IsRootExcluded != nil && opts.IsRootExcluded(rootID)
	}
	rootCtxFor := func(rootID int64) context.Context {
		if opts.RootContext != nil {
			if rCtx := opts.RootContext(rootID); rCtx != nil {
				return rCtx
			}
		}
		return ctx
	}
	withCommitGate := func(fn func() error) error {
		if opts.CommitGate != nil {
			opts.CommitGate.Lock()
			defer opts.CommitGate.Unlock()
		}
		return fn()
	}

	allRoots, err := s.readQueries().ListRoots(ctx)
	if err != nil {
		return report, fmt.Errorf("list roots: %w", err)
	}
	candidates := filterRoots(allRoots, opts.RootIDs)
	roots := make([]sqlcgen.Root, 0, len(candidates))
	resolvedIDs := make([]int64, 0, len(candidates))
	for _, r := range candidates {
		if isExcluded(r.ID) {
			continue
		}
		roots = append(roots, r)
		resolvedIDs = append(resolvedIDs, r.ID)
	}
	if opts.OnRootsResolved != nil {
		opts.OnRootsResolved(resolvedIDs)
	}
	if len(roots) == 0 {
		return report, nil
	}

	// Step 1: Check root availability before walking. Offline roots keep all
	// indexed records intact and skip the missing sweep.
	var onlineRoots []sqlcgen.Root
	for _, root := range roots {
		if err := ctx.Err(); err != nil {
			return report, err
		}
		if isExcluded(root.ID) {
			continue
		}
		info, statErr := os.Stat(root.AbsPath)
		if statErr != nil || !info.IsDir() {
			if err := withCommitGate(func() error {
				if err := ctx.Err(); err != nil {
					return err
				}
				if isExcluded(root.ID) {
					return errRootExcluded
				}
				return s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
					return q.UpdateRootStatus(txCtx, sqlcgen.UpdateRootStatusParams{
						Status: "offline",
						ID:     root.ID,
					})
				})
			}); err != nil {
				if errors.Is(err, errRootExcluded) {
					continue
				}
				return report, fmt.Errorf("mark root %d offline: %w", root.ID, err)
			}
			report.OfflineRoots++
			continue
		}
		if root.Status != "online" {
			if err := withCommitGate(func() error {
				if err := ctx.Err(); err != nil {
					return err
				}
				if isExcluded(root.ID) {
					return errRootExcluded
				}
				return s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
					return q.UpdateRootStatus(txCtx, sqlcgen.UpdateRootStatusParams{
						Status: "online",
						ID:     root.ID,
					})
				})
			}); err != nil {
				if errors.Is(err, errRootExcluded) {
					continue
				}
				return report, fmt.Errorf("mark root %d online: %w", root.ID, err)
			}
			root.Status = "online"
		}
		onlineRoots = append(onlineRoots, root)
		report.OnlineRoots++
	}

	if len(onlineRoots) == 0 {
		return report, nil
	}

	// Step 2a: Discovery walk across all non-excluded online roots (stat only).
	walked := make([]walkedRoot, 0, len(onlineRoots))
	var earlyTouches []preparedFile
	var work []walkFile

	for _, root := range onlineRoots {
		if err := ctx.Err(); err != nil {
			return report, err
		}
		if isExcluded(root.ID) {
			continue
		}
		existingList, err := s.readQueries().ListScanAssetsByRoot(ctx, root.ID)
		if err != nil {
			if isExcluded(root.ID) {
				continue
			}
			return report, fmt.Errorf("load root %d assets: %w", root.ID, err)
		}
		existingByRel := make(map[string]sqlcgen.ListScanAssetsByRootRow, len(existingList))
		for _, a := range existingList {
			existingByRel[a.RelPath] = a
		}

		wr := walkedRoot{
			root:      root,
			walkClean: true,
			visited:   make(map[string]struct{}),
		}
		var rootTouches []preparedFile
		var rootWork []walkFile
		var rootWalkErrors []string

		walkErr := filepath.WalkDir(root.AbsPath, func(p string, d fs.DirEntry, err error) error {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if isExcluded(root.ID) {
				return errRootExcluded
			}
			if err != nil {
				wr.walkClean = false
				rootWalkErrors = append(rootWalkErrors, fmt.Sprintf("walk %s: %v", p, err))
				if d != nil && d.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if p == root.AbsPath {
				return nil
			}
			if ShouldIgnore(d.Name(), d.Type()) {
				if d.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if d.IsDir() {
				return nil
			}

			format, mime, ok := ClassifyFormat(d.Name())
			if !ok {
				return nil
			}

			rel, err := filepath.Rel(root.AbsPath, p)
			if err != nil {
				wr.walkClean = false
				rootWalkErrors = append(rootWalkErrors, fmt.Sprintf("rel path %s: %v", p, err))
				return nil
			}
			relPath := filepath.ToSlash(rel)
			wr.visited[relPath] = struct{}{}

			info, err := d.Info()
			if err != nil {
				wr.walkClean = false
				rootWalkErrors = append(rootWalkErrors, fmt.Sprintf("stat %s: %v", p, err))
				return nil
			}
			size := info.Size()
			mtimeNs := info.ModTime().UnixNano()

			if existing, ok := existingByRel[relPath]; ok {
				if existing.SizeBytes == size && existing.MtimeNs == mtimeNs {
					if existing.Status != "online" {
						rootTouches = append(rootTouches, preparedFile{
							file:   walkFile{rootID: root.ID, relPath: relPath, mtimeNs: mtimeNs, existing: &existing},
							action: actionTouch,
						})
					}
					return nil
				}
				existingCopy := existing
				rootWork = append(rootWork, walkFile{
					rootID:   root.ID,
					absPath:  p,
					relPath:  relPath,
					filename: d.Name(),
					format:   format,
					mime:     mime,
					size:     size,
					mtimeNs:  mtimeNs,
					existing: &existingCopy,
				})
				return nil
			}

			rootWork = append(rootWork, walkFile{
				rootID:   root.ID,
				absPath:  p,
				relPath:  relPath,
				filename: d.Name(),
				format:   format,
				mime:     mime,
				size:     size,
				mtimeNs:  mtimeNs,
			})
			return nil
		})
		if errors.Is(walkErr, errRootExcluded) || isExcluded(root.ID) {
			continue
		}
		if walkErr != nil {
			return report, walkErr
		}

		report.Errors = append(report.Errors, rootWalkErrors...)
		earlyTouches = append(earlyTouches, rootTouches...)
		work = append(work, rootWork...)
		walked = append(walked, wr)
	}

	// Filter work by non-excluded roots and sort newest-first (mtime DESC) so
	// streaming inserts land in natural grid order without jumping the top row.
	filteredWork := work[:0]
	for _, wf := range work {
		if !isExcluded(wf.rootID) {
			filteredWork = append(filteredWork, wf)
		}
	}
	work = filteredWork
	slices.SortFunc(work, func(a, b walkFile) int {
		if c := cmp.Compare(b.mtimeNs, a.mtimeNs); c != 0 {
			return c
		}
		if c := cmp.Compare(a.rootID, b.rootID); c != 0 {
			return c
		}
		return cmp.Compare(a.relPath, b.relPath)
	})
	totalWork := len(work)

	// Step 2b: Early Missing Sweep + unchanged touches before concurrent hash/probe.
	// Running the missing sweep right after discovery preserves cross-root relinking
	// while allowing subsequent new/changed candidates to stream in micro-batches.
	var initialBatch *ScanBatch
	countsByRoot := make(map[int64]*RootCountSnapshot)
	var orderedRootIDs []int64
	var totalOnline, totalMissing int64
	setCountsFromSnapshot := func(snaps []RootCountSnapshot, online, missing int64) {
		clear(countsByRoot)
		orderedRootIDs = orderedRootIDs[:0]
		for i := range snaps {
			c := snaps[i]
			countsByRoot[c.RootID] = &c
			orderedRootIDs = append(orderedRootIDs, c.RootID)
		}
		totalOnline = online
		totalMissing = missing
	}
	snapshotCounts := func() []RootCountSnapshot {
		out := make([]RootCountSnapshot, 0, len(orderedRootIDs))
		for _, id := range orderedRootIDs {
			if c := countsByRoot[id]; c != nil {
				out = append(out, *c)
			}
		}
		return out
	}

	now := time.Now().UnixNano()
	maxCommitTime := now
	if err := withCommitGate(func() error {
		if err := ctx.Err(); err != nil {
			return err
		}
		var touchedAssets []sqlcgen.Asset
		var missingIDs []int64
		var counts []RootCountSnapshot

		err := s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
			for _, t := range earlyTouches {
				if isExcluded(t.file.rootID) {
					continue
				}
				updated, err := q.TouchAssetOnline(txCtx, sqlcgen.TouchAssetOnlineParams{
					MtimeNs:   t.file.mtimeNs,
					UpdatedAt: now,
					ID:        t.file.existing.ID,
				})
				if err != nil {
					return fmt.Errorf("touch asset %d: %w", t.file.existing.ID, err)
				}
				touchedAssets = append(touchedAssets, updated)
				report.Touched++
			}

			for _, wr := range walked {
				if !wr.walkClean || isExcluded(wr.root.ID) {
					continue
				}
				onlineAssets, err := q.ListOnlineAssetsByRoot(txCtx, wr.root.ID)
				if err != nil {
					return fmt.Errorf("list online assets for root %d: %w", wr.root.ID, err)
				}
				for _, oa := range onlineAssets {
					if _, seen := wr.visited[oa.RelPath]; seen {
						continue
					}
					if err := q.MarkAssetMissing(txCtx, sqlcgen.MarkAssetMissingParams{
						MissingSince: sql.NullInt64{Int64: now, Valid: true},
						UpdatedAt:    now,
						ID:           oa.ID,
					}); err != nil {
						return fmt.Errorf("mark asset %d missing: %w", oa.ID, err)
					}
					missingIDs = append(missingIDs, oa.ID)
					report.Missing++
				}
			}

			if totalWork > 0 || opts.OnBatch != nil {
				var snapErr error
				counts, totalOnline, totalMissing, snapErr = queryCountsSnapshot(txCtx, q)
				if snapErr != nil {
					return snapErr
				}
				setCountsFromSnapshot(counts, totalOnline, totalMissing)
			}
			return nil
		})
		if err != nil {
			return err
		}

		if opts.OnBatch != nil && (len(touchedAssets) > 0 || len(missingIDs) > 0 || totalWork > 0) {
			initialBatch = &ScanBatch{
				Assets:       touchedAssets,
				MissingIDs:   missingIDs,
				Scanned:      0,
				Total:        totalWork,
				Roots:        counts,
				TotalOnline:  totalOnline,
				TotalMissing: totalMissing,
			}
		}
		return nil
	}); err != nil {
		return report, err
	}
	if initialBatch != nil {
		opts.OnBatch(*initialBatch)
	}

	// Step 2c: Concurrent Hash + Probe and streaming micro-batch commits.
	if totalWork > 0 {
		workers := opts.Workers
		if workers <= 0 {
			workers = max(2, min(runtime.GOMAXPROCS(0), 6))
		}
		batchSize := opts.BatchSize
		if batchSize <= 0 {
			batchSize = defaultScanBatchSize
		}
		batchInterval := opts.BatchInterval
		if batchInterval <= 0 {
			batchInterval = defaultScanBatchInterval
		}

		eg, egCtx := errgroup.WithContext(ctx)
		workCh := make(chan walkFile)
		preparedCh := make(chan preparedFile, batchSize*2)

		eg.Go(func() error {
			defer close(workCh)
			for _, item := range work {
				if isExcluded(item.rootID) {
					continue
				}
				select {
				case workCh <- item:
				case <-egCtx.Done():
					return egCtx.Err()
				}
			}
			return nil
		})

		for range workers {
			eg.Go(func() error {
				fh := newFileHasher()
				for wf := range workCh {
					if err := egCtx.Err(); err != nil {
						return err
					}
					if isExcluded(wf.rootID) {
						continue
					}

					hashHex, actualSize, err := fh.HashFile(wf.absPath)
					if err != nil {
						if isExcluded(wf.rootID) {
							continue
						}
						if egCtx.Err() != nil {
							return egCtx.Err()
						}
						reportMu.Lock()
						report.Errors = append(report.Errors, fmt.Sprintf("hash %s: %v", wf.absPath, err))
						markRootUnclean(walked, wf.rootID)
						reportMu.Unlock()
						continue
					}
					wf.size = actualSize

					if wf.existing != nil && wf.existing.Xxhash == hashHex {
						prep := preparedFile{
							file:   wf,
							hash:   hashHex,
							action: actionTouch,
						}
						select {
						case preparedCh <- prep:
							continue
						case <-egCtx.Done():
							return egCtx.Err()
						}
					}

					if err := egCtx.Err(); err != nil {
						return err
					}
					if isExcluded(wf.rootID) {
						continue
					}

					rCtx := rootCtxFor(wf.rootID)
					probeCtx, cancelProbe := context.WithCancel(rCtx)
					stopAfter := context.AfterFunc(egCtx, cancelProbe)
					probeRes, err := prober.Probe(probeCtx, wf.absPath, wf.format)
					stopAfter()
					cancelProbe()

					if err != nil {
						if isExcluded(wf.rootID) {
							continue
						}
						if egCtx.Err() != nil {
							return egCtx.Err()
						}
						if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
							return err
						}
						reportMu.Lock()
						report.Errors = append(report.Errors, fmt.Sprintf("probe %s: %v", wf.absPath, err))
						reportMu.Unlock()
						probeRes = ProbeResult{Orientation: 1}
					}
					if isExcluded(wf.rootID) {
						continue
					}
					if probeRes.Orientation < 1 || probeRes.Orientation > 8 {
						probeRes.Orientation = 1
					}

					prep := preparedFile{
						file:  wf,
						hash:  hashHex,
						probe: probeRes,
					}
					if wf.existing != nil {
						prep.action = actionUpdateContent
					} else {
						prep.action = actionNewCandidate
					}

					select {
					case preparedCh <- prep:
					case <-egCtx.Done():
						return egCtx.Err()
					}
				}
				return nil
			})
		}

		workerDoneCh := make(chan error, 1)
		go func() {
			err := eg.Wait()
			close(preparedCh)
			workerDoneCh <- err
		}()

		cache := media.NewThumbCache(s.ThumbsDir)
		var batch []preparedFile
		scannedCount := 0
		var timer *time.Timer
		var timerCh <-chan time.Time

		stopTimer := func() {
			if timer != nil {
				if !timer.Stop() {
					select {
					case <-timer.C:
					default:
					}
				}
				timerCh = nil
			}
		}

		flushBatch := func() error {
			stopTimer()
			if len(batch) == 0 {
				return nil
			}
			scannedCount = min(totalWork, scannedCount+len(batch))
			toFlush := batch
			batch = nil

			var committedAssets []sqlcgen.Asset
			var updatedUUIDs []string
			var counts []RootCountSnapshot
			var batchOnline, batchMissing int64
			commitNow := time.Now().UnixNano()
			if commitNow > maxCommitTime {
				maxCommitTime = commitNow
			}

			err := withCommitGate(func() error {
				if err := ctx.Err(); err != nil {
					return err
				}
				var activeItems []preparedFile
				hasNewCandidate := false
				for _, item := range toFlush {
					if !isExcluded(item.file.rootID) {
						if item.action == actionNewCandidate {
							hasNewCandidate = true
						}
						activeItems = append(activeItems, item)
					}
				}
				if len(activeItems) == 0 {
					return nil
				}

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

				return s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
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
							updated, err := q.TouchAssetOnline(txCtx, sqlcgen.TouchAssetOnlineParams{
								MtimeNs:   item.file.mtimeNs,
								UpdatedAt: commitNow,
								ID:        item.file.existing.ID,
							})
							if err != nil {
								return fmt.Errorf("touch asset %d: %w", item.file.existing.ID, err)
							}
							if item.file.existing.Status == "missing" {
								if c := countsByRoot[item.file.rootID]; c != nil {
									if c.MissingCount > 0 {
										c.MissingCount--
									}
									c.OnlineCount++
								}
								if totalMissing > 0 {
									totalMissing--
								}
								totalOnline++
							}
							committedAssets = append(committedAssets, updated)
							report.Touched++

						case actionUpdateContent:
							var override *sqlcgen.AssetExifOverride
							ov, ovErr := q.GetAssetExifOverride(txCtx, item.file.existing.ID)
							if ovErr == nil {
								override = &ov
							} else if !store.IsNotFound(ovErr) {
								return fmt.Errorf("get exif override %d: %w", item.file.existing.ID, ovErr)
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
								return fmt.Errorf("update asset %d: %w", item.file.existing.ID, err)
							}
							if err := q.UpsertAssetExif(txCtx, upsertExifParams(item.file.existing.ID, item.probe.Exif)); err != nil {
								return fmt.Errorf("upsert exif %d: %w", item.file.existing.ID, err)
							}
							if item.file.existing.Status == "missing" {
								if c := countsByRoot[item.file.rootID]; c != nil {
									if c.MissingCount > 0 {
										c.MissingCount--
									}
									c.OnlineCount++
								}
								if totalMissing > 0 {
									totalMissing--
								}
								totalOnline++
							}
							committedAssets = append(committedAssets, updated)
							updatedUUIDs = append(updatedUUIDs, updated.Uuid)
							report.UpdatedUUIDs = append(report.UpdatedUUIDs, updated.Uuid)
							report.Updated++

						case actionNewCandidate:
							if totalMissing > 0 {
								missingMatches, err := q.FindMissingAssetsByHash(txCtx, item.hash)
								if err != nil {
									return fmt.Errorf("find missing by hash %s: %w", item.hash, err)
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
										return fmt.Errorf("relink asset %d: %w", match.ID, err)
									}
									if c := countsByRoot[match.RootID]; c != nil && c.MissingCount > 0 {
										c.MissingCount--
									}
									if c := countsByRoot[item.file.rootID]; c != nil {
										c.OnlineCount++
									}
									if totalMissing > 0 {
										totalMissing--
									}
									totalOnline++
									committedAssets = append(committedAssets, relinked)
									report.Relinked++
									continue
								}
							}

							id, err := uuid.NewV7()
							if err != nil {
								return fmt.Errorf("generate asset uuid: %w", err)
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
								return fmt.Errorf("insert asset %s: %w", item.file.relPath, err)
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
								return fmt.Errorf("upsert exif %d: %w", assetID, err)
							}
							if c := countsByRoot[item.file.rootID]; c != nil {
								c.OnlineCount++
							}
							totalOnline++
							committedAssets = append(committedAssets, sqlcgen.Asset{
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
							})
							report.NewAssets++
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

					if opts.OnBatch != nil && len(committedAssets) > 0 {
						excludedRemoved := false
						for _, id := range orderedRootIDs {
							if isExcluded(id) {
								excludedRemoved = true
								break
							}
						}
						if excludedRemoved {
							var snapErr error
							counts, totalOnline, totalMissing, snapErr = queryCountsSnapshot(txCtx, q)
							if snapErr != nil {
								return snapErr
							}
							setCountsFromSnapshot(counts, totalOnline, totalMissing)
						} else {
							counts = snapshotCounts()
						}
						batchOnline = totalOnline
						batchMissing = totalMissing
					}
					return nil
				})
			})
			if err != nil {
				return err
			}

			if len(updatedUUIDs) > 0 {
				if invErr := cache.InvalidateAssets(updatedUUIDs); invErr != nil {
					reportMu.Lock()
					report.Errors = append(report.Errors, fmt.Sprintf("invalidate thumbs: %v", invErr))
					reportMu.Unlock()
				}
			}
			if opts.OnBatch != nil && len(committedAssets) > 0 {
				opts.OnBatch(ScanBatch{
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

		var commitErr error
	collectLoop:
		for {
			select {
			case item, ok := <-preparedCh:
				if !ok {
					if ctx.Err() == nil && commitErr == nil {
						commitErr = flushBatch()
					}
					break collectLoop
				}
				batch = append(batch, item)
				if len(batch) >= batchSize {
					if err := flushBatch(); err != nil {
						commitErr = err
						break collectLoop
					}
				} else if len(batch) == 1 {
					if timer == nil {
						timer = time.NewTimer(batchInterval)
					} else {
						timer.Reset(batchInterval)
					}
					timerCh = timer.C
				}
			case <-timerCh:
				timerCh = nil
				if err := flushBatch(); err != nil {
					commitErr = err
					break collectLoop
				}
			case <-ctx.Done():
				stopTimer()
				break collectLoop
			}
		}
		stopTimer()

		workerErr := <-workerDoneCh
		if commitErr != nil {
			return report, commitErr
		}
		if workerErr != nil {
			return report, workerErr
		}
	}

	if err := ctx.Err(); err != nil {
		return report, err
	}

	// Step 2d: Update last_scan_at only after all streaming batches complete cleanly.
	finishNow := max(time.Now().UnixNano(), maxCommitTime)
	if err := withCommitGate(func() error {
		if err := ctx.Err(); err != nil {
			return err
		}
		return s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
			for _, wr := range walked {
				reportMu.Lock()
				clean := wr.walkClean
				reportMu.Unlock()
				if isExcluded(wr.root.ID) {
					continue
				}
				report.ScannedRootIDs = append(report.ScannedRootIDs, wr.root.ID)
				if !clean {
					continue
				}
				if err := q.UpdateRootScanTime(txCtx, sqlcgen.UpdateRootScanTimeParams{
					LastScanAt: sql.NullInt64{Int64: finishNow, Valid: true},
					ID:         wr.root.ID,
				}); err != nil {
					return fmt.Errorf("update root scan time %d: %w", wr.root.ID, err)
				}
			}
			return nil
		})
	}); err != nil {
		return report, err
	}

	return report, nil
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

// RebindMissingAsset explicitly rebinds a missing asset to a new path (for
// example when a file was both moved and re-exported between scans), preserving
// uuid, curation metadata, tags, collections, and EXIF overrides.
func (s *Session) RebindMissingAsset(ctx context.Context, prober FileProber, assetID int64, rootID int64, relPath string) error {
	if prober == nil {
		prober = BasicImageProber{}
	}
	if err := s.AcquireJob(); err != nil {
		return err
	}
	defer s.ReleaseJob()

	cleanRel := filepath.ToSlash(filepath.Clean(relPath))
	if !filepath.IsLocal(filepath.FromSlash(cleanRel)) || cleanRel == "." {
		return fmt.Errorf("invalid relative path: %q", relPath)
	}

	root, err := s.readQueries().GetRoot(ctx, rootID)
	if err != nil {
		return fmt.Errorf("get target root %d: %w", rootID, err)
	}
	existing, err := s.readQueries().GetAssetByID(ctx, assetID)
	if err != nil {
		return fmt.Errorf("get asset %d: %w", assetID, err)
	}
	if existing.Status != "missing" {
		return fmt.Errorf("asset %d is %s, not missing", assetID, existing.Status)
	}

	fullPath := filepath.Join(root.AbsPath, filepath.FromSlash(cleanRel))
	info, err := os.Lstat(fullPath)
	if err != nil {
		return fmt.Errorf("stat target file: %w", err)
	}
	if ShouldIgnore(info.Name(), info.Mode()) || info.IsDir() {
		return fmt.Errorf("target path is ignored or not a regular file: %s", fullPath)
	}
	format, mime, ok := ClassifyFormat(info.Name())
	if !ok {
		return fmt.Errorf("unsupported image format: %s", info.Name())
	}

	hashHex, size, err := HashFile(fullPath)
	if err != nil {
		return err
	}
	probeRes, err := prober.Probe(ctx, fullPath, format)
	if err != nil {
		return err
	}
	if probeRes.Orientation < 1 || probeRes.Orientation > 8 {
		probeRes.Orientation = 1
	}

	now := time.Now().UnixNano()
	mtimeNs := info.ModTime().UnixNano()

	return s.Store.WithWriteTx(ctx, func(ctx context.Context, q *sqlcgen.Queries) error {
		var override *sqlcgen.AssetExifOverride
		ov, ovErr := q.GetAssetExifOverride(ctx, assetID)
		if ovErr == nil {
			override = &ov
		} else if !store.IsNotFound(ovErr) {
			return fmt.Errorf("get exif override %d: %w", assetID, ovErr)
		}

		capturedAt := ResolveCapturedAt(mtimeNs, probeRes.Exif.CapturedAt, override)
		if err := q.RebindMissingAsset(ctx, sqlcgen.RebindMissingAssetParams{
			RootID:      rootID,
			RelPath:     cleanRel,
			Filename:    info.Name(),
			Format:      format,
			Mime:        mime,
			SizeBytes:   size,
			MtimeNs:     mtimeNs,
			Xxhash:      hashHex,
			Width:       probeRes.Width,
			Height:      probeRes.Height,
			Orientation: probeRes.Orientation,
			Thumbhash:   probeRes.Thumbhash,
			CapturedAt:  capturedAt,
			UpdatedAt:   now,
			ID:          assetID,
		}); err != nil {
			return fmt.Errorf("rebind missing asset %d: %w", assetID, err)
		}
		return q.UpsertAssetExif(ctx, upsertExifParams(assetID, probeRes.Exif))
	})
}

func filterRoots(all []sqlcgen.Root, ids []int64) []sqlcgen.Root {
	if len(ids) == 0 {
		return all
	}
	want := make(map[int64]struct{}, len(ids))
	for _, id := range ids {
		want[id] = struct{}{}
	}
	var out []sqlcgen.Root
	for _, r := range all {
		if _, ok := want[r.ID]; ok {
			out = append(out, r)
		}
	}
	return out
}

func markRootUnclean(walked []walkedRoot, rootID int64) {
	for i := range walked {
		if walked[i].root.ID == rootID {
			walked[i].walkClean = false
			return
		}
	}
}

func pickMissingMatch(candidates []sqlcgen.Asset, rootID int64, filename string) (sqlcgen.Asset, bool) {
	if len(candidates) == 0 {
		return sqlcgen.Asset{}, false
	}
	best := candidates[0]
	for _, c := range candidates[1:] {
		if betterMissingMatch(c, best, rootID, filename) {
			best = c
		}
	}
	return best, true
}

func betterMissingMatch(a, b sqlcgen.Asset, rootID int64, filename string) bool {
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
