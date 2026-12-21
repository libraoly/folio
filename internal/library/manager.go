package library

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"folio/internal/media"
	"folio/internal/store"
	"folio/internal/store/sqlcgen"

	"github.com/google/uuid"
)

const (
	configFileName      = "config.json"
	libraryMetaFileName = "library.json"
	libraryDBFileName   = "library.db"
	thumbsDirName       = "thumbs"
)

// Session represents an open library directory with its own SQLite writer and
// reader pools, cached thumbs root, and background job tracking.
type Session struct {
	Meta      LibraryMeta
	Dir       string
	ThumbsDir string
	Store     *store.Store
	ReadStore *store.Store
	Warnings  []string

	rootOpMu      sync.Mutex
	scanCommitMu  sync.Mutex
	scans         *scanQueue
	media         *mediaScheduler
	thumbsRootMu  sync.RWMutex
	thumbsRoot    *os.Root
	resumeMu      sync.Mutex
	resumeRunning bool
	resumeDoneCh  chan struct{}
	mu            sync.Mutex
	activeJobs    int
	retiring      bool
	shuttingDown  bool
	closed        bool
	doneCh        chan struct{}
	onClosed      func()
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

// Retire marks the session to close once all active jobs finish, or closes it
// immediately if idle.
func (s *Session) Retire() error {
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
	s.mu.Lock()
	s.shuttingDown = true
	s.retiring = true
	s.mu.Unlock()

	if s.scans != nil {
		s.scans.shutdown()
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

func (s *Session) startResumeBackgroundWork() {
	if err := s.acquireFollowOnJob(); err != nil {
		return
	}

	s.resumeMu.Lock()
	ch := make(chan struct{})
	s.resumeRunning = true
	s.resumeDoneCh = ch
	s.resumeMu.Unlock()

	go func() {
		defer func() {
			s.resumeMu.Lock()
			s.resumeRunning = false
			close(ch)
			s.resumeMu.Unlock()
			s.ReleaseJob()
		}()

		bgCtx, cancel := context.WithCancel(context.Background())
		defer cancel()
		if s.media != nil && s.media.shutdownCh != nil {
			stopCh := make(chan struct{})
			defer close(stopCh)
			go func() {
				select {
				case <-s.media.shutdownCh:
					cancel()
				case <-stopCh:
				}
			}()
		}

		s.resumeBackgroundWork(bgCtx)
	}()
}

func (s *Session) waitResumeIdle(ctx context.Context) error {
	s.resumeMu.Lock()
	running := s.resumeRunning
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

func (s *Session) resumeBackgroundWork(ctx context.Context) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return
	}

	watermarks, err := s.readQueries().ListRootsWithScanWatermark(ctx)
	if err != nil {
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
		return ThumbhashState{LibraryUUID: s.Meta.UUID}
	}
	return s.media.thumbhashState()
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
		if err := s.media.waitIdle(ctx); err != nil {
			return err
		}
		if !s.scans.state().Active && s.media.waitIdle(context.Background()) == nil {
			s.resumeMu.Lock()
			resuming := s.resumeRunning
			s.resumeMu.Unlock()
			if !resuming && !s.scans.state().Active {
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

// ManagerOption configures optional behavior on Manager.
type ManagerOption func(*Manager)

// WithMediaBackend configures the media backend used for session indexing.
func WithMediaBackend(backend media.Backend) ManagerOption {
	return func(m *Manager) {
		if backend != nil {
			m.backend = backend
		}
	}
}

// WithThumbCapBytes overrides the local thumbnail cache disk cap per library.
func WithThumbCapBytes(capBytes int64) ManagerOption {
	return func(m *Manager) {
		if capBytes >= 0 {
			m.thumbCapBytes = capBytes
		}
	}
}

// WithSessionHooks configures lifecycle callbacks for session scan queues and media schedulers.
func WithSessionHooks(hooks SessionHooks) ManagerOption {
	return func(m *Manager) {
		m.hooks = hooks
	}
}

// WithAutoPrewarmBudget overrides how many newest assets per scanned root are
// automatically queued for background grid thumbnail prewarming (0 disables auto-prewarm).
func WithAutoPrewarmBudget(budget int) ManagerOption {
	return func(m *Manager) {
		if budget >= 0 {
			m.autoPrewarmBudget = budget
		}
	}
}

// Manager coordinates ~/.folio/config.json and open library sessions.
type Manager struct {
	mu                sync.Mutex
	appDir            string
	appWarnings       []string
	config            Config
	sessions          map[string]*Session
	retiring          map[*Session]struct{}
	uuidMu            sync.RWMutex
	byUUID            map[string]*Session
	activeDir         string
	backend           media.Backend
	thumbCapBytes     int64
	autoPrewarmBudget int
	hooksMu           sync.RWMutex
	hooks             SessionHooks
}

// NewManager initializes the global Folio app directory, loads config.json, and
// opens the active library (auto-creating the default library on first launch).
func NewManager(ctx context.Context, appDir string, opts ...ManagerOption) (*Manager, error) {
	cleanAppDir, err := filepath.Abs(appDir)
	if err != nil {
		return nil, fmt.Errorf("resolve app dir: %w", err)
	}
	cleanAppDir = filepath.Clean(cleanAppDir)
	if err := os.MkdirAll(cleanAppDir, 0o750); err != nil {
		return nil, fmt.Errorf("create app dir: %w", err)
	}

	cfg, found, err := readJSONFile[Config](filepath.Join(cleanAppDir, configFileName))
	if err != nil {
		return nil, err
	}
	if !found {
		cfg = Config{Version: currentConfigVersion}
	}
	if cfg.Version == 0 {
		cfg.Version = currentConfigVersion
	}

	m := &Manager{
		appDir:            cleanAppDir,
		appWarnings:       CheckLocalFS(cleanAppDir),
		config:            cfg,
		sessions:          make(map[string]*Session),
		retiring:          make(map[*Session]struct{}),
		byUUID:            make(map[string]*Session),
		backend:           media.NewBackend(),
		thumbCapBytes:     DefaultThumbCapBytes,
		autoPrewarmBudget: DefaultAutoPrewarmBudget,
	}
	for _, opt := range opts {
		if opt != nil {
			opt(m)
		}
	}

	if len(m.config.Libraries) == 0 && m.config.ActiveLibrary == "" {
		defaultDir := filepath.Join(cleanAppDir, "libraries", "default")
		if _, err := m.CreateLibrary(ctx, defaultDir, "Default Library"); err != nil {
			return nil, fmt.Errorf("create default library: %w", err)
		}
		return m, nil
	}

	targetDir := m.config.ActiveLibrary
	if targetDir == "" && len(m.config.Libraries) > 0 {
		targetDir = m.config.Libraries[0].Dir
	}
	if targetDir != "" {
		if _, err := m.SwitchLibrary(ctx, targetDir); err != nil {
			return nil, err
		}
	}

	return m, nil
}

// AppDir returns the global Folio directory path.
func (m *Manager) AppDir() string {
	return m.appDir
}

// SetSessionHooks updates the callbacks invoked by library scan queues and media schedulers.
func (m *Manager) SetSessionHooks(hooks SessionHooks) {
	m.hooksMu.Lock()
	m.hooks = hooks
	m.hooksMu.Unlock()
}

func (m *Manager) sessionHooks() SessionHooks {
	m.hooksMu.RLock()
	defer m.hooksMu.RUnlock()
	return m.hooks
}

// AppWarnings returns non-blocking filesystem advisories for the global app dir.
func (m *Manager) AppWarnings() []string {
	return slices.Clone(m.appWarnings)
}

// ListLibraries returns registered libraries from config.json.
func (m *Manager) ListLibraries() []LibraryEntry {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]LibraryEntry, len(m.config.Libraries))
	copy(out, m.config.Libraries)
	return out
}

// ActiveSession returns the currently active UI library session.
func (m *Manager) ActiveSession() *Session {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.sessions[m.activeDir]
}

// SessionByUUID returns an open (active or retiring) library session matching id.
func (m *Manager) SessionByUUID(id string) (*Session, bool) {
	if id == "" {
		return nil, false
	}
	m.uuidMu.RLock()
	sess, ok := m.byUUID[id]
	m.uuidMu.RUnlock()
	if !ok || sess == nil || sess.IsClosed() {
		return nil, false
	}
	return sess, true
}

// CreateLibrary initializes a new self-contained library at dir and switches to it.
func (m *Manager) CreateLibrary(ctx context.Context, dir string, name string) (*Session, error) {
	trimmedName := strings.TrimSpace(name)
	if trimmedName == "" {
		trimmedName = filepath.Base(filepath.Clean(dir))
	}

	canonDir, err := ensureDirCanonical(dir)
	if err != nil {
		return nil, fmt.Errorf("prepare library dir: %w", err)
	}

	metaPath := filepath.Join(canonDir, libraryMetaFileName)
	if _, exists, err := readJSONFile[LibraryMeta](metaPath); err != nil {
		return nil, err
	} else if exists {
		return m.SwitchLibrary(ctx, canonDir)
	}

	id, err := uuid.NewV7()
	if err != nil {
		return nil, fmt.Errorf("generate library uuid: %w", err)
	}
	meta := LibraryMeta{
		UUID:          id.String(),
		Name:          trimmedName,
		FormatVersion: currentLibraryFormatVersion,
		CreatedAt:     time.Now().UnixNano(),
	}
	if err := writeJSONAtomic(metaPath, meta); err != nil {
		return nil, err
	}

	return m.SwitchLibrary(ctx, canonDir)
}

// OpenLibrary opens an existing library directory without switching the active UI
// pointer unless no active library is set.
func (m *Manager) OpenLibrary(ctx context.Context, dir string) (*Session, error) {
	return m.openOrSwitch(ctx, dir, false)
}

// SwitchLibrary opens target dir as the active library. If the previous active
// library has running background jobs, it remains open until those jobs finish.
func (m *Manager) SwitchLibrary(ctx context.Context, dir string) (*Session, error) {
	return m.openOrSwitch(ctx, dir, true)
}

func (m *Manager) openOrSwitch(ctx context.Context, dir string, makeActive bool) (*Session, error) {
	canonDir, err := ensureDirCanonical(dir)
	if err != nil {
		return nil, fmt.Errorf("prepare library dir: %w", err)
	}

	var retirePrev *Session
	var waitClosing *Session
	wasRetiring := false
	m.mu.Lock()
	existing := m.sessions[canonDir]
	if existing != nil && existing.IsClosed() {
		existing = nil
	}
	if existing == nil {
		for s := range m.retiring {
			if s.Dir != canonDir {
				continue
			}
			if s.Unretire() {
				delete(m.retiring, s)
				m.sessions[canonDir] = s
				existing = s
				wasRetiring = true
			} else {
				waitClosing = s
			}
			break
		}
	}
	if existing != nil {
		if makeActive {
			prev := m.sessions[m.activeDir]
			prevActiveDir := m.activeDir
			prevConfig := m.config
			m.activeDir = canonDir
			m.upsertLibraryConfigLocked(existing.Meta, canonDir, true)
			if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
				m.activeDir = prevActiveDir
				m.config = prevConfig
				m.mu.Unlock()
				return nil, err
			}
			if prev != nil && prev != existing {
				delete(m.sessions, prev.Dir)
				m.retiring[prev] = struct{}{}
				retirePrev = prev
			}
		}
		m.mu.Unlock()
		if retirePrev != nil {
			_ = retirePrev.Retire()
		}
		if wasRetiring {
			existing.startResumeBackgroundWork()
		}
		return existing, nil
	}
	m.mu.Unlock()

	if waitClosing != nil {
		if err := waitClosing.WaitClosed(ctx); err != nil {
			return nil, err
		}
	}

	sess, err := m.openSession(ctx, canonDir)
	if err != nil {
		return nil, err
	}

	m.mu.Lock()
	var prev *Session
	if m.activeDir != "" {
		prev = m.sessions[m.activeDir]
	}

	sess.onClosed = func() {
		m.mu.Lock()
		delete(m.retiring, sess)
		if cur, ok := m.sessions[canonDir]; ok && cur == sess {
			delete(m.sessions, canonDir)
		}
		m.mu.Unlock()

		m.uuidMu.Lock()
		if cur, ok := m.byUUID[sess.Meta.UUID]; ok && cur == sess {
			delete(m.byUUID, sess.Meta.UUID)
		}
		m.uuidMu.Unlock()
	}

	m.sessions[canonDir] = sess
	m.uuidMu.Lock()
	m.byUUID[sess.Meta.UUID] = sess
	m.uuidMu.Unlock()
	if makeActive || m.activeDir == "" {
		m.activeDir = canonDir
		m.upsertLibraryConfigLocked(sess.Meta, canonDir, true)
	} else {
		m.upsertLibraryConfigLocked(sess.Meta, canonDir, false)
	}

	if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
		delete(m.sessions, canonDir)
		m.mu.Unlock()
		m.uuidMu.Lock()
		if cur, ok := m.byUUID[sess.Meta.UUID]; ok && cur == sess {
			delete(m.byUUID, sess.Meta.UUID)
		}
		m.uuidMu.Unlock()
		_ = sess.Retire()
		return nil, err
	}

	if makeActive && prev != nil && prev != sess {
		delete(m.sessions, prev.Dir)
		m.retiring[prev] = struct{}{}
		retirePrev = prev
	}
	m.mu.Unlock()

	if retirePrev != nil {
		_ = retirePrev.Retire()
	}

	sess.startResumeBackgroundWork()

	return sess, nil
}

// Close cancels all running indexing work, retires all active and retiring
// sessions, and waits for them to finish closing until ctx expires.
func (m *Manager) Close(ctx context.Context) error {
	m.mu.Lock()
	all := make([]*Session, 0, len(m.sessions)+len(m.retiring))
	for _, s := range m.sessions {
		all = append(all, s)
	}
	for s := range m.retiring {
		all = append(all, s)
	}
	m.mu.Unlock()

	var errs []error
	for _, s := range all {
		if err := s.Shutdown(); err != nil {
			errs = append(errs, err)
		}
	}
	for _, s := range all {
		if err := s.WaitClosed(ctx); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

func (m *Manager) upsertLibraryConfigLocked(meta LibraryMeta, dir string, setActive bool) {
	now := time.Now().UnixNano()
	if setActive {
		m.config.ActiveLibrary = dir
	}

	for i := range m.config.Libraries {
		if m.config.Libraries[i].Dir == dir {
			m.config.Libraries[i].UUID = meta.UUID
			m.config.Libraries[i].Name = meta.Name
			m.config.Libraries[i].LastOpened = now
			return
		}
	}

	m.config.Libraries = append(m.config.Libraries, LibraryEntry{
		UUID:       meta.UUID,
		Name:       meta.Name,
		Dir:        dir,
		LastOpened: now,
	})
}

func (m *Manager) openSession(ctx context.Context, canonDir string) (*Session, error) {
	metaPath := filepath.Join(canonDir, libraryMetaFileName)
	meta, found, err := readJSONFile[LibraryMeta](metaPath)
	if err != nil {
		return nil, err
	}
	if !found {
		id, err := uuid.NewV7()
		if err != nil {
			return nil, fmt.Errorf("generate library uuid: %w", err)
		}
		meta = LibraryMeta{
			UUID:          id.String(),
			Name:          filepath.Base(canonDir),
			FormatVersion: currentLibraryFormatVersion,
			CreatedAt:     time.Now().UnixNano(),
		}
		if err := writeJSONAtomic(metaPath, meta); err != nil {
			return nil, err
		}
	}

	thumbsDir := filepath.Join(canonDir, thumbsDirName)
	if err := os.MkdirAll(thumbsDir, 0o750); err != nil {
		return nil, fmt.Errorf("create thumbs dir: %w", err)
	}
	if err := ExcludeFromBackup(thumbsDir); err != nil {
		return nil, err
	}

	warnings := CheckLocalFS(canonDir)

	dbPath := filepath.Join(canonDir, libraryDBFileName)
	st, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		return nil, fmt.Errorf("open library db: %w", err)
	}
	readSt, err := store.OpenReader(ctx, dbPath)
	if err != nil {
		_ = st.Close()
		return nil, fmt.Errorf("open library read db: %w", err)
	}

	thumbsRoot, rootErr := os.OpenRoot(thumbsDir)
	if rootErr != nil {
		_ = readSt.Close()
		_ = st.Close()
		return nil, fmt.Errorf("open thumbs root: %w", rootErr)
	}

	closedResumeCh := make(chan struct{})
	close(closedResumeCh)

	sess := &Session{
		Meta:         meta,
		Dir:          canonDir,
		ThumbsDir:    thumbsDir,
		Store:        st,
		ReadStore:    readSt,
		Warnings:     warnings,
		thumbsRoot:   thumbsRoot,
		resumeDoneCh: closedResumeCh,
		doneCh:       make(chan struct{}),
	}
	sess.scans = newScanQueue(sess, m.backend, m.sessionHooks)
	sess.media = newMediaScheduler(sess, m.backend, m.thumbCapBytes, m.autoPrewarmBudget, m.sessionHooks)
	return sess, nil
}

func ensureDirCanonical(dir string) (string, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	clean := filepath.Clean(abs)
	if err := os.MkdirAll(clean, 0o750); err != nil {
		return "", err
	}
	resolved, err := filepath.EvalSymlinks(clean)
	if err != nil {
		return "", fmt.Errorf("resolve symlinks: %w", err)
	}
	return filepath.Clean(resolved), nil
}
