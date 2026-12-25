package library

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"folio/internal/media"
	"folio/internal/store"

	"github.com/google/uuid"
)

const (
	configFileName      = "config.json"
	libraryMetaFileName = "library.json"
	libraryDBFileName   = "library.db"
	thumbsDirName       = "thumbs"
)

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
	closed            bool
	appDir            string
	appWarnings       []string
	config            Config
	sessions          map[string]*Session
	retiring          map[*Session]struct{}
	opening           map[string]chan struct{}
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
		opening:           make(map[string]chan struct{}),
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
	if ctx == nil {
		ctx = context.Background()
	}
	canonDir, err := ensureDirCanonical(dir)
	if err != nil {
		return nil, fmt.Errorf("prepare library dir: %w", err)
	}

	var openCh chan struct{}
	for {
		var retirePrev *Session
		var waitClosing *Session
		var waitOpen chan struct{}
		wasRetiring := false

		m.mu.Lock()
		if m.closed {
			m.mu.Unlock()
			return nil, errors.New("library manager is closed")
		}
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
				prevConfig := cloneConfig(m.config)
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
		if waitClosing == nil {
			if ch, busy := m.opening[canonDir]; busy {
				waitOpen = ch
			} else {
				openCh = make(chan struct{})
				m.opening[canonDir] = openCh
				m.mu.Unlock()
				break
			}
		}
		m.mu.Unlock()

		if waitClosing != nil {
			if err := waitClosing.WaitClosed(ctx); err != nil {
				return nil, err
			}
			continue
		}
		select {
		case <-waitOpen:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}

	releaseOpening := func() {
		if ch, ok := m.opening[canonDir]; ok && ch == openCh {
			delete(m.opening, canonDir)
			close(openCh)
		}
	}

	sess, err := m.openSession(ctx, canonDir)
	if err != nil {
		m.mu.Lock()
		releaseOpening()
		m.mu.Unlock()
		return nil, err
	}

	m.mu.Lock()
	if m.closed {
		releaseOpening()
		m.mu.Unlock()
		_ = sess.Shutdown()
		_ = sess.WaitClosed(context.Background())
		return nil, errors.New("library manager is closed")
	}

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

	prevActiveDir := m.activeDir
	prevConfig := cloneConfig(m.config)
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
		m.activeDir = prevActiveDir
		m.config = prevConfig
		releaseOpening()
		m.mu.Unlock()
		m.uuidMu.Lock()
		if cur, ok := m.byUUID[sess.Meta.UUID]; ok && cur == sess {
			delete(m.byUUID, sess.Meta.UUID)
		}
		m.uuidMu.Unlock()
		_ = sess.Retire()
		return nil, err
	}

	var retirePrev *Session
	if makeActive && prev != nil && prev != sess {
		delete(m.sessions, prev.Dir)
		m.retiring[prev] = struct{}{}
		retirePrev = prev
	}
	releaseOpening()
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
	if ctx == nil {
		ctx = context.Background()
	}
	m.mu.Lock()
	m.closed = true
	openingChs := make([]chan struct{}, 0, len(m.opening))
	for _, ch := range m.opening {
		openingChs = append(openingChs, ch)
	}
	m.mu.Unlock()

	var errs []error
	for _, ch := range openingChs {
		select {
		case <-ch:
		case <-ctx.Done():
			errs = append(errs, ctx.Err())
			return errors.Join(errs...)
		}
	}

	m.mu.Lock()
	all := make([]*Session, 0, len(m.sessions)+len(m.retiring))
	for _, s := range m.sessions {
		all = append(all, s)
	}
	for s := range m.retiring {
		all = append(all, s)
	}
	m.mu.Unlock()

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

func cloneConfig(cfg Config) Config {
	cfg.Libraries = slices.Clone(cfg.Libraries)
	return cfg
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
		backend:      m.backend,
		thumbsRoot:   thumbsRoot,
		resumeDoneCh: closedResumeCh,
		doneCh:       make(chan struct{}),
	}
	sess.scans = newScanQueue(sess, m.backend, m.sessionHooks)
	sess.exports = newExportQueue(sess, m.backend, m.sessionHooks)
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
