package library

import (
	"context"
	"errors"
	"runtime"
	"sync"
	"time"

	"folio/internal/media"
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
	thumbhashFlushBatchSize                    = 64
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
	prioExport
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

func (c *thumbCall) rootID() int64 {
	return c.req.RootID
}

type genSlot struct {
	inFlight  int
	cancels   map[uint64]context.CancelFunc
	drainedCh chan struct{}
}

type exportTask struct {
	jobID   string
	ctx     context.Context
	run     func(context.Context) error
	done    func(error)
	started bool
	dropped bool
	cancel  context.CancelFunc
}

type exportTaskQueue struct {
	items []*exportTask
	head  int
}

func (q *exportTaskQueue) len() int {
	return len(q.items) - q.head
}

func (q *exportTaskQueue) push(t *exportTask) {
	q.items = append(q.items, t)
}

func (q *exportTaskQueue) popFront() *exportTask {
	if q.head >= len(q.items) {
		return nil
	}
	t := q.items[q.head]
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
	return t
}

func (q *exportTaskQueue) filterInPlace(keep func(*exportTask) bool) {
	if q.len() == 0 {
		q.items = nil
		q.head = 0
		return
	}
	kept := q.items[:0]
	for i := q.head; i < len(q.items); i++ {
		t := q.items[i]
		if keep(t) {
			kept = append(kept, t)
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

func (q *exportTaskQueue) reset() {
	if q.head < len(q.items) {
		clear(q.items[q.head:])
	}
	q.items = nil
	q.head = 0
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
	shutdownCtx       context.Context
	shutdownCancel    context.CancelFunc

	mu sync.Mutex

	// Lifecycle and activity accounting
	stopping        bool
	purging         bool
	hasJobToken     bool
	workersRunning  int
	highInFlight    int
	exportInFlight  int
	lowInFlight     int
	idleInFlight    int
	cleanupInFlight int
	flushInFlight   int
	refillInFlight  int
	capRunning      bool
	capCancel       context.CancelFunc
	capDoneCh       chan struct{}
	idleCh          chan struct{}

	// Generation and queue state
	nextExecID        uint64
	rootMutationSeq   uint64
	purgeSeq          uint64
	rootInvalidatedAt map[int64]uint64
	highQueue         []*thumbCall
	exportQueue       exportTaskQueue
	activeExports     map[*exportTask]struct{}
	lowQueue          callQueue
	idleQueue         callQueue
	calls             map[thumbKey]*thumbCall
	callsPeak         int
	roots             map[int64]*rootMediaState

	// Prewarm state
	prewarmTotal       int
	prewarmCompleted   int
	prewarmRootPending map[int64]int
	prewarmManualRoots map[int64]struct{}
	prewarmCursors     map[int64]*rootPageCursor
	lastPrewarmEmit    time.Time

	// ThumbHash backfill and batch persistence state
	backfillCursors      map[int64]*rootPageCursor
	thumbhashCompleted   int
	thumbhashTotal       int
	thumbhashCountsKnown bool
	thumbhashRefreshSeq  uint64
	lastThumbhashEmit    time.Time
	lastThumbhashActive  bool
	pendingHashes        []pendingThumbhash
	flushTimer           *time.Timer
	flushTimerSeq        uint64
	lastHashFlush        time.Time

	// Cache cap approximation
	cacheSizeKnown       bool
	cachedBytesApprox    int64
	bytesWrittenSinceCap int64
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
	if thumbCapBytes < ThumbCapUnlimited {
		thumbCapBytes = ThumbCapUnlimited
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
	shutdownCtx, shutdownCancel := context.WithCancel(context.Background())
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
		shutdownCtx:        shutdownCtx,
		shutdownCancel:     shutdownCancel,
		idleCh:             idleCh,
		rootMutationSeq:    1,
		rootInvalidatedAt:  make(map[int64]uint64),
		calls:              make(map[thumbKey]*thumbCall),
		activeExports:      make(map[*exportTask]struct{}),
		roots:              make(map[int64]*rootMediaState),
		prewarmRootPending: make(map[int64]int),
		prewarmManualRoots: make(map[int64]struct{}),
		prewarmCursors:     make(map[int64]*rootPageCursor),
		backfillCursors:    make(map[int64]*rootPageCursor),
		lastHashFlush:      time.Now(),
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

func (m *mediaScheduler) resumeWorkers() {
	m.mu.Lock()
	if !m.stopping && !m.purging && (len(m.highQueue) > 0 || m.exportQueue.len() > 0 || m.lowQueue.len() > 0 || m.idleQueue.len() > 0) {
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()
}

func (m *mediaScheduler) enqueueExportTask(task *exportTask) bool {
	if task == nil {
		return false
	}
	m.mu.Lock()
	if m.stopping {
		m.mu.Unlock()
		return false
	}
	if !m.acquireActivityTokenLocked() {
		m.mu.Unlock()
		return false
	}
	m.exportQueue.push(task)
	m.ensureWorkersLocked()
	m.mu.Unlock()
	return true
}

func (m *mediaScheduler) dropExportTasks(jobID string, dropErr error) {
	var dropped []*exportTask
	m.mu.Lock()
	m.exportQueue.filterInPlace(func(task *exportTask) bool {
		if task.jobID != jobID {
			return true
		}
		if !task.started && !task.dropped {
			task.dropped = true
			dropped = append(dropped, task)
		}
		return false
	})
	for task := range m.activeExports {
		if task.jobID == jobID && task.cancel != nil {
			task.cancel()
		}
	}
	m.mu.Unlock()

	for _, task := range dropped {
		if task.done != nil {
			task.done(dropErr)
		}
	}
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
			// Leave call inside lowQueue if already queued; popNextLocked skips non-prioLow entries lazily.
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
				if call.priority == prioHigh {
					call.priority = prioLow
					if !call.started {
						m.highQueue = removeFromCallQueueLocked(m.highQueue, call)
						if !call.inLowQueue {
							call.inLowQueue = true
							m.lowQueue.push(call)
						}
						m.ensureWorkersLocked()
					}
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

func (m *mediaScheduler) shutdown() {
	m.mu.Lock()
	if m.stopping {
		m.mu.Unlock()
		return
	}
	m.stopping = true
	close(m.shutdownCh)
	if m.shutdownCancel != nil {
		m.shutdownCancel()
	}

	m.highQueue = m.dropAllUnstartedLocked(m.highQueue, ErrRootUnavailable)
	droppedExports := m.dropAllExportQueueLocked()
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
	for task := range m.activeExports {
		if task.cancel != nil {
			task.cancel()
		}
	}
	if m.capCancel != nil {
		m.capCancel()
	}
	m.mu.Unlock()

	for _, task := range droppedExports {
		if task.done != nil {
			task.done(context.Canceled)
		}
	}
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
