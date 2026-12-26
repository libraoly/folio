package library

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"slices"
	"sync"
	"time"

	"folio/internal/media"
	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

// Session represents an open library directory with its own SQLite writer and
// reader pools, cached thumbs root, and background job tracking.
type Session struct {
	UUID      string
	Meta      LibraryMeta
	Dir       string
	ThumbsDir string
	Store     *store.Store
	ReadStore *store.Store
	Warnings  []string

	backend            media.Backend
	metaMu             sync.RWMutex
	rootOpMu           sync.Mutex
	scanRunMu          sync.Mutex
	scanCommitMu       sync.Mutex
	scans              *scanQueue
	exports            *exportQueue
	media              *mediaScheduler
	thumbsRootMu       sync.RWMutex
	thumbsRoot         *os.Root
	resumeMu           sync.Mutex
	resumeInFlight     int
	resumeDoneCh       chan struct{}
	startupResumeTimer *time.Timer
	mu                 sync.Mutex
	activeJobs         int
	retiring           bool
	shuttingDown       bool
	closed             bool
	doneCh             chan struct{}
	onClosed           func()
}

// ShutdownContext returns a context canceled when the session begins shutting down.
func (s *Session) ShutdownContext() context.Context {
	if s != nil && s.media != nil && s.media.shutdownCtx != nil {
		return s.media.shutdownCtx
	}
	return context.Background()
}

// Backend returns the media backend bound to this library session.
func (s *Session) Backend() media.Backend {
	return s.backend
}

// MetaSnapshot returns a consistent snapshot of the session's library metadata.
func (s *Session) MetaSnapshot() LibraryMeta {
	s.metaMu.RLock()
	defer s.metaMu.RUnlock()
	return s.Meta
}

func (s *Session) setMeta(meta LibraryMeta) {
	s.metaMu.Lock()
	s.Meta = meta
	s.metaMu.Unlock()
}

// SchemaVersion returns the library SQLite PRAGMA user_version.
func (s *Session) SchemaVersion(ctx context.Context) (int, error) {
	if s.ReadStore != nil {
		return s.ReadStore.SchemaVersion(ctx)
	}
	if s.Store != nil {
		return s.Store.SchemaVersion(ctx)
	}
	return 0, errors.New("library store unavailable")
}

// ThumbCacheStats returns total disk usage and file count of <libraryDir>/thumbs/.
func (s *Session) ThumbCacheStats(ctx context.Context) (media.CacheStats, error) {
	if s.media != nil && s.media.cache != nil {
		return s.media.cache.Stats(ctx)
	}
	return media.NewThumbCache(s.ThumbsDir).Stats(ctx)
}

// SetThumbCapBytes updates the active cache disk cap and enforces it asynchronously if needed.
func (s *Session) SetThumbCapBytes(capBytes int64) {
	if s.media != nil {
		s.media.setThumbCapBytes(capBytes)
	}
}

func (s *Session) readQueries() *sqlcgen.Queries {
	if s.ReadStore != nil {
		return s.ReadStore.Queries()
	}
	return s.Store.Queries()
}

func (s *Session) closeStores() error {
	s.thumbsRootMu.Lock()
	root := s.thumbsRoot
	s.thumbsRoot = nil
	s.thumbsRootMu.Unlock()

	var errs []error
	if root != nil {
		if err := root.Close(); err != nil {
			errs = append(errs, err)
		}
	}
	if s.ReadStore != nil {
		if err := s.ReadStore.Close(); err != nil {
			errs = append(errs, err)
		}
	}
	if s.Store != nil {
		if err := s.Store.Close(); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// OpenThumbFile opens relPath within the session's cached thumbs *os.Root and stats it.
func (s *Session) OpenThumbFile(relPath string) (*os.File, fs.FileInfo, error) {
	s.thumbsRootMu.RLock()
	root := s.thumbsRoot
	if root != nil {
		f, err := root.Open(relPath)
		if err != nil {
			s.thumbsRootMu.RUnlock()
			return nil, nil, err
		}
		info, statErr := f.Stat()
		s.thumbsRootMu.RUnlock()
		if statErr != nil || info.IsDir() {
			_ = f.Close()
			if statErr != nil {
				return nil, nil, statErr
			}
			return nil, nil, os.ErrNotExist
		}
		return f, info, nil
	}
	s.thumbsRootMu.RUnlock()

	if err := s.RefreshThumbsRoot(); err != nil {
		return nil, nil, err
	}

	s.thumbsRootMu.RLock()
	defer s.thumbsRootMu.RUnlock()
	if s.thumbsRoot == nil {
		return nil, nil, os.ErrNotExist
	}
	f, err := s.thumbsRoot.Open(relPath)
	if err != nil {
		return nil, nil, err
	}
	info, statErr := f.Stat()
	if statErr != nil || info.IsDir() {
		_ = f.Close()
		if statErr != nil {
			return nil, nil, statErr
		}
		return nil, nil, os.ErrNotExist
	}
	return f, info, nil
}

// RefreshThumbsRoot reopens the session's cached *os.Root handle on ThumbsDir.
func (s *Session) RefreshThumbsRoot() error {
	nextRoot, err := os.OpenRoot(s.ThumbsDir)
	if err != nil {
		return err
	}

	s.thumbsRootMu.Lock()
	if s.closed {
		s.thumbsRootMu.Unlock()
		_ = nextRoot.Close()
		return errors.New("library session is closed")
	}
	oldRoot := s.thumbsRoot
	s.thumbsRoot = nextRoot
	s.thumbsRootMu.Unlock()

	if oldRoot != nil {
		_ = oldRoot.Close()
	}
	return nil
}

// TouchThumbFile updates timestamps on relPath using the cached thumbs *os.Root.
func (s *Session) TouchThumbFile(relPath string, ts time.Time) error {
	s.thumbsRootMu.RLock()
	root := s.thumbsRoot
	if root == nil {
		s.thumbsRootMu.RUnlock()
		return os.ErrNotExist
	}
	err := root.Chtimes(relPath, ts, ts)
	s.thumbsRootMu.RUnlock()
	return err
}

// AcquireJob registers an in-flight background job so switching away from this
// library does not close its SQLite pool prematurely.
func (s *Session) AcquireJob() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.shuttingDown || s.retiring {
		return errors.New("library session is closing")
	}
	s.activeJobs++
	return nil
}

// acquireFollowOnJob registers work spawned by an already-running session job
// (such as queued scans or post-scan media scheduling) while retiring.
func (s *Session) acquireFollowOnJob() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.shuttingDown || (s.retiring && s.activeJobs == 0) {
		return errors.New("library session is closing")
	}
	s.activeJobs++
	return nil
}

// AcquireThumbServeJob registers an HTTP thumbnail serve request, allowing
// retiring sessions with active background work to keep serving cached files
// without starting new background decodes.
func (s *Session) AcquireThumbServeJob() (retiring bool, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.shuttingDown || (s.retiring && s.activeJobs == 0) {
		return false, errors.New("library session is closing")
	}
	s.activeJobs++
	return s.retiring, nil
}

// ReleaseJob marks one background job as finished and closes the session's
// SQLite pool if retirement or shutdown was requested.
func (s *Session) ReleaseJob() {
	var shouldClose bool
	s.mu.Lock()
	if s.activeJobs > 0 {
		s.activeJobs--
	}
	if s.activeJobs == 0 && (s.retiring || s.shuttingDown) && !s.closed {
		s.closed = true
		shouldClose = true
	}
	s.mu.Unlock()

	if shouldClose {
		_ = s.closeStores()
		close(s.doneCh)
		if s.onClosed != nil {
			s.onClosed()
		}
	}
}

// IsClosed reports whether the session's underlying Store has been closed.
func (s *Session) IsClosed() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.closed
}

// ActiveJobs returns the number of active background jobs on this session.
func (s *Session) ActiveJobs() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.activeJobs
}

func (s *Session) cancelStartupResumeTimer() {
	s.resumeMu.Lock()
	if s.startupResumeTimer != nil {
		s.startupResumeTimer.Stop()
		s.startupResumeTimer = nil
	}
	s.resumeMu.Unlock()
}

func (s *Session) scheduleStartupResume(delay time.Duration) {
	if delay <= 0 {
		s.StartResumeBackgroundWork()
		return
	}
	s.resumeMu.Lock()
	if s.startupResumeTimer != nil {
		s.startupResumeTimer.Stop()
	}
	s.startupResumeTimer = time.AfterFunc(delay, func() {
		s.resumeMu.Lock()
		s.startupResumeTimer = nil
		s.resumeMu.Unlock()

		s.mu.Lock()
		inactive := s.closed || s.shuttingDown || s.retiring
		s.mu.Unlock()
		if !inactive {
			s.StartResumeBackgroundWork()
		}
	})
	s.resumeMu.Unlock()
}

// Retire marks the session to close once all active jobs finish, or closes it
// immediately if idle.
func (s *Session) Retire() error {
	s.cancelStartupResumeTimer()
	var closeNow bool
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return nil
	}
	s.retiring = true
	if s.activeJobs == 0 {
		s.closed = true
		closeNow = true
	}
	s.mu.Unlock()

	if closeNow {
		err := s.closeStores()
		close(s.doneCh)
		if s.onClosed != nil {
			s.onClosed()
		}
		return err
	}
	return nil
}

// Unretire cancels a pending retirement if the session has not yet closed or started shutting down.
func (s *Session) Unretire() bool {
	s.mu.Lock()
	if s.closed || s.shuttingDown {
		s.mu.Unlock()
		return false
	}
	s.retiring = false
	s.mu.Unlock()
	if s.media != nil {
		s.media.resumeWorkers()
	}
	return true
}

// Shutdown cancels in-flight scanning and media work and retires the session for closing.
func (s *Session) Shutdown() error {
	s.cancelStartupResumeTimer()
	s.mu.Lock()
	s.shuttingDown = true
	s.retiring = true
	s.mu.Unlock()

	if s.scans != nil {
		s.scans.shutdown()
	}
	if s.exports != nil {
		s.exports.shutdown()
	}
	if s.media != nil {
		s.media.shutdown()
	}
	return s.Retire()
}

// MediaMutationSeq returns the current root-mutation sequence for TOCTOU checks.
func (s *Session) MediaMutationSeq() uint64 {
	if s.media == nil {
		return 0
	}
	return s.media.mutationSeq()
}

// StartResumeBackgroundWork resumes incomplete scans and ThumbHash backfills asynchronously.
func (s *Session) StartResumeBackgroundWork() {
	if err := s.acquireFollowOnJob(); err != nil {
		return
	}

	bgCtx := context.Background()
	if s.media != nil && s.media.shutdownCtx != nil {
		bgCtx = s.media.shutdownCtx
	}

	s.resumeMu.Lock()
	if s.resumeInFlight == 0 {
		s.resumeDoneCh = make(chan struct{})
	}
	ch := s.resumeDoneCh
	s.resumeInFlight++
	s.resumeMu.Unlock()

	go func() {
		defer func() {
			s.resumeMu.Lock()
			if s.resumeInFlight > 0 {
				s.resumeInFlight--
			}
			if s.resumeInFlight == 0 {
				close(ch)
			}
			s.resumeMu.Unlock()
			s.ReleaseJob()
		}()

		watermarks, err := s.readQueries().ListRootsWithScanWatermark(bgCtx)
		if err != nil || len(watermarks) == 0 {
			return
		}
		s.resumeBackgroundWork(bgCtx, watermarks)
	}()
}

// EnqueueThumbhashBackfill queues missing ThumbHash generation for assets in rootID.
func (s *Session) EnqueueThumbhashBackfill(ctx context.Context, rootID int64) error {
	if s.media == nil {
		return nil
	}
	return s.media.enqueueThumbhashBackfill(ctx, rootID)
}

func (s *Session) waitResumeIdle(ctx context.Context) error {
	s.resumeMu.Lock()
	running := s.resumeInFlight > 0
	ch := s.resumeDoneCh
	s.resumeMu.Unlock()
	if !running || ch == nil {
		return nil
	}
	select {
	case <-ch:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (s *Session) resumeBackgroundWork(ctx context.Context, watermarks []sqlcgen.ListRootsWithScanWatermarkRow) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return
	}

	scanState := s.ScanState()
	var incompleteScanIDs []int64
	var scannedOnlineIDs []int64
	for _, w := range watermarks {
		if w.Status != "online" {
			continue
		}
		alreadyScanning := scanState.Active && (scanState.All || slices.Contains(scanState.RootIDs, w.ID))
		if alreadyScanning {
			continue
		}
		if !w.LastScanAt.Valid || w.MaxCreatedAt > w.LastScanAt.Int64 || w.MaxMissingSince > w.LastScanAt.Int64 {
			incompleteScanIDs = append(incompleteScanIDs, w.ID)
		} else {
			scannedOnlineIDs = append(scannedOnlineIDs, w.ID)
		}
	}

	if len(incompleteScanIDs) > 0 && s.scans != nil {
		_ = s.scans.enqueue(incompleteScanIDs)
	}
	if s.media != nil {
		for _, rootID := range scannedOnlineIDs {
			if err := s.media.enqueueResumeAutoPrewarm(ctx, rootID); err != nil && errors.Is(err, context.Canceled) {
				return
			}
			if err := s.media.enqueueThumbhashBackfill(ctx, rootID); err != nil && errors.Is(err, context.Canceled) {
				return
			}
		}
	}
}

// PurgeThumbCache drains in-flight thumbnail work and deletes all cached
// thumbnails for this library without interrupting active catalog scans.
func (s *Session) PurgeThumbCache(ctx context.Context) error {
	s.rootOpMu.Lock()
	defer s.rootOpMu.Unlock()

	if err := s.AcquireJob(); err != nil {
		return err
	}
	defer s.ReleaseJob()

	return s.media.purge(ctx)
}

// EnqueueScan schedules an asynchronous catalog scan for rootIDs (or all roots when empty).
func (s *Session) EnqueueScan(rootIDs []int64) error {
	return s.scans.enqueue(rootIDs)
}

// ScanState returns the current catalog scan status and root scope for this session.
func (s *Session) ScanState() ScanState {
	return s.scans.state()
}

// WaitScanIdle blocks until any active or queued catalog scan finishes or ctx is canceled.
func (s *Session) WaitScanIdle(ctx context.Context) error {
	return s.scans.waitIdle(ctx)
}

// EnsureGridThumb ensures a cached grid thumbnail exists for req at high priority.
func (s *Session) EnsureGridThumb(ctx context.Context, req ThumbRequest) (media.ThumbResult, error) {
	return s.media.ensureGridThumb(ctx, req)
}

// EnsureLightboxPreview ensures a cached <=2560px sRGB Lightbox preview exists for req at high priority.
func (s *Session) EnsureLightboxPreview(ctx context.Context, req ThumbRequest) (media.ThumbResult, error) {
	req.Variant = variantPreview
	return s.media.ensureHighThumb(ctx, req)
}

// PrewarmRootThumbs schedules low-priority thumbnail prewarming for all online
// assets in rootID.
func (s *Session) PrewarmRootThumbs(ctx context.Context, rootID int64) error {
	if err := s.AcquireJob(); err != nil {
		return err
	}
	defer s.ReleaseJob()
	return s.media.enqueuePrewarm(ctx, rootID, 0)
}

// CancelPrewarm cancels pending and pure low-priority background thumbnail prewarming.
func (s *Session) CancelPrewarm() {
	s.media.cancelPrewarm()
}

// PrewarmState returns the current background thumbnail prewarming status.
func (s *Session) PrewarmState() ThumbPrewarmState {
	return s.media.state()
}

// ThumbhashState returns the current background ThumbHash backfill status.
func (s *Session) ThumbhashState() ThumbhashState {
	if s.media == nil {
		return ThumbhashState{LibraryUUID: s.UUID}
	}
	return s.media.thumbhashState()
}

// ThumbhashStateCached returns cached ThumbHash backfill status without blocking on a cold DB count.
func (s *Session) ThumbhashStateCached() ThumbhashState {
	if s.media == nil {
		return ThumbhashState{LibraryUUID: s.UUID}
	}
	return s.media.thumbhashStateCached()
}

// WaitIdle blocks until all active scans, thumbnail generation, cap eviction,
// and orphan cleanups finish or ctx is canceled.
func (s *Session) WaitIdle(ctx context.Context) error {
	for {
		if err := s.waitResumeIdle(ctx); err != nil {
			return err
		}
		if err := s.scans.waitIdle(ctx); err != nil {
			return err
		}
		if s.exports != nil {
			if err := s.exports.waitIdle(ctx); err != nil {
				return err
			}
		}
		if err := s.media.waitIdle(ctx); err != nil {
			return err
		}
		if !s.scans.state().Active && (s.exports == nil || !s.exports.state().Active) && s.media.waitIdle(context.Background()) == nil {
			s.resumeMu.Lock()
			resuming := s.resumeInFlight > 0
			s.resumeMu.Unlock()
			if !resuming && !s.scans.state().Active && (s.exports == nil || !s.exports.state().Active) {
				return nil
			}
		}
	}
}

// WaitClosed blocks until the session finishes closing or ctx is cancelled.
func (s *Session) WaitClosed(ctx context.Context) error {
	select {
	case <-s.doneCh:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
