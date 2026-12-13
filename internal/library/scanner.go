package library

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"

	"github.com/google/uuid"
	"golang.org/x/sync/errgroup"
)

// ScanOptions configures which roots to scan and worker concurrency.
type ScanOptions struct {
	RootIDs []int64
	Workers int
}

// ScanReport summarizes changes applied by a scan run.
type ScanReport struct {
	OnlineRoots  int
	OfflineRoots int
	NewAssets    int
	Relinked     int
	Updated      int
	Touched      int
	Missing      int
	UpdatedUUIDs []string
	Errors       []string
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
	existing *sqlcgen.Asset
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

// Scan runs the two-phase Lightroom-style folder scan across registered roots
// in scope while holding a background job reference on the session.
func (s *Session) Scan(ctx context.Context, prober FileProber, opts ScanOptions) (ScanReport, error) {
	if prober == nil {
		prober = BasicImageProber{}
	}
	if err := s.AcquireJob(); err != nil {
		return ScanReport{}, err
	}
	defer s.ReleaseJob()

	var report ScanReport

	allRoots, err := s.Store.Queries().ListRoots(ctx)
	if err != nil {
		return report, fmt.Errorf("list roots: %w", err)
	}
	roots := filterRoots(allRoots, opts.RootIDs)
	if len(roots) == 0 {
		return report, nil
	}

	// Step 1: Check root availability before walking. Offline roots keep all
	// indexed records intact and skip the missing sweep.
	var onlineRoots []sqlcgen.Root
	for _, root := range roots {
		info, statErr := os.Stat(root.AbsPath)
		if statErr != nil || !info.IsDir() {
			if err := s.Store.WithWriteTx(ctx, func(ctx context.Context, q *sqlcgen.Queries) error {
				return q.UpdateRootStatus(ctx, sqlcgen.UpdateRootStatusParams{
					Status: "offline",
					ID:     root.ID,
				})
			}); err != nil {
				return report, fmt.Errorf("mark root %d offline: %w", root.ID, err)
			}
			report.OfflineRoots++
			continue
		}
		if root.Status != "online" {
			if err := s.Store.WithWriteTx(ctx, func(ctx context.Context, q *sqlcgen.Queries) error {
				return q.UpdateRootStatus(ctx, sqlcgen.UpdateRootStatusParams{
					Status: "online",
					ID:     root.ID,
				})
			}); err != nil {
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

	// Step 2: Walk all online roots and compute xxHash64 + metadata outside the write lock.
	walked := make([]walkedRoot, 0, len(onlineRoots))
	var touches []preparedFile
	var work []walkFile

	for _, root := range onlineRoots {
		existingList, err := s.Store.Queries().ListAssetsByRoot(ctx, root.ID)
		if err != nil {
			return report, fmt.Errorf("load root %d assets: %w", root.ID, err)
		}
		existingByRel := make(map[string]sqlcgen.Asset, len(existingList))
		for _, a := range existingList {
			existingByRel[a.RelPath] = a
		}

		wr := walkedRoot{
			root:      root,
			walkClean: true,
			visited:   make(map[string]struct{}),
		}

		walkErr := filepath.WalkDir(root.AbsPath, func(p string, d fs.DirEntry, err error) error {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if err != nil {
				wr.walkClean = false
				report.Errors = append(report.Errors, fmt.Sprintf("walk %s: %v", p, err))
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
				report.Errors = append(report.Errors, fmt.Sprintf("rel path %s: %v", p, err))
				return nil
			}
			relPath := filepath.ToSlash(rel)
			wr.visited[relPath] = struct{}{}

			info, err := d.Info()
			if err != nil {
				wr.walkClean = false
				report.Errors = append(report.Errors, fmt.Sprintf("stat %s: %v", p, err))
				return nil
			}
			size := info.Size()
			mtimeNs := info.ModTime().UnixNano()

			if existing, ok := existingByRel[relPath]; ok {
				if existing.SizeBytes == size && existing.MtimeNs == mtimeNs {
					if existing.Status != "online" {
						touches = append(touches, preparedFile{
							file:   walkFile{rootID: root.ID, relPath: relPath, mtimeNs: mtimeNs, existing: &existing},
							action: actionTouch,
						})
					}
					return nil
				}
				existingCopy := existing
				work = append(work, walkFile{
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

			work = append(work, walkFile{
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
		if walkErr != nil {
			return report, walkErr
		}

		walked = append(walked, wr)
	}

	workers := opts.Workers
	if workers <= 0 {
		workers = max(2, min(runtime.GOMAXPROCS(0), 8))
	}

	var mu sync.Mutex
	var updates []preparedFile
	var candidates []preparedFile

	eg, egCtx := errgroup.WithContext(ctx)
	eg.SetLimit(workers)

	for _, item := range work {
		wf := item
		eg.Go(func() error {
			hashHex, actualSize, err := HashFile(wf.absPath)
			if err != nil {
				mu.Lock()
				report.Errors = append(report.Errors, fmt.Sprintf("hash %s: %v", wf.absPath, err))
				markRootUnclean(walked, wf.rootID)
				mu.Unlock()
				return nil
			}
			wf.size = actualSize

			if wf.existing != nil && wf.existing.Xxhash == hashHex {
				mu.Lock()
				touches = append(touches, preparedFile{
					file:   wf,
					hash:   hashHex,
					action: actionTouch,
				})
				mu.Unlock()
				return nil
			}

			probeRes, err := prober.Probe(egCtx, wf.absPath, wf.format)
			if err != nil {
				if errors.Is(err, context.Canceled) {
					return err
				}
				mu.Lock()
				report.Errors = append(report.Errors, fmt.Sprintf("probe %s: %v", wf.absPath, err))
				mu.Unlock()
				probeRes = ProbeResult{Orientation: 1}
			}
			if probeRes.Orientation < 1 || probeRes.Orientation > 8 {
				probeRes.Orientation = 1
			}

			prep := preparedFile{
				file:  wf,
				hash:  hashHex,
				probe: probeRes,
			}
			mu.Lock()
			if wf.existing != nil {
				prep.action = actionUpdateContent
				updates = append(updates, prep)
			} else {
				prep.action = actionNewCandidate
				candidates = append(candidates, prep)
			}
			mu.Unlock()
			return nil
		})
	}
	if err := eg.Wait(); err != nil {
		return report, err
	}

	now := time.Now().UnixNano()
	err = s.Store.WithWriteTx(ctx, func(ctx context.Context, q *sqlcgen.Queries) error {
		for _, t := range touches {
			if err := q.TouchAssetOnline(ctx, sqlcgen.TouchAssetOnlineParams{
				MtimeNs:   t.file.mtimeNs,
				UpdatedAt: now,
				ID:        t.file.existing.ID,
			}); err != nil {
				return fmt.Errorf("touch asset %d: %w", t.file.existing.ID, err)
			}
			report.Touched++
		}

		for _, u := range updates {
			var override *sqlcgen.AssetExifOverride
			ov, ovErr := q.GetAssetExifOverride(ctx, u.file.existing.ID)
			if ovErr == nil {
				override = &ov
			} else if !store.IsNotFound(ovErr) {
				return fmt.Errorf("get exif override %d: %w", u.file.existing.ID, ovErr)
			}

			capturedAt := ResolveCapturedAt(u.file.mtimeNs, u.probe.Exif.CapturedAt, override)
			if err := q.UpdateAssetContent(ctx, sqlcgen.UpdateAssetContentParams{
				Format:      u.file.format,
				Mime:        u.file.mime,
				SizeBytes:   u.file.size,
				MtimeNs:     u.file.mtimeNs,
				Xxhash:      u.hash,
				Width:       u.probe.Width,
				Height:      u.probe.Height,
				Orientation: u.probe.Orientation,
				Thumbhash:   u.probe.Thumbhash,
				CapturedAt:  capturedAt,
				UpdatedAt:   now,
				ID:          u.file.existing.ID,
			}); err != nil {
				return fmt.Errorf("update asset %d: %w", u.file.existing.ID, err)
			}
			if err := q.UpsertAssetExif(ctx, upsertExifParams(u.file.existing.ID, u.probe.Exif)); err != nil {
				return fmt.Errorf("upsert exif %d: %w", u.file.existing.ID, err)
			}
			report.UpdatedUUIDs = append(report.UpdatedUUIDs, u.file.existing.Uuid)
			report.Updated++
		}

		// Step 3: Missing sweep across all cleanly walked online roots MUST run
		// before Step 4 so cross-root moves resolve reliably regardless of scan order.
		for _, wr := range walked {
			if !wr.walkClean {
				continue
			}
			onlineAssets, err := q.ListOnlineAssetsByRoot(ctx, wr.root.ID)
			if err != nil {
				return fmt.Errorf("list online assets for root %d: %w", wr.root.ID, err)
			}
			for _, oa := range onlineAssets {
				if _, seen := wr.visited[oa.RelPath]; seen {
					continue
				}
				if err := q.MarkAssetMissing(ctx, sqlcgen.MarkAssetMissingParams{
					MissingSince: sql.NullInt64{Int64: now, Valid: true},
					UpdatedAt:    now,
					ID:           oa.ID,
				}); err != nil {
					return fmt.Errorf("mark asset %d missing: %w", oa.ID, err)
				}
				report.Missing++
			}
			if err := q.UpdateRootScanTime(ctx, sqlcgen.UpdateRootScanTimeParams{
				LastScanAt: sql.NullInt64{Int64: now, Valid: true},
				ID:         wr.root.ID,
			}); err != nil {
				return fmt.Errorf("update root scan time %d: %w", wr.root.ID, err)
			}
		}

		// Step 4: Resolve all new path candidates strictly after Step 3.
		for _, c := range candidates {
			missingMatches, err := q.FindMissingAssetsByHash(ctx, c.hash)
			if err != nil {
				return fmt.Errorf("find missing by hash %s: %w", c.hash, err)
			}
			if match, ok := pickMissingMatch(missingMatches, c.file.rootID, c.file.filename); ok {
				if err := q.RelinkAsset(ctx, sqlcgen.RelinkAssetParams{
					RootID:    c.file.rootID,
					RelPath:   c.file.relPath,
					Filename:  c.file.filename,
					MtimeNs:   c.file.mtimeNs,
					UpdatedAt: now,
					ID:        match.ID,
				}); err != nil {
					return fmt.Errorf("relink asset %d: %w", match.ID, err)
				}
				report.Relinked++
				continue
			}

			id, err := uuid.NewV7()
			if err != nil {
				return fmt.Errorf("generate asset uuid: %w", err)
			}
			capturedAt := ResolveCapturedAt(c.file.mtimeNs, c.probe.Exif.CapturedAt, nil)
			inserted, err := q.InsertAsset(ctx, sqlcgen.InsertAssetParams{
				Uuid:        id.String(),
				RootID:      c.file.rootID,
				RelPath:     c.file.relPath,
				Filename:    c.file.filename,
				Format:      c.file.format,
				Mime:        c.file.mime,
				SizeBytes:   c.file.size,
				MtimeNs:     c.file.mtimeNs,
				Xxhash:      c.hash,
				Width:       c.probe.Width,
				Height:      c.probe.Height,
				Orientation: c.probe.Orientation,
				Thumbhash:   c.probe.Thumbhash,
				CapturedAt:  capturedAt,
				CreatedAt:   now,
				UpdatedAt:   now,
			})
			if err != nil {
				return fmt.Errorf("insert asset %s: %w", c.file.relPath, err)
			}
			if err := q.UpsertAssetExif(ctx, upsertExifParams(inserted.ID, c.probe.Exif)); err != nil {
				return fmt.Errorf("upsert exif %d: %w", inserted.ID, err)
			}
			report.NewAssets++
		}

		return nil
	})

	return report, err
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

	root, err := s.Store.Queries().GetRoot(ctx, rootID)
	if err != nil {
		return fmt.Errorf("get target root %d: %w", rootID, err)
	}
	existing, err := s.Store.Queries().GetAssetByID(ctx, assetID)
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
