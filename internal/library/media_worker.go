package library

import (
	"context"
	"errors"
	"time"

	"folio/internal/media"
)

func (m *mediaScheduler) ensureWorkersLocked() {
	if m.stopping || m.purging {
		return
	}
	highTarget := m.highInFlight + len(m.highQueue)
	bgWanted := m.exportInFlight + m.exportQueue.len() + m.lowInFlight + m.lowQueue.len() + min(m.maxIdleWorkers, m.idleInFlight+m.idleQueue.len())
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

func (m *mediaScheduler) dropAllExportQueueLocked() []*exportTask {
	var dropped []*exportTask
	m.exportQueue.filterInPlace(func(task *exportTask) bool {
		if !task.started && !task.dropped {
			task.dropped = true
			dropped = append(dropped, task)
		}
		return false
	})
	m.exportQueue.reset()
	return dropped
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

	// Trim any leading invalid entries and compact to keep slice head anchored at 0.
	trimStart := 0
	for trimStart < len(m.highQueue) && !m.isValidQueuedCallLocked(m.highQueue[trimStart], prioHigh) {
		m.highQueue[trimStart] = nil
		trimStart++
	}
	if trimStart > 0 {
		n := copy(m.highQueue, m.highQueue[trimStart:])
		clear(m.highQueue[n:])
		m.highQueue = m.highQueue[:n]
	}
	if len(m.highQueue) == 0 {
		m.highQueue = nil
	}
	return picked
}

func (m *mediaScheduler) popNextLocked() (call *thumbCall, expTask *exportTask, droppedExports []*exportTask, prewarmDropped bool) {
	if high := m.popHighLocked(); high != nil {
		return high, nil, nil, false
	}

	if m.exportInFlight+m.lowInFlight+m.idleInFlight < m.maxBgWorkers {
		for m.exportQueue.len() > 0 {
			task := m.exportQueue.popFront()
			if task == nil || task.dropped || task.started {
				continue
			}
			if task.ctx != nil && task.ctx.Err() != nil {
				task.dropped = true
				droppedExports = append(droppedExports, task)
				continue
			}
			return nil, task, droppedExports, false
		}
		for m.lowQueue.len() > 0 {
			c := m.lowQueue.popFront()
			c.inLowQueue = false
			if c.dropped || c.started || c.priority != prioLow || !m.isCurrentGenLocked(c.rootID(), c.gen) {
				continue
			}
			if c.fromPrewarm && (c.prewarmCountedOut || m.isOverPrewarmCapLocked()) {
				c.dropped = true
				m.deleteCallLocked(c.key, c)
				m.finishPrewarmCallLocked(c)
				closeDoneLocked(c)
				prewarmDropped = true
				continue
			}
			m.maybeSchedulePageRefillLocked()
			return c, nil, droppedExports, prewarmDropped
		}
		m.maybeSchedulePageRefillLocked()
		if m.idleInFlight < m.maxIdleWorkers {
			for m.idleQueue.len() > 0 {
				c := m.idleQueue.popFront()
				if c.dropped || c.started || c.priority != prioIdle || !m.isCurrentGenLocked(c.rootID(), c.gen) {
					continue
				}
				m.maybeSchedulePageRefillLocked()
				return c, nil, droppedExports, prewarmDropped
			}
			m.maybeSchedulePageRefillLocked()
		}
	}
	return nil, nil, droppedExports, prewarmDropped
}

// Caller must hold m.mu; exitWorkerLocked releases m.mu before returning.
func (m *mediaScheduler) exitWorkerLocked(prewarmDropped, prewarmDone bool, droppedExports []*exportTask) {
	if m.workersRunning > 0 {
		m.workersRunning--
	}
	var flushBatch []pendingThumbhash
	if !m.stopping && !m.purging && m.workersRunning == 0 && len(m.pendingHashes) > 0 {
		flushBatch = m.takePendingHashesLocked()
	}
	shouldRelease := m.releaseActivityTokenIfIdleLocked()
	m.mu.Unlock()

	for _, task := range droppedExports {
		if task.done != nil {
			task.done(task.ctx.Err())
		}
	}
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
			m.exitWorkerLocked(false, false, nil)
			return
		}
		call, expTask, droppedExports, prewarmDropped := m.popNextLocked()
		if call == nil && expTask == nil {
			prewarmDone := len(m.prewarmRootPending) == 0 && len(m.prewarmCursors) == 0
			m.exitWorkerLocked(prewarmDropped, prewarmDone, droppedExports)
			return
		}

		if expTask != nil {
			baseCtx := expTask.ctx
			if baseCtx == nil {
				baseCtx = context.Background()
			}
			workCtx, workCancel := context.WithCancel(baseCtx)
			expTask.started = true
			expTask.cancel = workCancel
			m.exportInFlight++
			m.activeExports[expTask] = struct{}{}
			m.mu.Unlock()

			for _, dt := range droppedExports {
				if dt.done != nil {
					dt.done(dt.ctx.Err())
				}
			}

			var expErr error
			if expTask.run != nil {
				expErr = expTask.run(workCtx)
			}
			workCancel()

			m.mu.Lock()
			if m.exportInFlight > 0 {
				m.exportInFlight--
			}
			delete(m.activeExports, expTask)
			expTask.cancel = nil
			if !m.stopping && !m.purging && (len(m.highQueue) > 0 || m.exportQueue.len() > 0 || m.lowQueue.len() > 0 || m.idleQueue.len() > 0) {
				m.ensureWorkersLocked()
			}
			m.mu.Unlock()

			if expTask.done != nil {
				expTask.done(expErr)
			}
			continue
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
			for _, dt := range droppedExports {
				if dt.done != nil {
					dt.done(dt.ctx.Err())
				}
			}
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

		for _, dt := range droppedExports {
			if dt.done != nil {
				dt.done(dt.ctx.Err())
			}
		}

		var res media.ThumbResult
		var err error
		withBackgroundQoS(execPrio, func() {
			res, err = m.executeCall(workCtx, call)
		})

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
		if !m.stopping && !m.purging && (len(m.highQueue) > 0 || m.exportQueue.len() > 0 || m.lowQueue.len() > 0 || m.idleQueue.len() > 0) {
			m.ensureWorkersLocked()
		}
		emitThumbhashInactive = !m.stopping && !m.purging && execPrio == prioIdle && m.lastThumbhashActive && !m.thumbhashActiveLocked() && len(flushBatch) == 0 && len(m.pendingHashes) == 0 && m.flushInFlight == 0
		m.mu.Unlock()

		if len(flushBatch) > 0 {
			if execPrio == prioHigh {
				go m.flushThumbhashBatch(flushBatch)
			} else {
				m.flushThumbhashBatch(flushBatch)
			}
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
