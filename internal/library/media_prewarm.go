package library

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"time"

	"folio/internal/media"
	"folio/internal/store/sqlcgen"
)

type prewarmCandidate struct {
	id         int64
	uuid       string
	rev        int64
	rootID     int64
	relPath    string
	thumbhash  string
	rootAbsDir string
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
	return fetchNextKeysetRequests(
		ctx,
		cur,
		func(ctx context.Context, started bool, lastCaptured, lastID int64) ([]prewarmCandidate, int64, int64, int, error) {
			var rows []sqlcgen.ListOnlineAssetsWithRootPathByRootPageCapturedFirstRow
			if !started {
				var err error
				rows, err = q.ListOnlineAssetsWithRootPathByRootPageCapturedFirst(ctx, sqlcgen.ListOnlineAssetsWithRootPathByRootPageCapturedFirstParams{
					RootID: rootID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, 0, 0, 0, err
				}
			} else {
				afterRows, err := q.ListOnlineAssetsWithRootPathByRootPageAfterCaptured(ctx, sqlcgen.ListOnlineAssetsWithRootPathByRootPageAfterCapturedParams{
					RootID:       rootID,
					CapturedAt:   sql.NullInt64{Int64: lastCaptured, Valid: true},
					CapturedAt_2: sql.NullInt64{Int64: lastCaptured, Valid: true},
					ID:           lastID,
					Limit:        schedulerPageSize,
				})
				if err != nil {
					return nil, 0, 0, 0, err
				}
				rows = make([]sqlcgen.ListOnlineAssetsWithRootPathByRootPageCapturedFirstRow, len(afterRows))
				for i, r := range afterRows {
					rows[i] = sqlcgen.ListOnlineAssetsWithRootPathByRootPageCapturedFirstRow(r)
				}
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
			var nextCaptured, nextID int64
			if len(rows) > 0 {
				last := rows[len(rows)-1]
				nextCaptured = last.CapturedAt.Int64
				nextID = last.ID
			}
			return candidates, nextCaptured, nextID, len(rows), nil
		},
		func(ctx context.Context, started bool, lastID int64) ([]prewarmCandidate, int64, int, error) {
			var nullRows []sqlcgen.ListOnlineAssetsWithRootPathByRootPageNullFirstRow
			if !started {
				var err error
				nullRows, err = q.ListOnlineAssetsWithRootPathByRootPageNullFirst(ctx, sqlcgen.ListOnlineAssetsWithRootPathByRootPageNullFirstParams{
					RootID: rootID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, 0, 0, err
				}
			} else {
				afterRows, err := q.ListOnlineAssetsWithRootPathByRootPageAfterNull(ctx, sqlcgen.ListOnlineAssetsWithRootPathByRootPageAfterNullParams{
					RootID: rootID,
					ID:     lastID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, 0, 0, err
				}
				nullRows = make([]sqlcgen.ListOnlineAssetsWithRootPathByRootPageNullFirstRow, len(afterRows))
				for i, r := range afterRows {
					nullRows[i] = sqlcgen.ListOnlineAssetsWithRootPathByRootPageNullFirstRow(r)
				}
			}
			candidates := make([]prewarmCandidate, 0, len(nullRows))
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
			var nextID int64
			if len(nullRows) > 0 {
				nextID = nullRows[len(nullRows)-1].ID
			}
			return candidates, nextID, len(nullRows), nil
		},
		func(ctx context.Context, candidates []prewarmCandidate) ([]ThumbRequest, error) {
			return m.filterPrewarmCandidates(ctx, candidates, cur.onlyMissing)
		},
	)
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

func (m *mediaScheduler) refillPrewarmPage(rootID int64, cur *rootPageCursor, local rootPageCursor) {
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

	ctx, stop := newShutdownContext(m.shutdownCh)
	defer stop()

	reqs, err := m.fetchNextPrewarmRequests(ctx, rootID, &local)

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
	cur.phaseNull = local.phaseNull
	cur.started = local.started
	cur.lastCaptured = local.lastCaptured
	cur.lastID = local.lastID
	cur.hasMore = local.hasMore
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
