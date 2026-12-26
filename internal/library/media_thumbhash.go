package library

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"time"

	"folio/internal/store/sqlcgen"
)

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

func (m *mediaScheduler) thumbhashActiveLocked() bool {
	return len(m.backfillCursors) > 0 || m.idleQueue.len() > 0 || m.idleInFlight > 0
}

func (m *mediaScheduler) thumbhashStateLocked() ThumbhashState {
	return ThumbhashState{
		LibraryUUID: m.sess.UUID,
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

func (m *mediaScheduler) thumbhashStateCached() ThumbhashState {
	m.mu.Lock()
	known := m.thumbhashCountsKnown
	stopping := m.stopping
	purging := m.purging
	st := m.thumbhashStateLocked()
	var refreshStarted bool
	if !known && !stopping && !purging && !m.sess.IsClosed() && m.acquireActivityTokenLocked() {
		m.cleanupInFlight++
		refreshStarted = true
	}
	m.mu.Unlock()
	if refreshStarted {
		go m.runAsyncThumbhashRefresh()
	}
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
	return fetchNextKeysetRequests(
		ctx,
		cur,
		func(ctx context.Context, started bool, lastCaptured, lastID int64) ([]backfillCandidate, int64, int64, int, error) {
			var rows []sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstRow
			if !started {
				var err error
				rows, err = q.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirst(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstParams{
					RootID: rootID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, 0, 0, 0, err
				}
			} else {
				afterRows, err := q.ListOnlineAssetsMissingThumbhashByRootPageAfterCaptured(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageAfterCapturedParams{
					RootID:       rootID,
					CapturedAt:   sql.NullInt64{Int64: lastCaptured, Valid: true},
					CapturedAt_2: sql.NullInt64{Int64: lastID, Valid: true},
					Limit:        schedulerPageSize,
				})
				if err != nil {
					return nil, 0, 0, 0, err
				}
				rows = make([]sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstRow, len(afterRows))
				for i, r := range afterRows {
					rows[i] = sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstRow(r)
				}
			}
			candidates := make([]backfillCandidate, 0, len(rows))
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
			var nextCaptured, nextID int64
			if len(rows) > 0 {
				last := rows[len(rows)-1]
				nextCaptured = last.CapturedAt.Int64
				nextID = last.ID
			}
			return candidates, nextCaptured, nextID, len(rows), nil
		},
		func(ctx context.Context, started bool, lastID int64) ([]backfillCandidate, int64, int, error) {
			var nullRows []sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageNullFirstRow
			if !started {
				var err error
				nullRows, err = q.ListOnlineAssetsMissingThumbhashByRootPageNullFirst(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageNullFirstParams{
					RootID: rootID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, 0, 0, err
				}
			} else {
				afterRows, err := q.ListOnlineAssetsMissingThumbhashByRootPageAfterNull(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageAfterNullParams{
					RootID: rootID,
					ID:     lastID,
					Limit:  schedulerPageSize,
				})
				if err != nil {
					return nil, 0, 0, err
				}
				nullRows = make([]sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageNullFirstRow, len(afterRows))
				for i, r := range afterRows {
					nullRows[i] = sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageNullFirstRow(r)
				}
			}
			candidates := make([]backfillCandidate, 0, len(nullRows))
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
			var nextID int64
			if len(nullRows) > 0 {
				nextID = nullRows[len(nullRows)-1].ID
			}
			return candidates, nextID, len(nullRows), nil
		},
		func(ctx context.Context, candidates []backfillCandidate) ([]ThumbRequest, error) {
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
			return requests, nil
		},
	)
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

func (m *mediaScheduler) refillBackfillPage(rootID int64, cur *rootPageCursor, local rootPageCursor) {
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

	reqs, err := m.fetchNextBackfillRequests(m.shutdownCtx, rootID, &local)

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.backfillCursors[rootID] != cur || m.stopping || m.purging || !m.isCurrentGenLocked(rootID, cur.gen) {
		if m.backfillCursors[rootID] == cur {
			delete(m.backfillCursors, rootID)
		}
		emitThumbhashInactive = !m.stopping && !m.purging && m.lastThumbhashActive && !m.thumbhashActiveLocked() && len(m.pendingHashes) == 0 && m.flushInFlight == 0
		return
	}
	cur.phaseNull = local.phaseNull
	cur.started = local.started
	cur.lastCaptured = local.lastCaptured
	cur.lastID = local.lastID
	cur.hasMore = local.hasMore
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
		LibraryUUID: m.sess.UUID,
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
	m.flushTimerSeq++
}

func (m *mediaScheduler) startHashFlushTimerLocked() {
	if m.flushTimer != nil || m.stopping || m.purging {
		return
	}
	m.flushTimerSeq++
	seq := m.flushTimerSeq
	m.flushTimer = time.AfterFunc(thumbhashFlushMaxDelay, func() {
		m.onHashFlushTimer(seq)
	})
}

func (m *mediaScheduler) onHashFlushTimer(expectedSeq uint64) {
	m.mu.Lock()
	if m.flushTimer == nil || m.flushTimerSeq != expectedSeq {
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

	m.mu.Lock()
	if m.purging {
		m.mu.Unlock()
		return
	}
	validGenByRoot := make(map[int64]uint64, len(m.roots))
	for rootID, rs := range m.roots {
		validGenByRoot[rootID] = rs.generation
	}
	m.mu.Unlock()

	var written []ThumbhashUpdate
	var failedMarked int64
	err := m.sess.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, _ *sqlcgen.Queries) error {
		written = make([]ThumbhashUpdate, 0, len(batch))
		failedMarked = 0

		var stmtFailed *sql.Stmt
		var stmtIfEmpty *sql.Stmt
		var stmtUpdate *sql.Stmt
		defer func() {
			if stmtFailed != nil {
				_ = stmtFailed.Close()
			}
			if stmtIfEmpty != nil {
				_ = stmtIfEmpty.Close()
			}
			if stmtUpdate != nil {
				_ = stmtUpdate.Close()
			}
		}()

		for _, h := range batch {
			if validGenByRoot[h.rootID] != h.gen {
				continue
			}
			if h.failed {
				if stmtFailed == nil {
					var prepErr error
					stmtFailed, prepErr = conn.PrepareContext(txCtx, `UPDATE assets SET thumbhash_failed_rev = ?, updated_at = ? WHERE id = ? AND rev = ? AND thumbhash = ''`)
					if prepErr != nil {
						return prepErr
					}
				}
				res, execErr := stmtFailed.ExecContext(txCtx, h.rev, now, h.assetID, h.rev)
				if execErr != nil {
					return execErr
				}
				if n, _ := res.RowsAffected(); n > 0 {
					failedMarked += n
				}
				continue
			}
			if h.onlyIfEmpty {
				if stmtIfEmpty == nil {
					var prepErr error
					stmtIfEmpty, prepErr = conn.PrepareContext(txCtx, `UPDATE assets SET thumbhash = ?, updated_at = ? WHERE id = ? AND thumbhash = ''`)
					if prepErr != nil {
						return prepErr
					}
				}
				res, execErr := stmtIfEmpty.ExecContext(txCtx, h.thumbhash, now, h.assetID)
				if execErr != nil {
					return execErr
				}
				if n, _ := res.RowsAffected(); n > 0 {
					written = append(written, ThumbhashUpdate{
						AssetID:   h.assetID,
						Thumbhash: h.thumbhash,
					})
				}
				continue
			}
			if stmtUpdate == nil {
				var prepErr error
				stmtUpdate, prepErr = conn.PrepareContext(txCtx, `UPDATE assets SET thumbhash = ?, updated_at = ? WHERE id = ?`)
				if prepErr != nil {
					return prepErr
				}
			}
			if _, execErr := stmtUpdate.ExecContext(txCtx, h.thumbhash, now, h.assetID); execErr != nil {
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
		var emitState *ThumbhashState
		needRefresh := false

		m.mu.Lock()
		stopping := m.stopping
		becameInactive := m.lastThumbhashActive && !m.thumbhashActiveLocked()
		delta := len(written) + int(failedMarked)
		if !stopping {
			if m.thumbhashCountsKnown && !becameInactive {
				if delta > 0 {
					m.thumbhashCompleted = min(m.thumbhashTotal, m.thumbhashCompleted+delta)
					st := m.thumbhashStateLocked()
					if m.lastThumbhashEmit.IsZero() || time.Since(m.lastThumbhashEmit) >= prewarmEmitInterval || st.Active != m.lastThumbhashActive {
						m.lastThumbhashEmit = time.Now()
						m.lastThumbhashActive = st.Active
						emitState = &st
					}
				}
			} else if delta > 0 || becameInactive {
				needRefresh = true
			}
		}
		m.mu.Unlock()

		if !stopping && len(written) > 0 {
			m.emitThumbhashesUpdated(written)
		}
		if emitState != nil {
			m.emitThumbhashChanged(*emitState)
		} else if needRefresh {
			m.refreshThumbhashProgress(becameInactive, true)
		}
	}
}
