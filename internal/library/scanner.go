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
	"strings"
	"sync"
	"time"

	"folio/internal/media"
	"folio/internal/store/sqlcgen"

	"golang.org/x/sync/errgroup"
)

const (
	defaultScanBatchSize     = 50
	defaultScanBatchInterval = 200 * time.Millisecond
	maxUnreadableSampleNames = 3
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
	OnlineRoots           int
	OfflineRoots          int
	NewAssets             int
	Relinked              int
	Updated               int
	Touched               int
	Missing               int
	UpdatedUUIDs          []string
	ScannedRootIDs        []int64
	UnreadableFiles       int
	UnreadableSampleNames []string
	UnreadableDetails     []string
	Errors                []string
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

type scanRunner struct {
	sess          *Session
	ctx           context.Context
	prober        FileProber
	opts          ScanOptions
	reportMu      sync.Mutex
	report        ScanReport
	walked        []walkedRoot
	earlyTouches  []preparedFile
	work          []walkFile
	counts        scanCountTracker
	missingHashes map[string]struct{}
	maxCommitTime int64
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

	s.scanRunMu.Lock()
	defer s.scanRunMu.Unlock()

	r := &scanRunner{
		sess:   s,
		ctx:    ctx,
		prober: prober,
		opts:   opts,
		counts: newScanCountTracker(),
	}
	err := r.run()
	slices.Sort(r.report.UnreadableSampleNames)
	return r.report, err
}

func (r *scanRunner) isExcluded(rootID int64) bool {
	return r.opts.IsRootExcluded != nil && r.opts.IsRootExcluded(rootID)
}

func (r *scanRunner) rootCtxFor(rootID int64) context.Context {
	if r.opts.RootContext != nil {
		if rCtx := r.opts.RootContext(rootID); rCtx != nil {
			return rCtx
		}
	}
	return r.ctx
}

func (r *scanRunner) withCommitGate(fn func() error) error {
	if r.opts.CommitGate != nil {
		r.opts.CommitGate.Lock()
		defer r.opts.CommitGate.Unlock()
	}
	return fn()
}

func (r *scanRunner) run() error {
	allRoots, err := r.sess.readQueries().ListRoots(r.ctx)
	if err != nil {
		return fmt.Errorf("list roots: %w", err)
	}
	candidates := filterRoots(allRoots, r.opts.RootIDs)
	roots := make([]sqlcgen.Root, 0, len(candidates))
	resolvedIDs := make([]int64, 0, len(candidates))
	for _, root := range candidates {
		if r.isExcluded(root.ID) {
			continue
		}
		roots = append(roots, root)
		resolvedIDs = append(resolvedIDs, root.ID)
	}
	if r.opts.OnRootsResolved != nil {
		r.opts.OnRootsResolved(resolvedIDs)
	}
	if len(roots) == 0 {
		return nil
	}

	onlineRoots, err := r.resolveOnlineRoots(roots)
	if err != nil || len(onlineRoots) == 0 {
		return err
	}

	if err := r.discoverRoots(onlineRoots); err != nil {
		return err
	}

	totalWork := len(r.work)
	if err := r.commitInitialSweep(totalWork); err != nil {
		return err
	}

	if totalWork > 0 {
		if err := r.runHashProbePipeline(totalWork); err != nil {
			return err
		}
	}

	if err := r.ctx.Err(); err != nil {
		return err
	}

	return r.commitScanTimestamps()
}

// Step 1: Check root availability before walking. Offline roots keep all
// indexed records intact and skip the missing sweep.
func (r *scanRunner) resolveOnlineRoots(roots []sqlcgen.Root) ([]sqlcgen.Root, error) {
	var onlineRoots []sqlcgen.Root
	for _, root := range roots {
		if err := r.ctx.Err(); err != nil {
			return nil, err
		}
		if r.isExcluded(root.ID) {
			continue
		}
		info, statErr := os.Stat(root.AbsPath)
		if statErr != nil || !info.IsDir() {
			if err := r.updateRootStatus(root.ID, "offline"); err != nil {
				if errors.Is(err, errRootExcluded) {
					continue
				}
				return nil, fmt.Errorf("mark root %d offline: %w", root.ID, err)
			}
			r.report.OfflineRoots++
			continue
		}
		if root.Status != "online" {
			if err := r.updateRootStatus(root.ID, "online"); err != nil {
				if errors.Is(err, errRootExcluded) {
					continue
				}
				return nil, fmt.Errorf("mark root %d online: %w", root.ID, err)
			}
			root.Status = "online"
		}
		onlineRoots = append(onlineRoots, root)
		r.report.OnlineRoots++
	}
	return onlineRoots, nil
}

func (r *scanRunner) updateRootStatus(rootID int64, status string) error {
	return r.withCommitGate(func() error {
		if err := r.ctx.Err(); err != nil {
			return err
		}
		if r.isExcluded(rootID) {
			return errRootExcluded
		}
		return r.sess.Store.WithWriteTx(r.ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
			return q.UpdateRootStatus(txCtx, sqlcgen.UpdateRootStatusParams{
				Status: status,
				ID:     rootID,
			})
		})
	})
}

// Step 2a: Discovery walk across all non-excluded online roots (stat only).
func (r *scanRunner) discoverRoots(onlineRoots []sqlcgen.Root) error {
	r.walked = make([]walkedRoot, 0, len(onlineRoots))
	for _, root := range onlineRoots {
		if err := r.ctx.Err(); err != nil {
			return err
		}
		if r.isExcluded(root.ID) {
			continue
		}
		if err := r.walkSingleRoot(root); err != nil {
			return err
		}
	}

	// Filter work by non-excluded roots and sort newest-first (mtime DESC) so
	// streaming inserts land in natural grid order without jumping the top row.
	filteredWork := r.work[:0]
	for _, wf := range r.work {
		if !r.isExcluded(wf.rootID) {
			filteredWork = append(filteredWork, wf)
		}
	}
	r.work = filteredWork
	slices.SortFunc(r.work, func(a, b walkFile) int {
		if c := cmp.Compare(b.mtimeNs, a.mtimeNs); c != 0 {
			return c
		}
		if c := cmp.Compare(a.rootID, b.rootID); c != 0 {
			return c
		}
		return cmp.Compare(a.relPath, b.relPath)
	})
	return nil
}

func (r *scanRunner) walkSingleRoot(root sqlcgen.Root) error {
	existingList, err := r.sess.readQueries().ListScanAssetsByRoot(r.ctx, root.ID)
	if err != nil {
		if r.isExcluded(root.ID) {
			return nil
		}
		return fmt.Errorf("load root %d assets: %w", root.ID, err)
	}
	existingByRel := make(map[string]sqlcgen.ListScanAssetsByRootRow, len(existingList))
	for _, a := range existingList {
		existingByRel[a.RelPath] = a
	}

	wr := walkedRoot{
		root:      root,
		walkClean: true,
		visited:   make(map[string]struct{}, len(existingList)),
	}
	rootClean := filepath.Clean(root.AbsPath)
	rootPrefix := rootClean
	if !strings.HasSuffix(rootPrefix, string(filepath.Separator)) {
		rootPrefix += string(filepath.Separator)
	}
	var rootTouches []preparedFile
	var rootWork []walkFile
	var rootWalkErrors []string

	walkErr := filepath.WalkDir(root.AbsPath, func(p string, d fs.DirEntry, err error) error {
		if r.ctx.Err() != nil {
			return r.ctx.Err()
		}
		if r.isExcluded(root.ID) {
			return errRootExcluded
		}
		if err != nil {
			wr.walkClean = false
			rootWalkErrors = append(rootWalkErrors, formatScanFileError("walk", p, err))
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

		var relPath string
		if trimmed, hasPrefix := strings.CutPrefix(p, rootPrefix); hasPrefix && trimmed != "" {
			if filepath.Separator == '/' {
				relPath = trimmed
			} else {
				relPath = filepath.ToSlash(trimmed)
			}
		} else {
			rel, relErr := filepath.Rel(root.AbsPath, p)
			if relErr != nil {
				wr.walkClean = false
				rootWalkErrors = append(rootWalkErrors, fmt.Sprintf("rel path %s: %v", p, relErr))
				return nil
			}
			relPath = filepath.ToSlash(rel)
		}
		wr.visited[relPath] = struct{}{}

		info, err := d.Info()
		if err != nil {
			wr.walkClean = false
			rootWalkErrors = append(rootWalkErrors, formatScanFileError("stat", p, err))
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
	if errors.Is(walkErr, errRootExcluded) || r.isExcluded(root.ID) {
		return nil
	}
	if walkErr != nil {
		return walkErr
	}

	r.report.Errors = append(r.report.Errors, rootWalkErrors...)
	r.earlyTouches = append(r.earlyTouches, rootTouches...)
	r.work = append(r.work, rootWork...)
	r.walked = append(r.walked, wr)
	return nil
}

// Step 2c: Concurrent Hash + Probe and streaming micro-batch commits.
func (r *scanRunner) runHashProbePipeline(totalWork int) error {
	workers := r.opts.Workers
	if workers <= 0 {
		workers = max(2, min(runtime.GOMAXPROCS(0), 6))
	}
	batchSize := r.opts.BatchSize
	if batchSize <= 0 {
		batchSize = defaultScanBatchSize
	}
	batchInterval := r.opts.BatchInterval
	if batchInterval <= 0 {
		batchInterval = defaultScanBatchInterval
	}

	pipeCtx, cancelPipe := context.WithCancel(r.ctx)
	defer cancelPipe()

	rootProbeCtxs := make(map[int64]context.Context, len(r.walked))
	var rootProbeCancels []func()
	for _, wr := range r.walked {
		baseRootCtx := r.rootCtxFor(wr.root.ID)
		if baseRootCtx == r.ctx {
			rootProbeCtxs[wr.root.ID] = pipeCtx
			continue
		}
		pCtx, pCancel := context.WithCancel(baseRootCtx)
		stopAfter := context.AfterFunc(pipeCtx, pCancel)
		rootProbeCancels = append(rootProbeCancels, func() {
			stopAfter()
			pCancel()
		})
		rootProbeCtxs[wr.root.ID] = pCtx
	}
	defer func() {
		for _, cleanup := range rootProbeCancels {
			cleanup()
		}
	}()

	eg, egCtx := errgroup.WithContext(pipeCtx)
	workCh := make(chan walkFile)
	preparedCh := make(chan preparedFile, batchSize*2)

	eg.Go(func() error {
		defer close(workCh)
		for _, item := range r.work {
			if r.isExcluded(item.rootID) {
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
			return r.hashProbeWorker(egCtx, rootProbeCtxs, workCh, preparedCh)
		})
	}

	workerDoneCh := make(chan error, 1)
	go func() {
		err := eg.Wait()
		close(preparedCh)
		workerDoneCh <- err
	}()

	cache := media.NewThumbCache(r.sess.ThumbsDir)
	batch := make([]preparedFile, 0, batchSize)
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
		err := r.commitPreparedBatch(cache, batch, scannedCount, totalWork)
		clear(batch)
		batch = batch[:0]
		return err
	}

	var commitErr error
collectLoop:
	for {
		select {
		case item, ok := <-preparedCh:
			if !ok {
				if r.ctx.Err() == nil && commitErr == nil {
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
		case <-r.ctx.Done():
			stopTimer()
			break collectLoop
		}
	}
	stopTimer()
	cancelPipe()

	workerErr := <-workerDoneCh
	if commitErr != nil {
		return commitErr
	}
	return workerErr
}

func (r *scanRunner) hashProbeWorker(egCtx context.Context, rootProbeCtxs map[int64]context.Context, workCh <-chan walkFile, preparedCh chan<- preparedFile) error {
	var runErr error
	withBackgroundQoS(prioLow, func() {
		fh := newFileHasher()
		for wf := range workCh {
			if err := egCtx.Err(); err != nil {
				runErr = err
				return
			}
			if r.isExcluded(wf.rootID) {
				continue
			}

			hashHex, actualSize, err := fh.HashFile(wf.absPath)
			if err != nil {
				if r.isExcluded(wf.rootID) {
					continue
				}
				if egCtx.Err() != nil {
					runErr = egCtx.Err()
					return
				}
				r.reportMu.Lock()
				r.report.Errors = append(r.report.Errors, formatScanFileError("hash", wf.absPath, err))
				markRootUnclean(r.walked, wf.rootID)
				r.reportMu.Unlock()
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
					runErr = egCtx.Err()
					return
				}
			}

			if err := egCtx.Err(); err != nil {
				runErr = err
				return
			}
			if r.isExcluded(wf.rootID) {
				continue
			}

			probeCtx := rootProbeCtxs[wf.rootID]
			if probeCtx == nil {
				probeCtx = egCtx
			}
			probeRes, err := r.prober.Probe(probeCtx, wf.absPath, wf.format)

			if err != nil {
				if r.isExcluded(wf.rootID) {
					continue
				}
				if egCtx.Err() != nil {
					runErr = egCtx.Err()
					return
				}
				if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
					runErr = err
					return
				}
				r.reportMu.Lock()
				r.report.UnreadableFiles++
				if len(r.report.UnreadableSampleNames) < maxUnreadableSampleNames {
					r.report.UnreadableSampleNames = append(r.report.UnreadableSampleNames, wf.filename)
				}
				r.report.UnreadableDetails = append(r.report.UnreadableDetails, formatScanFileError("probe", wf.absPath, err))
				r.reportMu.Unlock()
				probeRes = ProbeResult{Orientation: 1}
			}
			if r.isExcluded(wf.rootID) {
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
				runErr = egCtx.Err()
				return
			}
		}
	})
	return runErr
}

// Step 2d: Update last_scan_at only after all streaming batches complete cleanly.
func (r *scanRunner) commitScanTimestamps() error {
	finishNow := max(time.Now().UnixNano(), r.maxCommitTime)
	return r.withCommitGate(func() error {
		if err := r.ctx.Err(); err != nil {
			return err
		}
		return r.sess.Store.WithWriteTx(r.ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
			for _, wr := range r.walked {
				r.reportMu.Lock()
				clean := wr.walkClean
				r.reportMu.Unlock()
				if r.isExcluded(wr.root.ID) {
					continue
				}
				r.report.ScannedRootIDs = append(r.report.ScannedRootIDs, wr.root.ID)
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

func formatScanFileError(op, absPath string, err error) string {
	msg := err.Error()
	if absPath != "" && strings.Contains(msg, absPath) {
		return fmt.Sprintf("%s: %s", op, msg)
	}
	return fmt.Sprintf("%s %s: %s", op, absPath, msg)
}
