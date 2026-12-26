package library

import (
	"context"
	"errors"
	"slices"
	"sync"

	"folio/internal/export"
	"folio/internal/media"
	"folio/internal/store/sqlcgen"
)

// ScanState describes whether catalog scanning is currently active on a session.
type ScanState struct {
	Active  bool
	All     bool
	RootIDs []int64
	Scanned int
	Total   int
}

// ScanBatchEvent carries an incremental batch committed during a catalog scan.
type ScanBatchEvent struct {
	LibraryUUID  string
	Assets       []sqlcgen.Asset
	MissingIDs   []int64
	Scanned      int
	Total        int
	Roots        []RootCountSnapshot
	TotalOnline  int64
	TotalMissing int64
}

// ScanSummary summarizes a completed or canceled catalog scan pass.
type ScanSummary struct {
	LibraryUUID           string
	OnlineRoots           int
	OfflineRoots          int
	NewAssets             int
	Relinked              int
	Updated               int
	Touched               int
	Missing               int
	Canceled              bool
	UnreadableFiles       int
	UnreadableSampleNames []string
	UnreadableDetails     []string
	Errors                []string
}

// SessionHooks receives lifecycle notifications emitted by a session's scan
// queue and media scheduler.
type SessionHooks struct {
	OnStateChanged       func(libraryUUID string)
	OnScanBatch          func(batch ScanBatchEvent)
	OnScanCompleted      func(summary ScanSummary)
	OnPrewarmChanged     func(state ThumbPrewarmState)
	OnThumbhashChanged   func(state ThumbhashState)
	OnThumbhashesUpdated func(batch ThumbhashBatchEvent)
	OnExportProgress     func(progress export.Progress)
	OnExportCompleted    func(summary export.Summary)
}

type scanScope struct {
	all     bool
	rootIDs map[int64]struct{}
}

func scanScopeFromIDs(ids []int64) scanScope {
	if len(ids) == 0 {
		return scanScope{all: true}
	}
	set := make(map[int64]struct{}, len(ids))
	for _, id := range ids {
		if id > 0 {
			set[id] = struct{}{}
		}
	}
	if len(set) == 0 {
		return scanScope{}
	}
	return scanScope{rootIDs: set}
}

func (s scanScope) isEmpty() bool {
	return !s.all && len(s.rootIDs) == 0
}

func (s scanScope) coversAll(other scanScope) bool {
	if other.isEmpty() {
		return true
	}
	if s.all {
		return true
	}
	if other.all {
		return false
	}
	for id := range other.rootIDs {
		if _, ok := s.rootIDs[id]; !ok {
			return false
		}
	}
	return true
}

func (s *scanScope) merge(other scanScope) {
	if other.isEmpty() || s.all {
		return
	}
	if other.all {
		s.all = true
		s.rootIDs = nil
		return
	}
	if s.rootIDs == nil {
		s.rootIDs = make(map[int64]struct{}, len(other.rootIDs))
	}
	for id := range other.rootIDs {
		s.rootIDs[id] = struct{}{}
	}
}

func (s *scanScope) remove(rootID int64) bool {
	if s.rootIDs == nil {
		return false
	}
	if _, ok := s.rootIDs[rootID]; !ok {
		return false
	}
	delete(s.rootIDs, rootID)
	return true
}

func (s scanScope) sortedIDs() []int64 {
	if s.all || len(s.rootIDs) == 0 {
		return nil
	}
	ids := make([]int64, 0, len(s.rootIDs))
	for id := range s.rootIDs {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	return ids
}

type scanCancelReason int

const (
	scanCancelNone scanCancelReason = iota
	scanCancelMutation
	scanCancelShutdown
)

type scanRun struct {
	scope        scanScope
	ctx          context.Context
	cancel       context.CancelFunc
	cancelReason scanCancelReason

	resolved    bool
	targetRoots map[int64]struct{}
	excluded    map[int64]struct{}
	rootCtxs    map[int64]context.Context
	rootCancels map[int64]context.CancelFunc
	scanned     int
	total       int
}

func (r *scanRun) allTargetsExcludedLocked() bool {
	if r.scope.all {
		if !r.resolved {
			return false
		}
		for id := range r.targetRoots {
			if _, ex := r.excluded[id]; !ex {
				return false
			}
		}
		return true
	}
	for id := range r.scope.rootIDs {
		if _, ex := r.excluded[id]; !ex {
			return false
		}
	}
	return true
}

func (r *scanRun) coversAllUnexcludedLocked(req scanScope) bool {
	if r.cancelReason != scanCancelNone {
		return false
	}
	if req.all {
		return r.scope.all && len(r.excluded) == 0
	}
	if !r.scope.coversAll(req) {
		return false
	}
	for id := range req.rootIDs {
		if _, ex := r.excluded[id]; ex {
			return false
		}
	}
	return true
}

type scanQueue struct {
	sess     *Session
	backend  media.Backend
	getHooks func() SessionHooks

	mu       sync.Mutex
	running  bool
	stopping bool
	idleCh   chan struct{}
	active   *scanRun
	pending  scanScope
}

func newScanQueue(sess *Session, backend media.Backend, getHooks func() SessionHooks) *scanQueue {
	if backend == nil {
		backend = media.NewBackend()
	}
	idleCh := make(chan struct{})
	close(idleCh)
	return &scanQueue{
		sess:     sess,
		backend:  backend,
		getHooks: getHooks,
		idleCh:   idleCh,
	}
}

func (q *scanQueue) hooks() SessionHooks {
	if q.getHooks == nil {
		return SessionHooks{}
	}
	return q.getHooks()
}

func (q *scanQueue) emitStateChanged() {
	if fn := q.hooks().OnStateChanged; fn != nil {
		fn(q.sess.UUID)
	}
}

func (q *scanQueue) emitScanBatch(ev ScanBatchEvent) {
	if fn := q.hooks().OnScanBatch; fn != nil {
		fn(ev)
	}
}

func (q *scanQueue) emitScanCompleted(summary ScanSummary) {
	if fn := q.hooks().OnScanCompleted; fn != nil {
		fn(summary)
	}
}

func (q *scanQueue) enqueue(rootIDs []int64) error {
	req := scanScopeFromIDs(rootIDs)
	if req.isEmpty() {
		return nil
	}

	changed := false
	q.mu.Lock()
	if q.stopping {
		q.mu.Unlock()
		return errors.New("library session is closing")
	}

	if !q.running {
		if err := q.sess.AcquireJob(); err != nil {
			q.mu.Unlock()
			return err
		}
		q.running = true
		q.pending = req
		q.idleCh = make(chan struct{})
		changed = true
		go q.loop()
	} else {
		covered := q.active != nil && q.active.coversAllUnexcludedLocked(req)
		if !covered && !q.pending.coversAll(req) {
			q.pending.merge(req)
			changed = true
		}
	}
	q.mu.Unlock()

	if changed {
		q.emitStateChanged()
	}
	return nil
}

func (q *scanQueue) excludeRoot(rootID int64) {
	changed := false
	q.mu.Lock()
	if q.pending.remove(rootID) {
		changed = true
	}
	if q.active != nil {
		if _, exists := q.active.excluded[rootID]; !exists {
			q.active.excluded[rootID] = struct{}{}
			changed = true
		}
		if cancelFn, ok := q.active.rootCancels[rootID]; ok {
			cancelFn()
		}
		if q.active.allTargetsExcludedLocked() && q.active.cancelReason == scanCancelNone {
			q.active.cancelReason = scanCancelMutation
			q.active.cancel()
		}
	}
	q.mu.Unlock()

	if changed {
		q.emitStateChanged()
	}
}

func (q *scanQueue) clearAllPending() {
	changed := false
	q.mu.Lock()
	if q.pending.all {
		q.pending = scanScope{}
		changed = true
	}
	q.mu.Unlock()

	if changed {
		q.emitStateChanged()
	}
}

func (q *scanQueue) isRootExcluded(run *scanRun, rootID int64) bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	_, ex := run.excluded[rootID]
	return ex || q.stopping
}

func (q *scanQueue) rootContext(run *scanRun, rootID int64) context.Context {
	q.mu.Lock()
	defer q.mu.Unlock()
	if rCtx, ok := run.rootCtxs[rootID]; ok {
		return rCtx
	}
	rCtx, rCancel := context.WithCancel(run.ctx)
	if _, ex := run.excluded[rootID]; ex || q.stopping {
		rCancel()
	}
	run.rootCtxs[rootID] = rCtx
	run.rootCancels[rootID] = rCancel
	return rCtx
}

func (q *scanQueue) setResolvedRoots(run *scanRun, ids []int64) {
	q.mu.Lock()
	run.resolved = true
	for _, id := range ids {
		run.targetRoots[id] = struct{}{}
	}
	if run.allTargetsExcludedLocked() && run.cancelReason == scanCancelNone {
		run.cancelReason = scanCancelMutation
		run.cancel()
	}
	q.mu.Unlock()
}

func (q *scanQueue) loop() {
	defer func() {
		q.sess.ReleaseJob()
		q.emitStateChanged()
	}()

	firstRun := true
	for {
		q.mu.Lock()
		if q.stopping || q.pending.isEmpty() {
			q.running = false
			q.active = nil
			close(q.idleCh)
			q.mu.Unlock()
			return
		}

		scope := q.pending
		q.pending = scanScope{}
		runCtx, cancel := context.WithCancel(context.Background())
		run := &scanRun{
			scope:       scope,
			ctx:         runCtx,
			cancel:      cancel,
			targetRoots: make(map[int64]struct{}),
			excluded:    make(map[int64]struct{}),
			rootCtxs:    make(map[int64]context.Context),
			rootCancels: make(map[int64]context.CancelFunc),
		}
		q.active = run
		q.mu.Unlock()

		if !firstRun {
			q.emitStateChanged()
		}
		firstRun = false

		report, runErr := q.sess.Scan(runCtx, NewMediaProber(q.backend), ScanOptions{
			RootIDs:        scope.sortedIDs(),
			CommitGate:     &q.sess.scanCommitMu,
			IsRootExcluded: func(rootID int64) bool { return q.isRootExcluded(run, rootID) },
			RootContext:    func(rootID int64) context.Context { return q.rootContext(run, rootID) },
			OnRootsResolved: func(ids []int64) {
				q.setResolvedRoots(run, ids)
			},
			OnBatch: func(batch ScanBatch) {
				q.mu.Lock()
				if q.active == run {
					run.scanned = batch.Scanned
					run.total = batch.Total
				}
				q.mu.Unlock()

				q.emitScanBatch(ScanBatchEvent{
					LibraryUUID:  q.sess.UUID,
					Assets:       batch.Assets,
					MissingIDs:   batch.MissingIDs,
					Scanned:      batch.Scanned,
					Total:        batch.Total,
					Roots:        batch.Roots,
					TotalOnline:  batch.TotalOnline,
					TotalMissing: batch.TotalMissing,
				})
			},
		})

		q.mu.Lock()
		reason := run.cancelReason
		stopping := q.stopping
		for _, c := range run.rootCancels {
			c()
		}
		cancel()
		q.active = nil
		q.mu.Unlock()

		if reason == scanCancelShutdown || stopping {
			continue
		}

		summary := ScanSummary{
			LibraryUUID:           q.sess.UUID,
			OnlineRoots:           report.OnlineRoots,
			OfflineRoots:          report.OfflineRoots,
			NewAssets:             report.NewAssets,
			Relinked:              report.Relinked,
			Updated:               report.Updated,
			Touched:               report.Touched,
			Missing:               report.Missing,
			UnreadableFiles:       report.UnreadableFiles,
			UnreadableSampleNames: report.UnreadableSampleNames,
			UnreadableDetails:     report.UnreadableDetails,
			Errors:                report.Errors,
		}
		if reason == scanCancelMutation || errors.Is(runErr, context.Canceled) {
			summary.Canceled = true
		} else if runErr != nil {
			summary.Errors = append(summary.Errors, runErr.Error())
		}

		q.emitScanCompleted(summary)

		if !summary.Canceled && runErr == nil && q.sess.media != nil {
			for _, rootID := range report.ScannedRootIDs {
				q.enqueuePostScanMedia(rootID)
			}
		}
	}
}

func (q *scanQueue) enqueuePostScanMedia(rootID int64) {
	if err := q.sess.media.enqueueAutoPrewarm(context.Background(), rootID); err != nil && !errors.Is(err, context.Canceled) {
		// Best-effort prewarm; proceed to ThumbHash backfill.
		_ = err
	}
	if err := q.sess.media.enqueueThumbhashBackfill(context.Background(), rootID); err != nil && !errors.Is(err, context.Canceled) {
		// Best-effort ThumbHash backfill; unfinished assets resume on next open or scan.
		_ = err
	}
}

func (q *scanQueue) state() ScanState {
	q.mu.Lock()
	defer q.mu.Unlock()

	var combined scanScope
	var scanned, total int
	if q.active != nil && q.active.cancelReason == scanCancelNone {
		if q.active.scope.all {
			if q.active.resolved {
				activeIDs := make([]int64, 0, len(q.active.targetRoots))
				for id := range q.active.targetRoots {
					if _, ex := q.active.excluded[id]; !ex {
						activeIDs = append(activeIDs, id)
					}
				}
				combined.merge(scanScopeFromIDs(activeIDs))
			} else {
				combined.all = true
			}
		} else {
			for id := range q.active.scope.rootIDs {
				if _, ex := q.active.excluded[id]; !ex {
					combined.merge(scanScopeFromIDs([]int64{id}))
				}
			}
		}
		scanned = q.active.scanned
		total = q.active.total
	}
	combined.merge(q.pending)
	if combined.isEmpty() {
		return ScanState{}
	}
	return ScanState{
		Active:  true,
		All:     combined.all,
		RootIDs: combined.sortedIDs(),
		Scanned: scanned,
		Total:   total,
	}
}

func (q *scanQueue) shutdown() {
	q.mu.Lock()
	q.stopping = true
	q.pending = scanScope{}
	if q.active != nil {
		q.active.cancelReason = scanCancelShutdown
		for _, c := range q.active.rootCancels {
			c()
		}
		q.active.cancel()
	}
	q.mu.Unlock()
}

func (q *scanQueue) waitIdle(ctx context.Context) error {
	q.mu.Lock()
	if !q.running {
		q.mu.Unlock()
		return nil
	}
	ch := q.idleCh
	q.mu.Unlock()

	select {
	case <-ch:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
