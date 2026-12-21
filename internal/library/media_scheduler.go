package library

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"sync"
	"time"

	"folio/internal/media"
	"folio/internal/store/sqlcgen"
)

const (
	// DefaultThumbCapBytes is the default disk cap for local thumbnail caches (2 GiB).
	DefaultThumbCapBytes int64 = 2 << 30
	// DefaultAutoPrewarmBudget caps automatic post-scan prewarming per root.
	DefaultAutoPrewarmBudget = 200

	prewarmCapStopRatio                        = 0.90
	defaultCapWriteThreshold                   = int64(32 << 20) // 32 MiB between background LRU passes
	prewarmEmitInterval                        = 120 * time.Millisecond
	highBurstWindow                            = 30 * time.Millisecond
	thumbhashFlushBatchSize                    = 16
	thumbhashFlushMaxDelay                     = 400 * time.Millisecond
	thumbhashFlushTimeout                      = 5 * time.Second
	thumbhashProgressQueryTimeout              = 2 * time.Second
	schedulerPageSize                          = 256
	schedulerRefillWatermark                   = 64
	orphanCleanupChunkSize                     = 1000
	variantGrid                   ThumbVariant = "grid"
	variantPreview                ThumbVariant = "preview"
	variantThumbhash              ThumbVariant = "thumbhash"
)

// ErrRootUnavailable indicates that the requested root was removed, relocated,
// purged, or shut down while a media request was queued or executing.
var ErrRootUnavailable = errors.New("root unavailable")

// ThumbVariant identifies a cached derivative variant handled by MediaScheduler.
type ThumbVariant string

// ThumbhashUpdate pairs an asset ID with its newly persisted base64 ThumbHash.
type ThumbhashUpdate struct {
	AssetID   int64
	Thumbhash string
}

// ThumbhashBatchEvent notifies UI listeners after ThumbHashes are committed to SQLite.
type ThumbhashBatchEvent struct {
	LibraryUUID string
	Updates     []ThumbhashUpdate
}

// ThumbRequest describes a thumbnail or preview generation task.
type ThumbRequest struct {
	RootID              int64
	AssetID             int64
	SourcePath          string
	UUID                string
	Rev                 int64
	Format              string
	SizeBytes           int64
	Width               int
	Height              int
	Orientation         int
	ColorSpace          string
	Variant             ThumbVariant
	ExpectedMutationSeq uint64
}

// ThumbPrewarmState reports low-priority background thumbnail prewarming progress.
type ThumbPrewarmState struct {
	LibraryUUID string
	Active      bool
	Manual      bool
	Completed   int
	Total       int
	RootIDs     []int64
}

// ThumbhashState reports library-wide background ThumbHash backfill progress.
type ThumbhashState struct {
	LibraryUUID string
	Active      bool
	Completed   int
	Total       int
}

type thumbPriority int

const (
	prioIdle thumbPriority = iota
	prioLow
	prioHigh
)

type thumbKey struct {
	uuid    string
	rev     int64
	variant ThumbVariant
}

type thumbCall struct {
	key               thumbKey
	req               ThumbRequest
	gen               uint64
	priority          thumbPriority
	enqueuedAt        time.Time
	fromPrewarm       bool
	inLowQueue        bool
	prewarmCountedOut bool
	waiters           int
	started           bool
	dropped           bool
	done              chan struct{}
	res               media.ThumbResult
	err               error
	cancel            context.CancelFunc
	execID            uint64
}

type genSlot struct {
	inFlight  int
	cancels   map[uint64]context.CancelFunc
	drainedCh chan struct{}
}

type rootMediaState struct {
	generation uint64
	slots      map[uint64]*genSlot
}

type callQueue struct {
	items []*thumbCall
	head  int
}

func (q *callQueue) len() int {
	return len(q.items) - q.head
}

func (q *callQueue) push(c *thumbCall) {
	q.items = append(q.items, c)
}

func (q *callQueue) popFront() *thumbCall {
	if q.head >= len(q.items) {
		return nil
	}
	c := q.items[q.head]
	q.items[q.head] = nil
	q.head++
	if q.head == len(q.items) {
		q.items = nil
		q.head = 0
	} else if q.head >= 64 && q.head*2 >= len(q.items) {
		n := copy(q.items, q.items[q.head:])
		clear(q.items[n:])
		q.items = q.items[:n]
		q.head = 0
	}
	return c
}

func (q *callQueue) filterInPlace(keep func(*thumbCall) bool) {
	if q.len() == 0 {
		q.items = nil
		q.head = 0
		return
	}
	kept := q.items[:0]
	for i := q.head; i < len(q.items); i++ {
		c := q.items[i]
		if keep(c) {
			kept = append(kept, c)
		}
	}
	clear(q.items[len(kept):])
	q.head = 0
	if len(kept) == 0 {
		q.items = nil
		return
	}
	q.items = kept
}

func (q *callQueue) reset() {
	if q.head < len(q.items) {
		clear(q.items[q.head:])
	}
	q.items = nil
	q.head = 0
}

type rootPageCursor struct {
	gen          uint64
	onlyMissing  bool
	phaseNull    bool
	started      bool
	lastCaptured int64
	lastID       int64
	hasMore      bool
	refilling    bool
}

type prewarmCandidate struct {
	id         int64
	uuid       string
	rev        int64
	rootID     int64
	relPath    string
	thumbhash  string
	rootAbsDir string
}

type backfillCandidate struct {
	id         int64
	uuid       string
	rev        int64
	rootID     int64
	relPath    string
	rootAbsDir string
}

type pendingThumbhash struct {
	assetID     int64
	rootID      int64
	gen         uint64
	thumbhash   string
	onlyIfEmpty bool
	failed      bool
	rev         int64
}

type mediaScheduler struct {
	sess              *Session
	backend           media.Backend
	cache             *media.ThumbCache
	thumbCapBytes     int64
	autoPrewarmBudget int
	maxWorkers        int
	maxBgWorkers      int
	maxIdleWorkers    int
	getHooks          func() SessionHooks
	shutdownCh        chan struct{}

	mu                   sync.Mutex
	stopping             bool
	purging              bool
	hasJobToken          bool
	workersRunning       int
	highInFlight         int
	lowInFlight          int
	idleInFlight         int
	cleanupInFlight      int
	flushInFlight        int
	refillInFlight       int
	capRunning           bool
	capCancel            context.CancelFunc
	capDoneCh            chan struct{}
	idleCh               chan struct{}
	nextExecID           uint64
	rootMutationSeq      uint64
	purgeSeq             uint64
	rootInvalidatedAt    map[int64]uint64
	highQueue            []*thumbCall
	lowQueue             callQueue
	idleQueue            callQueue
	calls                map[thumbKey]*thumbCall
	callsPeak            int
	roots                map[int64]*rootMediaState
	prewarmTotal         int
	prewarmCompleted     int
	prewarmRootPending   map[int64]int
	prewarmManualRoots   map[int64]struct{}
	prewarmCursors       map[int64]*rootPageCursor
	backfillCursors      map[int64]*rootPageCursor
	lastPrewarmEmit      time.Time
	thumbhashCompleted   int
	thumbhashTotal       int
	thumbhashCountsKnown bool
	thumbhashRefreshSeq  uint64
	lastThumbhashEmit    time.Time
	lastThumbhashActive  bool
	cacheSizeKnown       bool
	cachedBytesApprox    int64
	bytesWrittenSinceCap int64
	pendingHashes        []pendingThumbhash
	flushTimer           *time.Timer
	lastHashFlush        time.Time
}

func newMediaScheduler(
	sess *Session,
	backend media.Backend,
	thumbCapBytes int64,
	autoPrewarmBudget int,
	getHooks func() SessionHooks,
) *mediaScheduler {
	if backend == nil {
		backend = media.NewBackend()
	}
	if thumbCapBytes < 0 {
		thumbCapBytes = DefaultThumbCapBytes
	}
	if autoPrewarmBudget < 0 {
		autoPrewarmBudget = DefaultAutoPrewarmBudget
	}
	maxWorkers := max(2, min(runtime.GOMAXPROCS(0), 6))
	reservedHigh := 1
	if maxWorkers >= 4 {
		reservedHigh = 2
	}
	maxBgWorkers := max(1, maxWorkers-reservedHigh)
	maxIdleWorkers := max(1, min(2, maxBgWorkers))
	idleCh := make(chan struct{})
	close(idleCh)
	return &mediaScheduler{
		sess:               sess,
		backend:            backend,
		cache:              media.NewThumbCache(sess.ThumbsDir),
		thumbCapBytes:      thumbCapBytes,
		autoPrewarmBudget:  autoPrewarmBudget,
		maxWorkers:         maxWorkers,
		maxBgWorkers:       maxBgWorkers,
		maxIdleWorkers:     maxIdleWorkers,
		getHooks:           getHooks,
		shutdownCh:         make(chan struct{}),
		idleCh:             idleCh,
		rootMutationSeq:    1,
		rootInvalidatedAt:  make(map[int64]uint64),
		calls:              make(map[thumbKey]*thumbCall),
		roots:              make(map[int64]*rootMediaState),
		prewarmRootPending: make(map[int64]int),
		prewarmManualRoots: make(map[int64]struct{}),
		prewarmCursors:     make(map[int64]*rootPageCursor),
		backfillCursors:    make(map[int64]*rootPageCursor),
		lastHashFlush:      time.Now(),
	}
}

func (m *mediaScheduler) emitPrewarmChanged(force bool) {
	if m.getHooks == nil {
		return
	}
	fn := m.getHooks().OnPrewarmChanged
	if fn == nil {
		return
	}
	st, emit := m.snapshotPrewarmForEmit(force)
	if !emit {
		return
	}
	fn(st)
}

func (m *mediaScheduler) snapshotPrewarmForEmit(force bool) (ThumbPrewarmState, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now()
	if !force && now.Sub(m.lastPrewarmEmit) < prewarmEmitInterval {
		return ThumbPrewarmState{}, false
	}
	m.lastPrewarmEmit = now
	return m.stateLocked(), true
}

func (m *mediaScheduler) state() ThumbPrewarmState {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.stateLocked()
}

func (m *mediaScheduler) thumbhashActiveLocked() bool {
	return len(m.backfillCursors) > 0 || m.idleQueue.len() > 0 || m.idleInFlight > 0
}

func (m *mediaScheduler) thumbhashStateLocked() ThumbhashState {
	return ThumbhashState{
		LibraryUUID: m.sess.Meta.UUID,
		Active:      m.thumbhashActiveLocked(),
		Completed:   m.thumbhashCompleted,
		Total:       m.thumbhashTotal,
	}
}

func (m *mediaScheduler) emitThumbhashChanged(st ThumbhashState) {
	if m.getHooks == nil {
		return
	}
	fn := m.getHooks().OnThumbhashChanged
	if fn == nil {
		return
	}
	fn(st)
}

func (m *mediaScheduler) thumbhashState() ThumbhashState {
	m.mu.Lock()
	known := m.thumbhashCountsKnown
	stopping := m.stopping
	purging := m.purging
	st := m.thumbhashStateLocked()
	m.mu.Unlock()
	if known || stopping || purging || m.sess.IsClosed() {
		return st
	}
	m.refreshThumbhashProgress(false, false)
	m.mu.Lock()
	st = m.thumbhashStateLocked()
	m.mu.Unlock()
	return st
}

func (m *mediaScheduler) refreshThumbhashProgress(force bool, emit bool) {
	m.mu.Lock()
	if m.stopping || m.purging || m.sess.IsClosed() {
		m.mu.Unlock()
		return
	}
	if emit && !force && !m.lastThumbhashEmit.IsZero() && time.Since(m.lastThumbhashEmit) < prewarmEmitInterval {
		m.mu.Unlock()
		return
	}
	m.thumbhashRefreshSeq++
	seq := m.thumbhashRefreshSeq
	m.mu.Unlock()

	q := m.sess.readQueries()
	if q == nil {
		return
	}
	qCtx, cancel := context.WithTimeout(context.Background(), thumbhashProgressQueryTimeout)
	defer cancel()
	row, err := q.CountThumbhashProgress(qCtx)
	if err != nil {
		return
	}

	total := int(row.Total)
	completed := max(0, total-int(row.Remaining))

	m.mu.Lock()
	if m.stopping || m.purging || m.thumbhashRefreshSeq != seq {
		m.mu.Unlock()
		return
	}
	m.thumbhashTotal = total
	m.thumbhashCompleted = completed
	m.thumbhashCountsKnown = true
	st := m.thumbhashStateLocked()
	if !emit {
		m.mu.Unlock()
		return
	}
	if !force && !m.lastThumbhashEmit.IsZero() && time.Since(m.lastThumbhashEmit) < prewarmEmitInterval && st.Active == m.lastThumbhashActive {
		m.mu.Unlock()
		return
	}
	m.lastThumbhashEmit = time.Now()
	m.lastThumbhashActive = st.Active
	m.mu.Unlock()

	m.emitThumbhashChanged(st)
}

func (m *mediaScheduler) runAsyncThumbhashRefresh() {
	defer func() {
		m.mu.Lock()
		if m.cleanupInFlight > 0 {
			m.cleanupInFlight--
		}
		shouldRelease := m.releaseActivityTokenIfIdleLocked()
		m.mu.Unlock()
		if shouldRelease {
			m.sess.ReleaseJob()
		}
	}()
	m.refreshThumbhashProgress(true, true)
}

func (m *mediaScheduler) stateLocked() ThumbPrewarmState {
	if len(m.prewarmRootPending) == 0 && len(m.prewarmCursors) == 0 {
		return ThumbPrewarmState{LibraryUUID: m.sess.Meta.UUID}
	}
	idSet := make(map[int64]struct{}, len(m.prewarmRootPending)+len(m.prewarmCursors))
	for id, pending := range m.prewarmRootPending {
		if pending > 0 {
			idSet[id] = struct{}{}
		}
	}
	for id, cur := range m.prewarmCursors {
		if cur != nil && cur.hasMore {
			idSet[id] = struct{}{}
		}
	}
	if len(idSet) == 0 {
		return ThumbPrewarmState{LibraryUUID: m.sess.Meta.UUID}
	}
	rootIDs := make([]int64, 0, len(idSet))
	for id := range idSet {
		rootIDs = append(rootIDs, id)
	}
	slices.Sort(rootIDs)
	return ThumbPrewarmState{
		LibraryUUID: m.sess.Meta.UUID,
		Active:      true,
		Manual:      len(m.prewarmManualRoots) > 0,
		Completed:   m.prewarmCompleted,
		Total:       m.prewarmTotal,
		RootIDs:     rootIDs,
	}
}

func (m *mediaScheduler) currentGenLocked(rootID int64) uint64 {
	rs := m.roots[rootID]
	if rs == nil {
		rs = &rootMediaState{
			generation: 1,
			slots:      make(map[uint64]*genSlot),
		}
		m.roots[rootID] = rs
	}
	return rs.generation
}

func (m *mediaScheduler) isCurrentGen(rootID int64, gen uint64) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return !m.stopping && !m.purging && m.isCurrentGenLocked(rootID, gen)
}

func (m *mediaScheduler) isCurrentGenLocked(rootID int64, gen uint64) bool {
	rs := m.roots[rootID]
	if rs == nil {
		return false
	}
	return rs.generation == gen
}

func (m *mediaScheduler) mutationSeq() uint64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.rootMutationSeq
}

func (m *mediaScheduler) acquireActivityTokenLocked() bool {
	if m.hasJobToken {
		return true
	}
	if err := m.sess.acquireFollowOnJob(); err != nil {
		return false
	}
	m.hasJobToken = true
	m.idleCh = make(chan struct{})
	return true
}

func (m *mediaScheduler) releaseActivityTokenIfIdleLocked() bool {
	if !m.hasJobToken {
		return false
	}
	if m.workersRunning > 0 || m.cleanupInFlight > 0 || m.capRunning || m.flushInFlight > 0 || m.refillInFlight > 0 {
		return false
	}
	m.hasJobToken = false
	close(m.idleCh)
	return true
}

func (m *mediaScheduler) ensureWorkersLocked() {
	if m.stopping || m.purging {
		return
	}
	highTarget := m.highInFlight + len(m.highQueue)
	bgWanted := m.lowInFlight + m.lowQueue.len() + min(m.maxIdleWorkers, m.idleInFlight+m.idleQueue.len())
	bgTarget := min(m.maxBgWorkers, bgWanted)
	target := min(m.maxWorkers, highTarget+bgTarget)
	for m.workersRunning < target {
		if !m.acquireActivityTokenLocked() {
			return
		}
		m.workersRunning++
		go m.workerLoop()
	}
}

func (m *mediaScheduler) resumeWorkers() {
	m.mu.Lock()
	if !m.stopping && !m.purging && (len(m.highQueue) > 0 || m.lowQueue.len() > 0 || m.idleQueue.len() > 0) {
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()
}

func ensureDoneLocked(call *thumbCall) chan struct{} {
	if call.done == nil {
		call.done = make(chan struct{})
	}
	return call.done
}

func closeDoneLocked(call *thumbCall) {
	if call.done != nil {
		close(call.done)
	}
}

func (m *mediaScheduler) putCallLocked(key thumbKey, call *thumbCall) {
	m.calls[key] = call
	if len(m.calls) > m.callsPeak {
		m.callsPeak = len(m.calls)
	}
}

func (m *mediaScheduler) deleteCallLocked(key thumbKey, call *thumbCall) {
	if cur := m.calls[key]; cur == call {
		delete(m.calls, key)
	}
	if len(m.calls) == 0 && m.callsPeak >= 1024 {
		m.calls = make(map[thumbKey]*thumbCall)
		m.callsPeak = 0
	}
}

func removeFromCallQueueLocked(queue []*thumbCall, target *thumbCall) []*thumbCall {
	kept := queue[:0]
	for _, c := range queue {
		if c != target {
			kept = append(kept, c)
		}
	}
	clear(queue[len(kept):])
	return kept
}

func (m *mediaScheduler) supersedeIdleThumbhashLocked(uuid string, rev, rootID int64, gen uint64) {
	idleKey := thumbKey{uuid: uuid, rev: rev, variant: variantThumbhash}
	idleCall, ok := m.calls[idleKey]
	if !ok || idleCall.dropped || idleCall.rootID() != rootID || idleCall.gen != gen {
		return
	}
	if !idleCall.started {
		idleCall.dropped = true
		idleCall.err = context.Canceled
		m.deleteCallLocked(idleKey, idleCall)
		closeDoneLocked(idleCall)
		return
	}
	if idleCall.cancel != nil {
		idleCall.cancel()
	}
}

func (m *mediaScheduler) hasPendingThumbhashLocked(assetID, rootID int64, gen uint64) bool {
	for _, h := range m.pendingHashes {
		if h.assetID == assetID && h.rootID == rootID && h.gen == gen {
			return true
		}
	}
	return false
}

func (m *mediaScheduler) ensureGridThumb(ctx context.Context, req ThumbRequest) (media.ThumbResult, error) {
	if req.Variant == "" {
		req.Variant = variantGrid
	}
	return m.ensureHighThumb(ctx, req)
}

func (m *mediaScheduler) ensureHighThumb(ctx context.Context, req ThumbRequest) (media.ThumbResult, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return media.ThumbResult{}, err
	}
	if req.Variant == "" {
		req.Variant = variantGrid
	}
	key := thumbKey{uuid: req.UUID, rev: req.Rev, variant: req.Variant}

	m.mu.Lock()
	if m.stopping || m.purging {
		m.mu.Unlock()
		return media.ThumbResult{}, ErrRootUnavailable
	}
	if req.ExpectedMutationSeq != 0 && (m.purgeSeq > req.ExpectedMutationSeq || m.rootInvalidatedAt[req.RootID] > req.ExpectedMutationSeq) {
		m.mu.Unlock()
		return media.ThumbResult{}, ErrRootUnavailable
	}
	gen := m.currentGenLocked(req.RootID)
	if req.Variant == variantGrid {
		m.supersedeIdleThumbhashLocked(req.UUID, req.Rev, req.RootID, gen)
	}
	call, exists := m.calls[key]
	if exists && (call.dropped || call.rootID() != req.RootID || call.gen != gen) {
		exists = false
	}
	var doneCh chan struct{}
	if exists {
		call.waiters++
		doneCh = ensureDoneLocked(call)
		if !call.started {
			call.priority = prioHigh
			call.enqueuedAt = time.Now()
			if call.inLowQueue {
				call.inLowQueue = false
				m.lowQueue.filterInPlace(func(c *thumbCall) bool { return c != call })
			}
			m.highQueue = removeFromCallQueueLocked(m.highQueue, call)
			m.highQueue = append(m.highQueue, call)
			m.ensureWorkersLocked()
		} else if call.priority == prioLow {
			call.priority = prioHigh
		}
	} else {
		if !m.acquireActivityTokenLocked() {
			m.mu.Unlock()
			return media.ThumbResult{}, ErrRootUnavailable
		}
		doneCh = make(chan struct{})
		call = &thumbCall{
			key:        key,
			req:        req,
			gen:        gen,
			priority:   prioHigh,
			enqueuedAt: time.Now(),
			waiters:    1,
			done:       doneCh,
		}
		m.putCallLocked(key, call)
		m.highQueue = append(m.highQueue, call)
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()

	select {
	case <-doneCh:
		return call.res, call.err
	case <-ctx.Done():
		m.mu.Lock()
		if call.waiters > 0 {
			call.waiters--
		}
		if call.waiters == 0 {
			if call.fromPrewarm && !call.prewarmCountedOut {
				if !call.started && call.priority == prioHigh {
					call.priority = prioLow
					m.highQueue = removeFromCallQueueLocked(m.highQueue, call)
					if !call.inLowQueue {
						call.inLowQueue = true
						m.lowQueue.push(call)
					}
					m.ensureWorkersLocked()
				}
			} else {
				if !call.started && !call.dropped {
					call.dropped = true
					call.err = ctx.Err()
					m.deleteCallLocked(key, call)
					m.highQueue = removeFromCallQueueLocked(m.highQueue, call)
					closeDoneLocked(call)
				} else if call.cancel != nil {
					call.cancel()
				}
			}
		}
		m.mu.Unlock()
		return media.ThumbResult{}, ctx.Err()
	}
}

func (c *thumbCall) rootID() int64 {
	return c.req.RootID
}

func (m *mediaScheduler) enqueueAutoPrewarm(ctx context.Context, rootID int64) error {
	if m.autoPrewarmBudget == 0 {
		return nil
	}
	return m.enqueuePrewarmWithOptions(ctx, rootID, m.autoPrewarmBudget, false, false)
}

func (m *mediaScheduler) enqueueResumeAutoPrewarm(ctx context.Context, rootID int64) error {
	if m.autoPrewarmBudget == 0 {
		return nil
	}
	return m.enqueuePrewarmWithOptions(ctx, rootID, m.autoPrewarmBudget, true, false)
}

func (m *mediaScheduler) enqueuePrewarm(ctx context.Context, rootID int64, limit int) error {
	return m.enqueuePrewarmWithOptions(ctx, rootID, limit, false, true)
}

func (m *mediaScheduler) enqueuePrewarmWithOptions(ctx context.Context, rootID int64, limit int, onlyMissingThumbhash bool, manual bool) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}

	m.mu.Lock()
	if m.stopping || m.purging {
		m.mu.Unlock()
		return nil
	}
	startGen := m.currentGenLocked(rootID)
	needMeasure := m.thumbCapBytes > 0 && !m.cacheSizeKnown
	overCap := m.isOverPrewarmCapLocked()
	m.mu.Unlock()

	if overCap {
		return nil
	}
	if needMeasure {
		size, err := m.cache.TotalSize(ctx)
		if err != nil {
			if errors.Is(err, context.Canceled) {
				return err
			}
		} else {
			m.mu.Lock()
			m.cachedBytesApprox = size
			m.cacheSizeKnown = true
			overCap = m.isOverPrewarmCapLocked()
			m.mu.Unlock()
			if overCap {
				return nil
			}
		}
	}

	var requests []ThumbRequest
	var cursor *rootPageCursor
	if limit > 0 {
		rows, err := m.sess.readQueries().ListRecentOnlineAssetsWithRootPathByRoot(ctx, sqlcgen.ListRecentOnlineAssetsWithRootPathByRootParams{
			RootID: rootID,
			Limit:  int64(limit),
		})
		if err != nil {
			return err
		}
		candidates := make([]prewarmCandidate, 0, len(rows))
		for _, r := range rows {
			candidates = append(candidates, prewarmCandidate{
				id:         r.ID,
				uuid:       r.Uuid,
				rev:        r.Rev,
				rootID:     r.RootID,
				relPath:    r.RelPath,
				thumbhash:  r.Thumbhash,
				rootAbsDir: r.RootAbsPath,
			})
		}
		requests, err = m.filterPrewarmCandidates(ctx, candidates, onlyMissingThumbhash)
		if err != nil {
			return err
		}
	} else {
		cursor = &rootPageCursor{
			gen:         startGen,
			onlyMissing: onlyMissingThumbhash,
			hasMore:     true,
		}
		var err error
		requests, err = m.fetchNextPrewarmRequests(ctx, rootID, cursor)
		if err != nil {
			return err
		}
	}

	if len(requests) == 0 {
		return nil
	}

	m.mu.Lock()
	if m.stopping || m.purging || !m.isCurrentGenLocked(rootID, startGen) || m.isOverPrewarmCapLocked() {
		m.mu.Unlock()
		return nil
	}
	if cursor != nil {
		if cursor.hasMore {
			m.prewarmCursors[rootID] = cursor
		} else {
			delete(m.prewarmCursors, rootID)
		}
	}
	added := m.enqueuePrewarmBatchLocked(rootID, startGen, requests)
	if added > 0 {
		if manual {
			m.prewarmManualRoots[rootID] = struct{}{}
		}
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()

	if added > 0 {
		m.emitPrewarmChanged(true)
	}
	return nil
}

func (m *mediaScheduler) fetchNextPrewarmRequests(ctx context.Context, rootID int64, cur *rootPageCursor) ([]ThumbRequest, error) {
	q := m.sess.readQueries()
	for cur.hasMore {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		var candidates []prewarmCandidate
		if !cur.phaseNull {
			var rows []sqlcgen.ListOnlineAssetsWithRootPathByRootPageCapturedFirstRow
			if !cur.started {
				var err error
				rows, err = q.ListOnlineAssetsWithRootPathByRootPageCapturedFirst(ctx, sqlcgen.ListOnlineAssetsWithRootPathByRootPageCapturedFirstParams{
					RootID: rootID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, err
				}
			} else {
				afterRows, err := q.ListOnlineAssetsWithRootPathByRootPageAfterCaptured(ctx, sqlcgen.ListOnlineAssetsWithRootPathByRootPageAfterCapturedParams{
					RootID:       rootID,
					CapturedAt:   sql.NullInt64{Int64: cur.lastCaptured, Valid: true},
					CapturedAt_2: sql.NullInt64{Int64: cur.lastCaptured, Valid: true},
					ID:           cur.lastID,
					Limit:        schedulerPageSize,
				})
				if err != nil {
					return nil, err
				}
				rows = make([]sqlcgen.ListOnlineAssetsWithRootPathByRootPageCapturedFirstRow, len(afterRows))
				for i, r := range afterRows {
					rows[i] = sqlcgen.ListOnlineAssetsWithRootPathByRootPageCapturedFirstRow(r)
				}
			}
			for _, r := range rows {
				candidates = append(candidates, prewarmCandidate{
					id:         r.ID,
					uuid:       r.Uuid,
					rev:        r.Rev,
					rootID:     r.RootID,
					relPath:    r.RelPath,
					thumbhash:  r.Thumbhash,
					rootAbsDir: r.RootAbsPath,
				})
			}
			if len(rows) > 0 {
				last := rows[len(rows)-1]
				cur.lastCaptured = last.CapturedAt.Int64
				cur.lastID = last.ID
				cur.started = true
			}
			if len(rows) < schedulerPageSize {
				cur.phaseNull = true
				cur.started = false
			}
		}
		if cur.phaseNull && len(candidates) == 0 {
			var nullRows []sqlcgen.ListOnlineAssetsWithRootPathByRootPageNullFirstRow
			if !cur.started {
				var err error
				nullRows, err = q.ListOnlineAssetsWithRootPathByRootPageNullFirst(ctx, sqlcgen.ListOnlineAssetsWithRootPathByRootPageNullFirstParams{
					RootID: rootID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, err
				}
			} else {
				afterRows, err := q.ListOnlineAssetsWithRootPathByRootPageAfterNull(ctx, sqlcgen.ListOnlineAssetsWithRootPathByRootPageAfterNullParams{
					RootID: rootID,
					ID:     cur.lastID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, err
				}
				nullRows = make([]sqlcgen.ListOnlineAssetsWithRootPathByRootPageNullFirstRow, len(afterRows))
				for i, r := range afterRows {
					nullRows[i] = sqlcgen.ListOnlineAssetsWithRootPathByRootPageNullFirstRow(r)
				}
			}
			for _, r := range nullRows {
				candidates = append(candidates, prewarmCandidate{
					id:         r.ID,
					uuid:       r.Uuid,
					rev:        r.Rev,
					rootID:     r.RootID,
					relPath:    r.RelPath,
					thumbhash:  r.Thumbhash,
					rootAbsDir: r.RootAbsPath,
				})
			}
			if len(nullRows) > 0 {
				last := nullRows[len(nullRows)-1]
				cur.lastID = last.ID
				cur.started = true
			}
			if len(nullRows) < schedulerPageSize {
				cur.hasMore = false
			}
		}
		if len(candidates) == 0 {
			continue
		}
		reqs, err := m.filterPrewarmCandidates(ctx, candidates, cur.onlyMissing)
		if err != nil {
			return nil, err
		}
		if len(reqs) > 0 {
			return reqs, nil
		}
	}
	return nil, nil
}

func (m *mediaScheduler) filterPrewarmCandidates(ctx context.Context, candidates []prewarmCandidate, onlyMissingThumbhash bool) ([]ThumbRequest, error) {
	var requests []ThumbRequest
	for _, c := range candidates {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		relNative := filepath.FromSlash(c.relPath)
		if !filepath.IsLocal(relNative) || relNative == "." {
			continue
		}
		if onlyMissingThumbhash {
			if c.thumbhash != "" || hasCachedGridThumb(m.cache, c.uuid, c.rev) {
				continue
			}
		} else if c.thumbhash != "" && hasCachedGridThumb(m.cache, c.uuid, c.rev) {
			continue
		}
		requests = append(requests, ThumbRequest{
			RootID:     c.rootID,
			AssetID:    c.id,
			SourcePath: filepath.Join(c.rootAbsDir, relNative),
			UUID:       c.uuid,
			Rev:        c.rev,
			Variant:    variantGrid,
		})
	}
	return requests, nil
}

func (m *mediaScheduler) enqueuePrewarmBatchLocked(rootID int64, gen uint64, requests []ThumbRequest) int {
	added := 0
	for _, req := range requests {
		m.supersedeIdleThumbhashLocked(req.UUID, req.Rev, rootID, gen)
		key := thumbKey{uuid: req.UUID, rev: req.Rev, variant: req.Variant}
		if existing, ok := m.calls[key]; ok && !existing.dropped && existing.gen == gen && existing.rootID() == rootID {
			continue
		}
		if added == 0 && !m.acquireActivityTokenLocked() {
			break
		}
		call := &thumbCall{
			key:         key,
			req:         req,
			gen:         gen,
			priority:    prioLow,
			fromPrewarm: true,
			inLowQueue:  true,
		}
		m.putCallLocked(key, call)
		m.lowQueue.push(call)
		m.prewarmTotal++
		m.prewarmRootPending[rootID]++
		added++
	}
	return added
}

func (m *mediaScheduler) enqueueThumbhashBackfill(ctx context.Context, rootID int64) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}

	m.mu.Lock()
	if m.stopping || m.purging {
		m.mu.Unlock()
		return nil
	}
	startGen := m.currentGenLocked(rootID)
	m.mu.Unlock()

	cur := &rootPageCursor{
		gen:     startGen,
		hasMore: true,
	}
	requests, err := m.fetchNextBackfillRequests(ctx, rootID, cur)
	if err != nil {
		return err
	}
	if len(requests) == 0 {
		return nil
	}

	m.mu.Lock()
	if m.stopping || m.purging || !m.isCurrentGenLocked(rootID, startGen) {
		m.mu.Unlock()
		return nil
	}
	if cur.hasMore {
		m.backfillCursors[rootID] = cur
	} else {
		delete(m.backfillCursors, rootID)
	}
	added := m.enqueueBackfillBatchLocked(rootID, startGen, requests)
	if added > 0 {
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()
	if added > 0 {
		m.refreshThumbhashProgress(true, true)
	}
	return nil
}

func (m *mediaScheduler) fetchNextBackfillRequests(ctx context.Context, rootID int64, cur *rootPageCursor) ([]ThumbRequest, error) {
	q := m.sess.readQueries()
	for cur.hasMore {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		var candidates []backfillCandidate
		if !cur.phaseNull {
			var rows []sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstRow
			if !cur.started {
				var err error
				rows, err = q.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirst(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstParams{
					RootID: rootID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, err
				}
			} else {
				afterRows, err := q.ListOnlineAssetsMissingThumbhashByRootPageAfterCaptured(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageAfterCapturedParams{
					RootID:       rootID,
					CapturedAt:   sql.NullInt64{Int64: cur.lastCaptured, Valid: true},
					CapturedAt_2: sql.NullInt64{Int64: cur.lastCaptured, Valid: true},
					ID:           cur.lastID,
					Limit:        schedulerPageSize,
				})
				if err != nil {
					return nil, err
				}
				rows = make([]sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstRow, len(afterRows))
				for i, r := range afterRows {
					rows[i] = sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstRow(r)
				}
			}
			for _, r := range rows {
				candidates = append(candidates, backfillCandidate{
					id:         r.ID,
					uuid:       r.Uuid,
					rev:        r.Rev,
					rootID:     r.RootID,
					relPath:    r.RelPath,
					rootAbsDir: r.RootAbsPath,
				})
			}
			if len(rows) > 0 {
				last := rows[len(rows)-1]
				cur.lastCaptured = last.CapturedAt.Int64
				cur.lastID = last.ID
				cur.started = true
			}
			if len(rows) < schedulerPageSize {
				cur.phaseNull = true
				cur.started = false
			}
		}
		if cur.phaseNull && len(candidates) == 0 {
			var nullRows []sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageNullFirstRow
			if !cur.started {
				var err error
				nullRows, err = q.ListOnlineAssetsMissingThumbhashByRootPageNullFirst(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageNullFirstParams{
					RootID: rootID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, err
				}
			} else {
				afterRows, err := q.ListOnlineAssetsMissingThumbhashByRootPageAfterNull(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageAfterNullParams{
					RootID: rootID,
					ID:     cur.lastID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, err
				}
				nullRows = make([]sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageNullFirstRow, len(afterRows))
				for i, r := range afterRows {
					nullRows[i] = sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageNullFirstRow(r)
				}
			}
			for _, r := range nullRows {
				candidates = append(candidates, backfillCandidate{
					id:         r.ID,
					uuid:       r.Uuid,
					rev:        r.Rev,
					rootID:     r.RootID,
					relPath:    r.RelPath,
					rootAbsDir: r.RootAbsPath,
				})
			}
			if len(nullRows) > 0 {
				last := nullRows[len(nullRows)-1]
				cur.lastID = last.ID
				cur.started = true
			}
			if len(nullRows) < schedulerPageSize {
				cur.hasMore = false
			}
		}
		if len(candidates) == 0 {
			continue
		}
		var requests []ThumbRequest
		for _, r := range candidates {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			relNative := filepath.FromSlash(r.relPath)
			if !filepath.IsLocal(relNative) || relNative == "." {
				continue
			}
			requests = append(requests, ThumbRequest{
				RootID:     r.rootID,
				AssetID:    r.id,
				SourcePath: filepath.Join(r.rootAbsDir, relNative),
				UUID:       r.uuid,
				Rev:        r.rev,
				Variant:    variantThumbhash,
			})
		}
		if len(requests) > 0 {
			return requests, nil
		}
	}
	return nil, nil
}

func (m *mediaScheduler) enqueueBackfillBatchLocked(rootID int64, gen uint64, requests []ThumbRequest) int {
	added := 0
	for _, req := range requests {
		gridKey := thumbKey{uuid: req.UUID, rev: req.Rev, variant: variantGrid}
		if existingGrid, ok := m.calls[gridKey]; ok && !existingGrid.dropped && existingGrid.gen == gen && existingGrid.rootID() == rootID {
			continue
		}
		if m.hasPendingThumbhashLocked(req.AssetID, rootID, gen) {
			continue
		}
		idleKey := thumbKey{uuid: req.UUID, rev: req.Rev, variant: variantThumbhash}
		if existingIdle, ok := m.calls[idleKey]; ok && !existingIdle.dropped && existingIdle.gen == gen && existingIdle.rootID() == rootID {
			continue
		}
		if added == 0 && !m.acquireActivityTokenLocked() {
			break
		}
		call := &thumbCall{
			key:      idleKey,
			req:      req,
			gen:      gen,
			priority: prioIdle,
		}
		m.putCallLocked(idleKey, call)
		m.idleQueue.push(call)
		added++
	}
	return added
}

func (m *mediaScheduler) maybeSchedulePageRefillLocked() {
	if m.stopping || m.purging {
		return
	}
	if m.lowQueue.len() <= schedulerRefillWatermark && len(m.prewarmCursors) > 0 && !m.isOverPrewarmCapLocked() {
		for rootID, cur := range m.prewarmCursors {
			if cur == nil || cur.refilling || !cur.hasMore {
				continue
			}
			if !m.acquireActivityTokenLocked() {
				return
			}
			cur.refilling = true
			m.refillInFlight++
			go m.refillPrewarmPage(rootID, cur)
			break
		}
	}
	if m.idleQueue.len() <= schedulerRefillWatermark && len(m.backfillCursors) > 0 {
		for rootID, cur := range m.backfillCursors {
			if cur == nil || cur.refilling || !cur.hasMore {
				continue
			}
			if !m.acquireActivityTokenLocked() {
				return
			}
			cur.refilling = true
			m.refillInFlight++
			go m.refillBackfillPage(rootID, cur)
			break
		}
	}
}

func (m *mediaScheduler) refillPrewarmPage(rootID int64, cur *rootPageCursor) {
	var notifyPrewarm bool
	var prewarmDone bool
	defer func() {
		m.mu.Lock()
		cur.refilling = false
		if m.refillInFlight > 0 {
			m.refillInFlight--
		}
		if len(m.prewarmRootPending) == 0 && len(m.prewarmCursors) == 0 {
			m.prewarmTotal = 0
			m.prewarmCompleted = 0
			clear(m.prewarmManualRoots)
		}
		prewarmDone = len(m.prewarmRootPending) == 0 && len(m.prewarmCursors) == 0
		shouldRelease := m.releaseActivityTokenIfIdleLocked()
		m.mu.Unlock()

		if notifyPrewarm {
			m.emitPrewarmChanged(prewarmDone)
		}
		if shouldRelease {
			m.sess.ReleaseJob()
		}
	}()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	stopCh := make(chan struct{})
	defer close(stopCh)
	go func() {
		select {
		case <-m.shutdownCh:
			cancel()
		case <-stopCh:
		}
	}()

	reqs, err := m.fetchNextPrewarmRequests(ctx, rootID, cur)

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.prewarmCursors[rootID] != cur || m.stopping || m.purging || !m.isCurrentGenLocked(rootID, cur.gen) || m.isOverPrewarmCapLocked() {
		if m.prewarmCursors[rootID] == cur {
			delete(m.prewarmCursors, rootID)
			if m.prewarmRootPending[rootID] == 0 {
				delete(m.prewarmManualRoots, rootID)
			}
			notifyPrewarm = true
		}
		return
	}
	if err != nil || !cur.hasMore {
		delete(m.prewarmCursors, rootID)
		if m.prewarmRootPending[rootID] == 0 {
			delete(m.prewarmManualRoots, rootID)
		}
		notifyPrewarm = true
	}
	if len(reqs) > 0 {
		added := m.enqueuePrewarmBatchLocked(rootID, cur.gen, reqs)
		if added > 0 {
			notifyPrewarm = true
			m.ensureWorkersLocked()
		}
	}
}

func (m *mediaScheduler) refillBackfillPage(rootID int64, cur *rootPageCursor) {
	var emitThumbhashInactive bool
	defer func() {
		m.mu.Lock()
		cur.refilling = false
		if m.refillInFlight > 0 {
			m.refillInFlight--
		}
		shouldRelease := m.releaseActivityTokenIfIdleLocked()
		m.mu.Unlock()
		if emitThumbhashInactive {
			m.refreshThumbhashProgress(true, true)
		}
		if shouldRelease {
			m.sess.ReleaseJob()
		}
	}()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	stopCh := make(chan struct{})
	defer close(stopCh)
	go func() {
		select {
		case <-m.shutdownCh:
			cancel()
		case <-stopCh:
		}
	}()

	reqs, err := m.fetchNextBackfillRequests(ctx, rootID, cur)

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.backfillCursors[rootID] != cur || m.stopping || m.purging || !m.isCurrentGenLocked(rootID, cur.gen) {
		if m.backfillCursors[rootID] == cur {
			delete(m.backfillCursors, rootID)
		}
		emitThumbhashInactive = !m.stopping && !m.purging && m.lastThumbhashActive && !m.thumbhashActiveLocked() && len(m.pendingHashes) == 0 && m.flushInFlight == 0
		return
	}
	if err != nil || !cur.hasMore {
		delete(m.backfillCursors, rootID)
	}
	if len(reqs) > 0 {
		if added := m.enqueueBackfillBatchLocked(rootID, cur.gen, reqs); added > 0 {
			m.ensureWorkersLocked()
		}
	}
	emitThumbhashInactive = !m.stopping && !m.purging && m.lastThumbhashActive && !m.thumbhashActiveLocked() && len(m.pendingHashes) == 0 && m.flushInFlight == 0
}

func (m *mediaScheduler) isOverPrewarmCapLocked() bool {
	if m.thumbCapBytes <= 0 {
		return false
	}
	limit := int64(float64(m.thumbCapBytes) * prewarmCapStopRatio)
	return m.cachedBytesApprox >= limit
}

func (m *mediaScheduler) cancelPrewarm() {
	changed := false
	m.mu.Lock()
	if len(m.prewarmCursors) > 0 {
		clear(m.prewarmCursors)
		changed = true
	}
	if m.lowQueue.len() > 0 {
		m.lowQueue.filterInPlace(func(call *thumbCall) bool {
			if call.started || call.dropped {
				call.inLowQueue = false
				return false
			}
			if call.waiters > 0 {
				return true
			}
			call.inLowQueue = false
			call.dropped = true
			m.deleteCallLocked(call.key, call)
			closeDoneLocked(call)
			changed = true
			return false
		})
	}
	for _, call := range m.calls {
		if call.fromPrewarm && !call.prewarmCountedOut {
			call.prewarmCountedOut = true
			changed = true
		}
		if call.started && call.priority == prioLow && call.waiters == 0 && call.cancel != nil {
			call.cancel()
		}
	}
	if len(m.prewarmRootPending) > 0 || len(m.prewarmManualRoots) > 0 || m.prewarmTotal > 0 || m.prewarmCompleted > 0 {
		clear(m.prewarmRootPending)
		clear(m.prewarmManualRoots)
		m.prewarmTotal = 0
		m.prewarmCompleted = 0
		changed = true
	}
	m.mu.Unlock()

	if changed {
		m.emitPrewarmChanged(true)
	}
}

func (m *mediaScheduler) invalidateRoot(rootID int64) <-chan struct{} {
	changedPrewarm := false
	var waitChs []<-chan struct{}

	m.mu.Lock()
	m.rootMutationSeq++
	m.rootInvalidatedAt[rootID] = m.rootMutationSeq
	delete(m.prewarmCursors, rootID)
	delete(m.prewarmManualRoots, rootID)
	hadBackfillCursor := m.backfillCursors[rootID] != nil
	delete(m.backfillCursors, rootID)
	rs := m.roots[rootID]
	if rs == nil {
		m.roots[rootID] = &rootMediaState{
			generation: 2,
			slots:      make(map[uint64]*genSlot),
		}
		shouldRefreshThumbhash := !m.stopping && !m.purging && (hadBackfillCursor || m.lastThumbhashActive || m.thumbhashCountsKnown)
		var refreshStarted bool
		if shouldRefreshThumbhash && m.acquireActivityTokenLocked() {
			m.cleanupInFlight++
			refreshStarted = true
		}
		m.mu.Unlock()
		if refreshStarted {
			go m.runAsyncThumbhashRefresh()
		}
		return nil
	}

	oldGen := rs.generation
	rs.generation++

	m.highQueue = m.filterDropQueueLocked(m.highQueue, rootID, oldGen)
	m.filterDropCallQueueLocked(&m.lowQueue, rootID, oldGen)
	m.filterDropCallQueueLocked(&m.idleQueue, rootID, oldGen)

	for _, call := range m.calls {
		if call.rootID() == rootID && call.gen <= oldGen && call.fromPrewarm && !call.prewarmCountedOut {
			call.prewarmCountedOut = true
		}
	}
	if _, had := m.prewarmRootPending[rootID]; had {
		delete(m.prewarmRootPending, rootID)
		changedPrewarm = true
		if len(m.prewarmRootPending) == 0 && len(m.prewarmCursors) == 0 {
			m.prewarmTotal = 0
			m.prewarmCompleted = 0
		}
	}

	filteredHashes := m.pendingHashes[:0]
	for _, h := range m.pendingHashes {
		if h.rootID != rootID || h.gen > oldGen {
			filteredHashes = append(filteredHashes, h)
		}
	}
	m.pendingHashes = filteredHashes
	if len(m.pendingHashes) == 0 {
		m.stopFlushTimerLocked()
	}

	for slotGen, slot := range rs.slots {
		if slotGen > oldGen {
			continue
		}
		for _, c := range slot.cancels {
			c()
		}
		if slot.inFlight > 0 {
			waitChs = append(waitChs, slot.drainedCh)
		} else {
			delete(rs.slots, slotGen)
		}
	}
	shouldRefreshThumbhash := !m.stopping && !m.purging && (hadBackfillCursor || m.lastThumbhashActive || m.thumbhashCountsKnown)
	var refreshStarted bool
	if shouldRefreshThumbhash && m.acquireActivityTokenLocked() {
		m.cleanupInFlight++
		refreshStarted = true
	}
	m.mu.Unlock()

	if changedPrewarm {
		m.emitPrewarmChanged(true)
	}
	if refreshStarted {
		go m.runAsyncThumbhashRefresh()
	}

	return mergeWaitChannels(waitChs)
}

func (m *mediaScheduler) filterDropQueueLocked(queue []*thumbCall, rootID int64, maxGen uint64) []*thumbCall {
	kept := queue[:0]
	for _, call := range queue {
		if call.rootID() == rootID && call.gen <= maxGen {
			call.inLowQueue = false
			if !call.started && !call.dropped {
				call.dropped = true
				call.err = ErrRootUnavailable
				m.deleteCallLocked(call.key, call)
				closeDoneLocked(call)
			}
			continue
		}
		kept = append(kept, call)
	}
	clear(queue[len(kept):])
	return kept
}

func (m *mediaScheduler) filterDropCallQueueLocked(q *callQueue, rootID int64, maxGen uint64) {
	q.filterInPlace(func(call *thumbCall) bool {
		if call.rootID() == rootID && call.gen <= maxGen {
			call.inLowQueue = false
			if !call.started && !call.dropped {
				call.dropped = true
				call.err = ErrRootUnavailable
				m.deleteCallLocked(call.key, call)
				closeDoneLocked(call)
			}
			return false
		}
		return true
	})
}

func mergeWaitChannels(chs []<-chan struct{}) <-chan struct{} {
	if len(chs) == 0 {
		return nil
	}
	if len(chs) == 1 {
		return chs[0]
	}
	merged := make(chan struct{})
	go func() {
		for _, ch := range chs {
			<-ch
		}
		close(merged)
	}()
	return merged
}

func (m *mediaScheduler) scheduleOrphanCleanup(waitDrained <-chan struct{}, uuids []string) {
	if len(uuids) == 0 && waitDrained == nil {
		return
	}

	m.mu.Lock()
	if m.stopping {
		m.mu.Unlock()
		return
	}
	if !m.acquireActivityTokenLocked() {
		m.mu.Unlock()
		return
	}
	m.cleanupInFlight++
	m.mu.Unlock()

	go func() {
		defer func() {
			m.mu.Lock()
			if m.cleanupInFlight > 0 {
				m.cleanupInFlight--
			}
			if len(uuids) > 0 {
				m.cacheSizeKnown = false
			}
			shouldRelease := m.releaseActivityTokenIfIdleLocked()
			m.mu.Unlock()

			if shouldRelease {
				m.sess.ReleaseJob()
			}
		}()

		if waitDrained != nil {
			select {
			case <-waitDrained:
			case <-m.shutdownCh:
				return
			}
		}

		for start := 0; start < len(uuids); start += orphanCleanupChunkSize {
			select {
			case <-m.shutdownCh:
				return
			default:
			}
			end := min(len(uuids), start+orphanCleanupChunkSize)
			if invErr := m.cache.InvalidateAssets(uuids[start:end]); invErr != nil {
				continue
			}
		}
	}()
}

func (m *mediaScheduler) purge(ctx context.Context) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}

	var waitChs []<-chan struct{}
	m.mu.Lock()
	if m.stopping {
		m.mu.Unlock()
		return errors.New("library session is closing")
	}
	m.purging = true
	m.rootMutationSeq++
	m.purgeSeq = m.rootMutationSeq

	m.highQueue = m.dropAllUnstartedLocked(m.highQueue, ErrRootUnavailable)
	m.dropAllCallQueueLocked(&m.lowQueue, ErrRootUnavailable)
	m.dropAllCallQueueLocked(&m.idleQueue, ErrRootUnavailable)
	clear(m.prewarmRootPending)
	clear(m.prewarmManualRoots)
	clear(m.prewarmCursors)
	clear(m.backfillCursors)
	m.prewarmTotal = 0
	m.prewarmCompleted = 0
	m.pendingHashes = nil
	m.stopFlushTimerLocked()

	for _, rs := range m.roots {
		rs.generation++
		for _, slot := range rs.slots {
			for _, c := range slot.cancels {
				c()
			}
			if slot.inFlight > 0 {
				waitChs = append(waitChs, slot.drainedCh)
			}
		}
	}
	if m.capRunning && m.capCancel != nil {
		m.capCancel()
		if m.capDoneCh != nil {
			waitChs = append(waitChs, m.capDoneCh)
		}
	}
	m.mu.Unlock()

	m.emitPrewarmChanged(true)

	for _, ch := range waitChs {
		select {
		case <-ch:
		case <-ctx.Done():
			m.mu.Lock()
			m.purging = false
			m.mu.Unlock()
			return ctx.Err()
		}
	}

	err := m.cache.Purge()

	m.mu.Lock()
	m.purging = false
	if err == nil {
		m.cacheSizeKnown = true
		m.cachedBytesApprox = 0
		m.bytesWrittenSinceCap = 0
	} else {
		m.cacheSizeKnown = false
	}
	shouldRefreshThumbhash := !m.stopping && m.lastThumbhashActive
	m.mu.Unlock()

	if shouldRefreshThumbhash {
		m.refreshThumbhashProgress(true, true)
	}

	return err
}

func (m *mediaScheduler) dropAllUnstartedLocked(queue []*thumbCall, dropErr error) []*thumbCall {
	for _, call := range queue {
		call.inLowQueue = false
		if call.started || call.dropped {
			continue
		}
		call.dropped = true
		call.err = dropErr
		m.deleteCallLocked(call.key, call)
		closeDoneLocked(call)
	}
	clear(queue)
	return queue[:0]
}

func (m *mediaScheduler) dropAllCallQueueLocked(q *callQueue, dropErr error) {
	q.filterInPlace(func(call *thumbCall) bool {
		call.inLowQueue = false
		if call.started || call.dropped {
			return false
		}
		call.dropped = true
		call.err = dropErr
		m.deleteCallLocked(call.key, call)
		closeDoneLocked(call)
		return false
	})
	q.reset()
}

func (m *mediaScheduler) isValidQueuedCallLocked(call *thumbCall, wantPrio thumbPriority) bool {
	if call == nil || call.dropped || call.started || call.priority != wantPrio {
		return false
	}
	return m.isCurrentGenLocked(call.rootID(), call.gen)
}

func (m *mediaScheduler) popHighLocked() *thumbCall {
	newestIdx := -1
	for i := len(m.highQueue) - 1; i >= 0; i-- {
		if m.isValidQueuedCallLocked(m.highQueue[i], prioHigh) {
			newestIdx = i
			break
		}
	}
	if newestIdx < 0 {
		clear(m.highQueue)
		m.highQueue = nil
		return nil
	}

	// Trim any invalid suffix beyond newestIdx.
	for i := newestIdx + 1; i < len(m.highQueue); i++ {
		m.highQueue[i] = nil
	}
	m.highQueue = m.highQueue[:newestIdx+1]

	newestTime := m.highQueue[newestIdx].enqueuedAt
	pickIdx := newestIdx
	for i := newestIdx; i >= 0; i-- {
		c := m.highQueue[i]
		if !m.isValidQueuedCallLocked(c, prioHigh) {
			continue
		}
		if newestTime.Sub(c.enqueuedAt) > highBurstWindow {
			break
		}
		pickIdx = i
	}

	picked := m.highQueue[pickIdx]
	copy(m.highQueue[pickIdx:], m.highQueue[pickIdx+1:])
	m.highQueue[len(m.highQueue)-1] = nil
	m.highQueue = m.highQueue[:len(m.highQueue)-1]

	// Trim any leading invalid entries.
	trimStart := 0
	for trimStart < len(m.highQueue) && !m.isValidQueuedCallLocked(m.highQueue[trimStart], prioHigh) {
		m.highQueue[trimStart] = nil
		trimStart++
	}
	if trimStart > 0 {
		m.highQueue = m.highQueue[trimStart:]
	}
	if len(m.highQueue) == 0 {
		m.highQueue = nil
	}
	return picked
}

func (m *mediaScheduler) popNextLocked() (*thumbCall, bool) {
	if call := m.popHighLocked(); call != nil {
		return call, false
	}

	prewarmDropped := false
	if m.lowInFlight+m.idleInFlight < m.maxBgWorkers {
		for m.lowQueue.len() > 0 {
			call := m.lowQueue.popFront()
			call.inLowQueue = false
			if call.dropped || call.started || call.priority != prioLow || !m.isCurrentGenLocked(call.rootID(), call.gen) {
				continue
			}
			if call.fromPrewarm && (call.prewarmCountedOut || m.isOverPrewarmCapLocked()) {
				call.dropped = true
				m.deleteCallLocked(call.key, call)
				m.finishPrewarmCallLocked(call)
				closeDoneLocked(call)
				prewarmDropped = true
				continue
			}
			m.maybeSchedulePageRefillLocked()
			return call, prewarmDropped
		}
		m.maybeSchedulePageRefillLocked()
		if m.idleInFlight < m.maxIdleWorkers {
			for m.idleQueue.len() > 0 {
				call := m.idleQueue.popFront()
				if call.dropped || call.started || call.priority != prioIdle || !m.isCurrentGenLocked(call.rootID(), call.gen) {
					continue
				}
				m.maybeSchedulePageRefillLocked()
				return call, prewarmDropped
			}
			m.maybeSchedulePageRefillLocked()
		}
	}
	return nil, prewarmDropped
}

func (m *mediaScheduler) finishPrewarmCallLocked(call *thumbCall) {
	if !call.fromPrewarm || call.prewarmCountedOut {
		return
	}
	call.prewarmCountedOut = true
	m.prewarmCompleted++
	rootID := call.rootID()
	if rem := m.prewarmRootPending[rootID]; rem <= 1 {
		delete(m.prewarmRootPending, rootID)
		if m.prewarmCursors[rootID] == nil {
			delete(m.prewarmManualRoots, rootID)
		}
	} else {
		m.prewarmRootPending[rootID] = rem - 1
	}
	if len(m.prewarmRootPending) == 0 && len(m.prewarmCursors) == 0 {
		m.prewarmTotal = 0
		m.prewarmCompleted = 0
		clear(m.prewarmManualRoots)
	}
}

// Caller must hold m.mu; exitWorkerLocked releases m.mu before returning.
func (m *mediaScheduler) exitWorkerLocked(prewarmDropped, prewarmDone bool) {
	if m.workersRunning > 0 {
		m.workersRunning--
	}
	var flushBatch []pendingThumbhash
	if !m.stopping && !m.purging && len(m.pendingHashes) > 0 {
		flushBatch = m.takePendingHashesLocked()
	}
	shouldRelease := m.releaseActivityTokenIfIdleLocked()
	m.mu.Unlock()

	if prewarmDropped {
		m.emitPrewarmChanged(prewarmDone)
	}
	if len(flushBatch) > 0 {
		m.flushThumbhashBatch(flushBatch)
		return
	}
	if shouldRelease {
		m.sess.ReleaseJob()
	}
}

func (m *mediaScheduler) workerLoop() {
	for {
		m.mu.Lock()
		if m.stopping || m.purging {
			m.exitWorkerLocked(false, false)
			return
		}
		call, prewarmDropped := m.popNextLocked()
		if call == nil {
			prewarmDone := len(m.prewarmRootPending) == 0 && len(m.prewarmCursors) == 0
			m.exitWorkerLocked(prewarmDropped, prewarmDone)
			return
		}

		rootID := call.rootID()
		gen := call.gen
		rs := m.roots[rootID]
		if rs == nil || rs.generation != gen {
			if !call.dropped {
				call.dropped = true
				call.err = ErrRootUnavailable
				m.deleteCallLocked(call.key, call)
				m.finishPrewarmCallLocked(call)
				closeDoneLocked(call)
			}
			prewarmDone := len(m.prewarmRootPending) == 0 && len(m.prewarmCursors) == 0
			m.mu.Unlock()
			if prewarmDropped {
				m.emitPrewarmChanged(prewarmDone)
			}
			continue
		}

		slot := rs.slots[gen]
		if slot == nil {
			slot = &genSlot{
				cancels:   make(map[uint64]context.CancelFunc),
				drainedCh: make(chan struct{}),
			}
			rs.slots[gen] = slot
		}
		m.nextExecID++
		execID := m.nextExecID
		workCtx, workCancel := context.WithCancel(context.Background())

		execPrio := call.priority
		call.started = true
		call.execID = execID
		call.cancel = workCancel
		slot.inFlight++
		slot.cancels[execID] = workCancel
		switch execPrio {
		case prioHigh:
			m.highInFlight++
		case prioLow:
			m.lowInFlight++
		case prioIdle:
			m.idleInFlight++
		}
		m.mu.Unlock()

		res, err := m.executeCall(workCtx, call)

		workCancel()

		permanentFailure := call.req.Variant == variantThumbhash &&
			err != nil &&
			!errors.Is(err, context.Canceled) &&
			!errors.Is(err, context.DeadlineExceeded) &&
			!errors.Is(err, ErrRootUnavailable) &&
			sourceExists(call.req.SourcePath)

		var notifyPrewarm bool
		var prewarmDone bool
		var emitThumbhashInactive bool
		var flushBatch []pendingThumbhash

		m.mu.Lock()
		switch execPrio {
		case prioHigh:
			if m.highInFlight > 0 {
				m.highInFlight--
			}
		case prioLow:
			if m.lowInFlight > 0 {
				m.lowInFlight--
			}
		case prioIdle:
			if m.idleInFlight > 0 {
				m.idleInFlight--
			}
		}
		slot.inFlight--
		delete(slot.cancels, execID)
		if slot.inFlight == 0 {
			close(slot.drainedCh)
			if curRS := m.roots[rootID]; curRS != nil && curRS.slots[gen] == slot {
				delete(curRS.slots, gen)
			}
		}

		stale := m.stopping || m.purging || !m.isCurrentGenLocked(rootID, gen)
		if stale {
			res = media.ThumbResult{}
			err = ErrRootUnavailable
		} else if err == nil && res.SizeBytes > 0 {
			m.bytesWrittenSinceCap += res.SizeBytes
			m.cachedBytesApprox += res.SizeBytes
		}

		m.deleteCallLocked(call.key, call)

		if call.fromPrewarm && !call.prewarmCountedOut {
			m.finishPrewarmCallLocked(call)
			notifyPrewarm = true
		}
		prewarmDone = len(m.prewarmRootPending) == 0 && len(m.prewarmCursors) == 0

		call.res = res
		call.err = err
		closeDoneLocked(call)

		if !stale && err == nil && res.Thumbhash != "" {
			m.pendingHashes = append(m.pendingHashes, pendingThumbhash{
				assetID:     call.req.AssetID,
				rootID:      rootID,
				gen:         gen,
				thumbhash:   res.Thumbhash,
				onlyIfEmpty: call.req.Variant == variantThumbhash,
			})
			if len(m.pendingHashes) == 1 && !m.stopping && !m.purging {
				m.startHashFlushTimerLocked()
			}
		} else if !stale && permanentFailure {
			m.pendingHashes = append(m.pendingHashes, pendingThumbhash{
				assetID: call.req.AssetID,
				rootID:  rootID,
				gen:     gen,
				failed:  true,
				rev:     call.req.Rev,
			})
			if len(m.pendingHashes) == 1 && !m.stopping && !m.purging {
				m.startHashFlushTimerLocked()
			}
		}
		if len(m.pendingHashes) >= thumbhashFlushBatchSize ||
			(len(m.pendingHashes) > 0 && time.Since(m.lastHashFlush) >= thumbhashFlushMaxDelay) {
			flushBatch = m.takePendingHashesLocked()
		}

		if !stale {
			m.maybeEnforceCapLocked()
		}
		m.maybeSchedulePageRefillLocked()
		if !m.stopping && !m.purging && (len(m.highQueue) > 0 || m.lowQueue.len() > 0 || m.idleQueue.len() > 0) {
			m.ensureWorkersLocked()
		}
		emitThumbhashInactive = !m.stopping && !m.purging && execPrio == prioIdle && m.lastThumbhashActive && !m.thumbhashActiveLocked() && len(flushBatch) == 0 && len(m.pendingHashes) == 0 && m.flushInFlight == 0
		m.mu.Unlock()

		if len(flushBatch) > 0 {
			m.flushThumbhashBatch(flushBatch)
		}
		if emitThumbhashInactive {
			m.refreshThumbhashProgress(true, true)
		}
		if notifyPrewarm || prewarmDropped {
			m.emitPrewarmChanged(prewarmDone)
		}
	}
}

func (m *mediaScheduler) executeCall(workCtx context.Context, call *thumbCall) (media.ThumbResult, error) {
	if err := workCtx.Err(); err != nil {
		return media.ThumbResult{}, err
	}

	switch call.req.Variant {
	case variantThumbhash:
		hash, err := media.GenerateThumbHash(workCtx, m.backend, call.req.SourcePath)
		if workCtx.Err() != nil {
			return media.ThumbResult{}, workCtx.Err()
		}
		if err != nil {
			return media.ThumbResult{}, err
		}
		if !m.isCurrentGen(call.req.RootID, call.gen) {
			return media.ThumbResult{}, ErrRootUnavailable
		}
		return media.ThumbResult{Thumbhash: hash}, nil
	case variantPreview:
		res, err := m.cache.GenerateLightboxPreview(workCtx, m.backend, media.PreviewGenerateOptions{
			SourcePath:  call.req.SourcePath,
			UUID:        call.req.UUID,
			Rev:         call.req.Rev,
			Format:      call.req.Format,
			SizeBytes:   call.req.SizeBytes,
			Width:       call.req.Width,
			Height:      call.req.Height,
			Orientation: call.req.Orientation,
			ColorSpace:  call.req.ColorSpace,
		})
		if workCtx.Err() != nil {
			return media.ThumbResult{}, workCtx.Err()
		}
		if err != nil {
			return media.ThumbResult{}, err
		}
		if !m.isCurrentGen(call.req.RootID, call.gen) {
			return media.ThumbResult{}, ErrRootUnavailable
		}
		return res, nil
	default:
		res, err := m.cache.GenerateGridThumb(workCtx, m.backend, call.req.SourcePath, call.req.UUID, call.req.Rev)
		if workCtx.Err() != nil {
			return media.ThumbResult{}, workCtx.Err()
		}
		if err != nil {
			return media.ThumbResult{}, err
		}

		if !m.isCurrentGen(call.req.RootID, call.gen) {
			return media.ThumbResult{}, ErrRootUnavailable
		}

		return res, nil
	}
}

func (m *mediaScheduler) emitThumbhashesUpdated(updates []ThumbhashUpdate) {
	if len(updates) == 0 || m.getHooks == nil {
		return
	}
	fn := m.getHooks().OnThumbhashesUpdated
	if fn == nil {
		return
	}
	copied := make([]ThumbhashUpdate, len(updates))
	copy(copied, updates)
	fn(ThumbhashBatchEvent{
		LibraryUUID: m.sess.Meta.UUID,
		Updates:     copied,
	})
}

func dedupePendingThumbhashes(batch []pendingThumbhash) []pendingThumbhash {
	if len(batch) <= 1 {
		return batch
	}
	idxByAsset := make(map[int64]int, len(batch))
	out := make([]pendingThumbhash, 0, len(batch))
	for _, h := range batch {
		if idx, exists := idxByAsset[h.assetID]; exists {
			cur := out[idx]
			switch {
			case cur.failed && !h.failed:
				out[idx] = h
			case !cur.failed && h.failed:
				// Non-failed entry always wins over a failed entry.
			case cur.failed && h.failed:
				out[idx] = h
			case cur.onlyIfEmpty && !h.onlyIfEmpty, cur.onlyIfEmpty == h.onlyIfEmpty:
				out[idx] = h
			}
			continue
		}
		idxByAsset[h.assetID] = len(out)
		out = append(out, h)
	}
	return out
}

func sourceExists(path string) bool {
	if path == "" {
		return false
	}
	_, err := os.Stat(path)
	return err == nil
}

func (m *mediaScheduler) stopFlushTimerLocked() {
	if m.flushTimer != nil {
		m.flushTimer.Stop()
		m.flushTimer = nil
	}
}

func (m *mediaScheduler) startHashFlushTimerLocked() {
	if m.flushTimer != nil || m.stopping || m.purging {
		return
	}
	var timer *time.Timer
	timer = time.AfterFunc(thumbhashFlushMaxDelay, func() {
		m.onHashFlushTimer(timer)
	})
	m.flushTimer = timer
}

func (m *mediaScheduler) onHashFlushTimer(expected *time.Timer) {
	m.mu.Lock()
	if m.flushTimer != expected {
		m.mu.Unlock()
		return
	}
	m.flushTimer = nil
	if m.stopping || m.purging || len(m.pendingHashes) == 0 {
		m.mu.Unlock()
		return
	}
	batch := m.takePendingHashesLocked()
	m.mu.Unlock()

	if len(batch) > 0 {
		m.flushThumbhashBatch(batch)
	}
}

func (m *mediaScheduler) takePendingHashesLocked() []pendingThumbhash {
	m.stopFlushTimerLocked()
	if len(m.pendingHashes) == 0 {
		return nil
	}
	batch := make([]pendingThumbhash, 0, len(m.pendingHashes))
	for _, h := range m.pendingHashes {
		if m.isCurrentGenLocked(h.rootID, h.gen) {
			batch = append(batch, h)
		}
	}
	m.pendingHashes = nil
	m.lastHashFlush = time.Now()
	if len(batch) == 0 {
		return nil
	}
	m.flushInFlight++
	return batch
}

func (m *mediaScheduler) flushThumbhashBatch(batch []pendingThumbhash) {
	defer func() {
		m.mu.Lock()
		if m.flushInFlight > 0 {
			m.flushInFlight--
		}
		shouldRelease := m.releaseActivityTokenIfIdleLocked()
		m.mu.Unlock()
		if shouldRelease {
			m.sess.ReleaseJob()
		}
	}()

	batch = dedupePendingThumbhashes(batch)
	if len(batch) == 0 {
		return
	}

	now := time.Now().UnixNano()
	ctx, cancel := context.WithTimeout(context.Background(), thumbhashFlushTimeout)
	defer cancel()

	var written []ThumbhashUpdate
	var failedMarked int64
	err := m.sess.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		written = written[:0]
		failedMarked = 0
		for _, h := range batch {
			m.mu.Lock()
			valid := !m.purging && m.isCurrentGenLocked(h.rootID, h.gen)
			m.mu.Unlock()
			if !valid {
				continue
			}
			if h.failed {
				n, execErr := q.MarkAssetThumbhashFailed(txCtx, sqlcgen.MarkAssetThumbhashFailedParams{
					ThumbhashFailedRev: h.rev,
					UpdatedAt:          now,
					ID:                 h.assetID,
					Rev:                h.rev,
				})
				if execErr != nil {
					return execErr
				}
				failedMarked += n
				continue
			}
			if h.onlyIfEmpty {
				n, execErr := q.UpdateAssetThumbhashIfEmpty(txCtx, sqlcgen.UpdateAssetThumbhashIfEmptyParams{
					Thumbhash: h.thumbhash,
					UpdatedAt: now,
					ID:        h.assetID,
				})
				if execErr != nil {
					return execErr
				}
				if n > 0 {
					written = append(written, ThumbhashUpdate{
						AssetID:   h.assetID,
						Thumbhash: h.thumbhash,
					})
				}
				continue
			}
			if execErr := q.UpdateAssetThumbhash(txCtx, sqlcgen.UpdateAssetThumbhashParams{
				Thumbhash: h.thumbhash,
				UpdatedAt: now,
				ID:        h.assetID,
			}); execErr != nil {
				return execErr
			}
			written = append(written, ThumbhashUpdate{
				AssetID:   h.assetID,
				Thumbhash: h.thumbhash,
			})
		}
		return nil
	})
	if err == nil {
		m.mu.Lock()
		stopping := m.stopping
		becameInactive := m.lastThumbhashActive && !m.thumbhashActiveLocked()
		m.mu.Unlock()
		if !stopping && len(written) > 0 {
			m.emitThumbhashesUpdated(written)
		}
		if !stopping && (len(written) > 0 || failedMarked > 0 || becameInactive) {
			m.refreshThumbhashProgress(becameInactive, true)
		}
	}
}

func (m *mediaScheduler) maybeEnforceCapLocked() {
	if m.thumbCapBytes < 0 || m.capRunning || m.stopping || m.purging {
		return
	}
	threshold := defaultCapWriteThreshold
	if m.thumbCapBytes > 0 && m.thumbCapBytes/4 < threshold {
		threshold = max(1, m.thumbCapBytes/4)
	}
	if m.bytesWrittenSinceCap < threshold {
		return
	}
	if !m.acquireActivityTokenLocked() {
		return
	}

	m.capRunning = true
	m.bytesWrittenSinceCap = 0
	capCtx, capCancel := context.WithCancel(context.Background())
	capDone := make(chan struct{})
	m.capCancel = capCancel
	m.capDoneCh = capDone

	go func() {
		defer func() {
			capCancel()
			close(capDone)

			m.mu.Lock()
			m.capRunning = false
			m.capCancel = nil
			m.capDoneCh = nil
			shouldRelease := m.releaseActivityTokenIfIdleLocked()
			m.mu.Unlock()

			if shouldRelease {
				m.sess.ReleaseJob()
			}
		}()

		rep, err := m.cache.EnforceCap(capCtx, m.thumbCapBytes)
		if err != nil {
			return
		}
		m.mu.Lock()
		m.cachedBytesApprox = rep.TotalBytes
		m.cacheSizeKnown = true
		m.mu.Unlock()
	}()
}

func (m *mediaScheduler) shutdown() {
	m.mu.Lock()
	if m.stopping {
		m.mu.Unlock()
		return
	}
	m.stopping = true
	close(m.shutdownCh)

	m.highQueue = m.dropAllUnstartedLocked(m.highQueue, ErrRootUnavailable)
	m.dropAllCallQueueLocked(&m.lowQueue, ErrRootUnavailable)
	m.dropAllCallQueueLocked(&m.idleQueue, ErrRootUnavailable)
	clear(m.prewarmRootPending)
	clear(m.prewarmManualRoots)
	clear(m.prewarmCursors)
	clear(m.backfillCursors)
	m.prewarmTotal = 0
	m.prewarmCompleted = 0
	var flushBatch []pendingThumbhash
	if m.hasJobToken {
		flushBatch = m.takePendingHashesLocked()
	} else {
		m.pendingHashes = nil
		m.stopFlushTimerLocked()
	}

	for _, rs := range m.roots {
		for _, slot := range rs.slots {
			for _, c := range slot.cancels {
				c()
			}
		}
	}
	if m.capCancel != nil {
		m.capCancel()
	}
	m.mu.Unlock()

	if len(flushBatch) > 0 {
		go m.flushThumbhashBatch(flushBatch)
	}
}

func (m *mediaScheduler) waitIdle(ctx context.Context) error {
	m.mu.Lock()
	if !m.hasJobToken && m.workersRunning == 0 && m.cleanupInFlight == 0 && !m.capRunning && m.flushInFlight == 0 && m.refillInFlight == 0 {
		m.mu.Unlock()
		return nil
	}
	ch := m.idleCh
	m.mu.Unlock()

	select {
	case <-ch:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func hasCachedGridThumb(cache *media.ThumbCache, uuid string, rev int64) bool {
	for _, alpha := range []bool{false, true} {
		p, _, err := cache.GridPath(uuid, rev, alpha)
		if err != nil {
			continue
		}
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			return true
		}
	}
	return false
}
