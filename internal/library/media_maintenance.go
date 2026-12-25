package library

import (
	"context"
	"errors"
	"sync"
)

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

func newShutdownContext(shutdownCh <-chan struct{}) (context.Context, func()) {
	ctx, cancel := context.WithCancel(context.Background())
	if shutdownCh == nil {
		return ctx, cancel
	}
	stopCh := make(chan struct{})
	go func() {
		select {
		case <-shutdownCh:
			cancel()
		case <-stopCh:
		}
	}()
	stop := sync.OnceFunc(func() {
		close(stopCh)
		cancel()
	})
	return ctx, stop
}

func fetchNextKeysetRequests[C any](
	ctx context.Context,
	cur *rootPageCursor,
	fetchCaptured func(ctx context.Context, started bool, lastCaptured, lastID int64) ([]C, int64, int64, int, error),
	fetchNull func(ctx context.Context, started bool, lastID int64) ([]C, int64, int, error),
	toRequests func(ctx context.Context, candidates []C) ([]ThumbRequest, error),
) ([]ThumbRequest, error) {
	for cur.hasMore {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		var candidates []C
		if !cur.phaseNull {
			fetched, nextCaptured, nextID, rowCount, err := fetchCaptured(ctx, cur.started, cur.lastCaptured, cur.lastID)
			if err != nil {
				return nil, err
			}
			candidates = fetched
			if rowCount > 0 {
				cur.lastCaptured = nextCaptured
				cur.lastID = nextID
				cur.started = true
			}
			if rowCount < schedulerPageSize {
				cur.phaseNull = true
				cur.started = false
			}
		}
		if cur.phaseNull && len(candidates) == 0 {
			fetched, nextID, rowCount, err := fetchNull(ctx, cur.started, cur.lastID)
			if err != nil {
				return nil, err
			}
			candidates = fetched
			if rowCount > 0 {
				cur.lastID = nextID
				cur.started = true
			}
			if rowCount < schedulerPageSize {
				cur.hasMore = false
			}
		}
		if len(candidates) == 0 {
			continue
		}
		reqs, err := toRequests(ctx, candidates)
		if err != nil {
			return nil, err
		}
		if len(reqs) > 0 {
			return reqs, nil
		}
	}
	return nil, nil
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
			snapshot := *cur
			go m.refillPrewarmPage(rootID, cur, snapshot)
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
			snapshot := *cur
			go m.refillBackfillPage(rootID, cur, snapshot)
			break
		}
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
	if !m.stopping && (len(m.highQueue) > 0 || m.exportQueue.len() > 0 || m.lowQueue.len() > 0 || m.idleQueue.len() > 0) {
		m.ensureWorkersLocked()
	}
	m.mu.Unlock()

	if shouldRefreshThumbhash {
		m.refreshThumbhashProgress(true, true)
	}

	return err
}

func (m *mediaScheduler) setThumbCapBytes(capBytes int64) {
	if capBytes < ThumbCapUnlimited {
		capBytes = ThumbCapUnlimited
	}
	m.mu.Lock()
	m.thumbCapBytes = capBytes
	if capBytes >= 0 && !m.stopping && !m.purging && !m.capRunning && (!m.cacheSizeKnown || m.cachedBytesApprox > capBytes) {
		m.startCapEnforceLocked()
	}
	m.mu.Unlock()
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
	m.startCapEnforceLocked()
}

func (m *mediaScheduler) startCapEnforceLocked() {
	if m.thumbCapBytes < 0 || m.capRunning || m.stopping || m.purging {
		return
	}
	if !m.acquireActivityTokenLocked() {
		return
	}

	capLimit := m.thumbCapBytes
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

		rep, err := m.cache.EnforceCap(capCtx, capLimit)
		if err != nil {
			return
		}
		m.mu.Lock()
		m.cachedBytesApprox = rep.TotalBytes
		m.cacheSizeKnown = true
		m.mu.Unlock()
	}()
}
