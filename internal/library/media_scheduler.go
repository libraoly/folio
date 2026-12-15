package library

import (
	"context"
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

	prewarmCapStopRatio                   = 0.90
	defaultCapWriteThreshold              = int64(32 << 20) // 32 MiB between background LRU passes
	prewarmEmitInterval                   = 120 * time.Millisecond
	highBurstWindow                       = 30 * time.Millisecond
	thumbhashFlushBatchSize               = 16
	thumbhashFlushMaxDelay                = 400 * time.Millisecond
	variantGrid              ThumbVariant = "grid"
	variantThumbhash         ThumbVariant = "thumbhash"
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
	Variant             ThumbVariant
	ExpectedMutationSeq uint64
}

// ThumbPrewarmState reports low-priority background thumbnail prewarming progress.
type ThumbPrewarmState struct {
	LibraryUUID string
	Active      bool
	Completed   int
	Total       int
	RootIDs     []int64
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

type pendingThumbhash struct {
	assetID     int64
	rootID      int64
	gen         uint64
	thumbhash   string
	onlyIfEmpty bool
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
	capRunning           bool
	capCancel            context.CancelFunc
	capDoneCh            chan struct{}
	idleCh               chan struct{}
	nextExecID           uint64
	rootMutationSeq      uint64
	purgeSeq             uint64
	rootInvalidatedAt    map[int64]uint64
	highQueue            []*thumbCall
	lowQueue             []*thumbCall
	idleQueue            []*thumbCall
	calls                map[thumbKey]*thumbCall
	roots                map[int64]*rootMediaState
	prewarmTotal         int
	prewarmCompleted     int
	prewarmRootPending   map[int64]int
	lastPrewarmEmit      time.Time
	cacheSizeKnown       bool
	cachedBytesApprox    int64
	bytesWrittenSinceCap int64
	pendingHashes        []pendingThumbhash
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

func (m *mediaScheduler) stateLocked() ThumbPrewarmState {
	if len(m.prewarmRootPending) == 0 {
		return ThumbPrewarmState{LibraryUUID: m.sess.Meta.UUID}
	}
	rootIDs := make([]int64, 0, len(m.prewarmRootPending))
	for id, pending := range m.prewarmRootPending {
		if pending > 0 {
			rootIDs = append(rootIDs, id)
		}
	}
	if len(rootIDs) == 0 {
		return ThumbPrewarmState{LibraryUUID: m.sess.Meta.UUID}
	}
	slices.Sort(rootIDs)
	return ThumbPrewarmState{
		LibraryUUID: m.sess.Meta.UUID,
		Active:      true,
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
	if m.workersRunning > 0 || m.cleanupInFlight > 0 || m.capRunning || m.flushInFlight > 0 {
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
	bgWanted := m.lowInFlight + len(m.lowQueue) + min(m.maxIdleWorkers, m.idleInFlight+len(m.idleQueue))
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
	if !m.stopping && !m.purging && (len(m.highQueue) > 0 || len(m.lowQueue) > 0 || len(m.idleQueue) > 0) {
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()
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
		delete(m.calls, idleKey)
		close(idleCall.done)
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
	m.supersedeIdleThumbhashLocked(req.UUID, req.Rev, req.RootID, gen)
	call, exists := m.calls[key]
	if exists && (call.dropped || call.rootID() != req.RootID || call.gen != gen) {
		exists = false
	}
	if exists {
		call.waiters++
		if !call.started {
			call.priority = prioHigh
			call.enqueuedAt = time.Now()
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
		call = &thumbCall{
			key:        key,
			req:        req,
			gen:        gen,
			priority:   prioHigh,
			enqueuedAt: time.Now(),
			waiters:    1,
			done:       make(chan struct{}),
		}
		m.calls[key] = call
		m.highQueue = append(m.highQueue, call)
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()

	select {
	case <-call.done:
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
						m.lowQueue = append(m.lowQueue, call)
					}
					m.ensureWorkersLocked()
				}
			} else {
				if !call.started && !call.dropped {
					call.dropped = true
					call.err = ctx.Err()
					if cur := m.calls[key]; cur == call {
						delete(m.calls, key)
					}
					m.highQueue = removeFromCallQueueLocked(m.highQueue, call)
					close(call.done)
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
	return m.enqueuePrewarmWithOptions(ctx, rootID, m.autoPrewarmBudget, false)
}

func (m *mediaScheduler) enqueueResumeAutoPrewarm(ctx context.Context, rootID int64) error {
	if m.autoPrewarmBudget == 0 {
		return nil
	}
	return m.enqueuePrewarmWithOptions(ctx, rootID, m.autoPrewarmBudget, true)
}

func (m *mediaScheduler) enqueuePrewarm(ctx context.Context, rootID int64, limit int) error {
	return m.enqueuePrewarmWithOptions(ctx, rootID, limit, false)
}

func (m *mediaScheduler) enqueuePrewarmWithOptions(ctx context.Context, rootID int64, limit int, onlyMissingThumbhash bool) error {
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

	type rawCandidate struct {
		id         int64
		uuid       string
		rev        int64
		rootID     int64
		relPath    string
		thumbhash  string
		rootAbsDir string
	}
	var candidates []rawCandidate

	if limit > 0 {
		rows, err := m.sess.Store.Queries().ListRecentOnlineAssetsWithRootPathByRoot(ctx, sqlcgen.ListRecentOnlineAssetsWithRootPathByRootParams{
			RootID: rootID,
			Limit:  int64(limit),
		})
		if err != nil {
			return err
		}
		candidates = make([]rawCandidate, 0, len(rows))
		for _, r := range rows {
			candidates = append(candidates, rawCandidate{
				id:         r.ID,
				uuid:       r.Uuid,
				rev:        r.Rev,
				rootID:     r.RootID,
				relPath:    r.RelPath,
				thumbhash:  r.Thumbhash,
				rootAbsDir: r.RootAbsPath,
			})
		}
	} else {
		rows, err := m.sess.Store.Queries().ListOnlineAssetsWithRootPathByRoot(ctx, rootID)
		if err != nil {
			return err
		}
		candidates = make([]rawCandidate, 0, len(rows))
		for _, r := range rows {
			candidates = append(candidates, rawCandidate{
				id:         r.ID,
				uuid:       r.Uuid,
				rev:        r.Rev,
				rootID:     r.RootID,
				relPath:    r.RelPath,
				thumbhash:  r.Thumbhash,
				rootAbsDir: r.RootAbsPath,
			})
		}
	}

	var requests []ThumbRequest
	for _, c := range candidates {
		if err := ctx.Err(); err != nil {
			return err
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
	if len(requests) == 0 {
		return nil
	}

	added := 0
	m.mu.Lock()
	if m.stopping || m.purging || !m.isCurrentGenLocked(rootID, startGen) || m.isOverPrewarmCapLocked() {
		m.mu.Unlock()
		return nil
	}
	for _, req := range requests {
		m.supersedeIdleThumbhashLocked(req.UUID, req.Rev, rootID, startGen)
		key := thumbKey{uuid: req.UUID, rev: req.Rev, variant: req.Variant}
		if existing, ok := m.calls[key]; ok && !existing.dropped && existing.gen == startGen && existing.rootID() == rootID {
			continue
		}
		if added == 0 && !m.acquireActivityTokenLocked() {
			break
		}
		call := &thumbCall{
			key:         key,
			req:         req,
			gen:         startGen,
			priority:    prioLow,
			fromPrewarm: true,
			inLowQueue:  true,
			done:        make(chan struct{}),
		}
		m.calls[key] = call
		m.lowQueue = append(m.lowQueue, call)
		m.prewarmTotal++
		m.prewarmRootPending[rootID]++
		added++
	}
	if added > 0 {
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()

	if added > 0 {
		m.emitPrewarmChanged(true)
	}
	return nil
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

	rows, err := m.sess.Store.Queries().ListOnlineAssetsMissingThumbhashByRoot(ctx, rootID)
	if err != nil {
		return err
	}

	var requests []ThumbRequest
	for _, r := range rows {
		if err := ctx.Err(); err != nil {
			return err
		}
		relNative := filepath.FromSlash(r.RelPath)
		if !filepath.IsLocal(relNative) || relNative == "." {
			continue
		}
		requests = append(requests, ThumbRequest{
			RootID:     r.RootID,
			AssetID:    r.ID,
			SourcePath: filepath.Join(r.RootAbsPath, relNative),
			UUID:       r.Uuid,
			Rev:        r.Rev,
			Variant:    variantThumbhash,
		})
	}
	if len(requests) == 0 {
		return nil
	}

	added := 0
	m.mu.Lock()
	if m.stopping || m.purging || !m.isCurrentGenLocked(rootID, startGen) {
		m.mu.Unlock()
		return nil
	}
	for _, req := range requests {
		gridKey := thumbKey{uuid: req.UUID, rev: req.Rev, variant: variantGrid}
		if existingGrid, ok := m.calls[gridKey]; ok && !existingGrid.dropped && existingGrid.gen == startGen && existingGrid.rootID() == rootID {
			continue
		}
		if m.hasPendingThumbhashLocked(req.AssetID, rootID, startGen) {
			continue
		}
		idleKey := thumbKey{uuid: req.UUID, rev: req.Rev, variant: variantThumbhash}
		if existingIdle, ok := m.calls[idleKey]; ok && !existingIdle.dropped && existingIdle.gen == startGen && existingIdle.rootID() == rootID {
			continue
		}
		if added == 0 && !m.acquireActivityTokenLocked() {
			break
		}
		call := &thumbCall{
			key:      idleKey,
			req:      req,
			gen:      startGen,
			priority: prioIdle,
			done:     make(chan struct{}),
		}
		m.calls[idleKey] = call
		m.idleQueue = append(m.idleQueue, call)
		added++
	}
	if added > 0 {
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()
	return nil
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
	if len(m.lowQueue) > 0 {
		kept := m.lowQueue[:0]
		for _, call := range m.lowQueue {
			if call.started || call.dropped {
				call.inLowQueue = false
				continue
			}
			if call.waiters > 0 {
				kept = append(kept, call)
				continue
			}
			call.inLowQueue = false
			call.dropped = true
			if cur := m.calls[call.key]; cur == call {
				delete(m.calls, call.key)
			}
			close(call.done)
			changed = true
		}
		clear(m.lowQueue[len(kept):])
		m.lowQueue = kept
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
	if len(m.prewarmRootPending) > 0 || m.prewarmTotal > 0 || m.prewarmCompleted > 0 {
		clear(m.prewarmRootPending)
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
	rs := m.roots[rootID]
	if rs == nil {
		m.roots[rootID] = &rootMediaState{
			generation: 2,
			slots:      make(map[uint64]*genSlot),
		}
		m.mu.Unlock()
		return nil
	}

	oldGen := rs.generation
	rs.generation++

	m.highQueue = m.filterDropQueueLocked(m.highQueue, rootID, oldGen)
	m.lowQueue = m.filterDropQueueLocked(m.lowQueue, rootID, oldGen)
	m.idleQueue = m.filterDropQueueLocked(m.idleQueue, rootID, oldGen)

	for _, call := range m.calls {
		if call.rootID() == rootID && call.gen <= oldGen && call.fromPrewarm && !call.prewarmCountedOut {
			call.prewarmCountedOut = true
		}
	}
	if _, had := m.prewarmRootPending[rootID]; had {
		delete(m.prewarmRootPending, rootID)
		changedPrewarm = true
		if len(m.prewarmRootPending) == 0 {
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
	m.mu.Unlock()

	if changedPrewarm {
		m.emitPrewarmChanged(true)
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
				if cur := m.calls[call.key]; cur == call {
					delete(m.calls, call.key)
				}
				close(call.done)
			}
			continue
		}
		kept = append(kept, call)
	}
	clear(queue[len(kept):])
	return kept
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

		for _, u := range uuids {
			select {
			case <-m.shutdownCh:
				return
			default:
			}
			if invErr := m.cache.InvalidateAsset(u); invErr != nil {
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
	m.lowQueue = m.dropAllUnstartedLocked(m.lowQueue, ErrRootUnavailable)
	m.idleQueue = m.dropAllUnstartedLocked(m.idleQueue, ErrRootUnavailable)
	clear(m.prewarmRootPending)
	m.prewarmTotal = 0
	m.prewarmCompleted = 0
	m.pendingHashes = nil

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
	m.mu.Unlock()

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
		if cur := m.calls[call.key]; cur == call {
			delete(m.calls, call.key)
		}
		close(call.done)
	}
	clear(queue)
	return queue[:0]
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
		for len(m.lowQueue) > 0 {
			call := m.lowQueue[0]
			m.lowQueue[0] = nil
			m.lowQueue = m.lowQueue[1:]
			call.inLowQueue = false
			if call.dropped || call.started || call.priority != prioLow || !m.isCurrentGenLocked(call.rootID(), call.gen) {
				continue
			}
			if call.fromPrewarm && (call.prewarmCountedOut || m.isOverPrewarmCapLocked()) {
				call.dropped = true
				if cur := m.calls[call.key]; cur == call {
					delete(m.calls, call.key)
				}
				m.finishPrewarmCallLocked(call)
				close(call.done)
				prewarmDropped = true
				continue
			}
			return call, prewarmDropped
		}
		m.lowQueue = nil
		if m.idleInFlight < m.maxIdleWorkers {
			for len(m.idleQueue) > 0 {
				call := m.idleQueue[0]
				m.idleQueue[0] = nil
				m.idleQueue = m.idleQueue[1:]
				if call.dropped || call.started || call.priority != prioIdle || !m.isCurrentGenLocked(call.rootID(), call.gen) {
					continue
				}
				return call, prewarmDropped
			}
			m.idleQueue = nil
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
	} else {
		m.prewarmRootPending[rootID] = rem - 1
	}
	if len(m.prewarmRootPending) == 0 {
		m.prewarmTotal = 0
		m.prewarmCompleted = 0
	}
}

// Caller must hold m.mu; exitWorkerLocked releases m.mu before returning.
func (m *mediaScheduler) exitWorkerLocked(prewarmDropped, prewarmDone bool) {
	if m.workersRunning > 0 {
		m.workersRunning--
	}
	needFlush := !m.stopping && !m.purging && len(m.pendingHashes) > 0
	if needFlush {
		m.flushInFlight++
	}
	shouldRelease := m.releaseActivityTokenIfIdleLocked()
	m.mu.Unlock()

	if prewarmDropped {
		m.emitPrewarmChanged(prewarmDone)
	}
	if needFlush {
		m.flushPendingThumbhashes()
		m.mu.Lock()
		if m.flushInFlight > 0 {
			m.flushInFlight--
		}
		shouldRelease = m.releaseActivityTokenIfIdleLocked()
		m.mu.Unlock()
	}
	if shouldRelease {
		m.sess.ReleaseJob()
	}
}

func (m *mediaScheduler) isCallHighPriority(call *thumbCall) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return call.priority == prioHigh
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
			prewarmDone := len(m.prewarmRootPending) == 0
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
				if cur := m.calls[call.key]; cur == call {
					delete(m.calls, call.key)
				}
				m.finishPrewarmCallLocked(call)
				close(call.done)
			}
			prewarmDone := len(m.prewarmRootPending) == 0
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

		res, persistedHash, err := m.executeCall(workCtx, call)

		workCancel()

		var notifyPrewarm bool
		var prewarmDone bool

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

		if cur := m.calls[call.key]; cur == call {
			delete(m.calls, call.key)
		}

		if call.fromPrewarm && !call.prewarmCountedOut {
			m.finishPrewarmCallLocked(call)
			notifyPrewarm = true
		}
		prewarmDone = len(m.prewarmRootPending) == 0

		if !stale && err == nil && res.Thumbhash != "" && !persistedHash {
			m.pendingHashes = append(m.pendingHashes, pendingThumbhash{
				assetID:     call.req.AssetID,
				rootID:      rootID,
				gen:         gen,
				thumbhash:   res.Thumbhash,
				onlyIfEmpty: call.req.Variant == variantThumbhash,
			})
		}
		shouldFlushHashes := len(m.pendingHashes) >= thumbhashFlushBatchSize ||
			(len(m.pendingHashes) > 0 && time.Since(m.lastHashFlush) >= thumbhashFlushMaxDelay)

		call.res = res
		call.err = err
		close(call.done)

		if !stale {
			m.maybeEnforceCapLocked()
		}
		if !m.stopping && !m.purging && (len(m.highQueue) > 0 || len(m.lowQueue) > 0 || len(m.idleQueue) > 0) {
			m.ensureWorkersLocked()
		}
		m.mu.Unlock()

		if shouldFlushHashes {
			m.flushPendingThumbhashes()
		}
		if notifyPrewarm || prewarmDropped {
			m.emitPrewarmChanged(prewarmDone)
		}
	}
}

func (m *mediaScheduler) executeCall(workCtx context.Context, call *thumbCall) (media.ThumbResult, bool, error) {
	if err := workCtx.Err(); err != nil {
		return media.ThumbResult{}, false, err
	}

	if call.req.Variant == variantThumbhash {
		hash, err := media.GenerateThumbHash(workCtx, m.backend, call.req.SourcePath)
		if workCtx.Err() != nil {
			return media.ThumbResult{}, false, workCtx.Err()
		}
		if err != nil {
			return media.ThumbResult{}, false, err
		}
		if !m.isCurrentGen(call.req.RootID, call.gen) {
			return media.ThumbResult{}, false, ErrRootUnavailable
		}
		return media.ThumbResult{Thumbhash: hash}, false, nil
	}

	res, err := m.cache.GenerateGridThumb(workCtx, m.backend, call.req.SourcePath, call.req.UUID, call.req.Rev)
	if workCtx.Err() != nil {
		return media.ThumbResult{}, false, workCtx.Err()
	}
	if err != nil {
		return media.ThumbResult{}, false, err
	}

	if !m.isCurrentGen(call.req.RootID, call.gen) {
		return media.ThumbResult{}, false, ErrRootUnavailable
	}

	persistedHash := false
	if m.isCallHighPriority(call) && res.Thumbhash != "" {
		if err := m.persistThumbhashIfCurrent(workCtx, call.req.AssetID, call.req.RootID, call.gen, res.Thumbhash); err == nil {
			persistedHash = true
			m.emitThumbhashesUpdated([]ThumbhashUpdate{{
				AssetID:   call.req.AssetID,
				Thumbhash: res.Thumbhash,
			}})
		}
	}
	return res, persistedHash, nil
}

func (m *mediaScheduler) persistThumbhashIfCurrent(ctx context.Context, assetID, rootID int64, gen uint64, hash string) error {
	m.mu.Lock()
	valid := !m.stopping && !m.purging && m.isCurrentGenLocked(rootID, gen)
	m.mu.Unlock()
	if !valid {
		return ErrRootUnavailable
	}

	now := time.Now().UnixNano()
	return m.sess.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		m.mu.Lock()
		stillValid := !m.stopping && !m.purging && m.isCurrentGenLocked(rootID, gen)
		m.mu.Unlock()
		if !stillValid {
			return ErrRootUnavailable
		}
		return q.UpdateAssetThumbhash(txCtx, sqlcgen.UpdateAssetThumbhashParams{
			Thumbhash: hash,
			UpdatedAt: now,
			ID:        assetID,
		})
	})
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

func dedupeThumbhashUpdates(updates []ThumbhashUpdate) []ThumbhashUpdate {
	if len(updates) <= 1 {
		return updates
	}
	latestIdx := make(map[int64]int, len(updates))
	out := make([]ThumbhashUpdate, 0, len(updates))
	for _, u := range updates {
		if idx, exists := latestIdx[u.AssetID]; exists {
			out[idx].Thumbhash = u.Thumbhash
			continue
		}
		latestIdx[u.AssetID] = len(out)
		out = append(out, u)
	}
	return out
}

func (m *mediaScheduler) flushPendingThumbhashes() {
	m.mu.Lock()
	if len(m.pendingHashes) == 0 || m.stopping || m.purging {
		m.pendingHashes = nil
		m.mu.Unlock()
		return
	}
	batch := make([]pendingThumbhash, 0, len(m.pendingHashes))
	for _, h := range m.pendingHashes {
		if m.isCurrentGenLocked(h.rootID, h.gen) {
			batch = append(batch, h)
		}
	}
	m.pendingHashes = nil
	m.lastHashFlush = time.Now()
	m.mu.Unlock()

	if len(batch) == 0 {
		return
	}

	now := time.Now().UnixNano()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	go func() {
		select {
		case <-m.shutdownCh:
			cancel()
		case <-ctx.Done():
		}
	}()

	var written []ThumbhashUpdate
	err := m.sess.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		written = written[:0]
		for _, h := range batch {
			m.mu.Lock()
			valid := !m.stopping && !m.purging && m.isCurrentGenLocked(h.rootID, h.gen)
			m.mu.Unlock()
			if !valid {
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
	if err == nil && len(written) > 0 {
		m.emitThumbhashesUpdated(dedupeThumbhashUpdates(written))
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
	m.lowQueue = m.dropAllUnstartedLocked(m.lowQueue, ErrRootUnavailable)
	m.idleQueue = m.dropAllUnstartedLocked(m.idleQueue, ErrRootUnavailable)
	clear(m.prewarmRootPending)
	m.prewarmTotal = 0
	m.prewarmCompleted = 0
	m.pendingHashes = nil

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
}

func (m *mediaScheduler) waitIdle(ctx context.Context) error {
	m.mu.Lock()
	if !m.hasJobToken && m.workersRunning == 0 && m.cleanupInFlight == 0 && !m.capRunning && m.flushInFlight == 0 {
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
