package library

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"folio/internal/store"

	"github.com/google/uuid"
)

const (
	configFileName      = "config.json"
	libraryMetaFileName = "library.json"
	libraryDBFileName   = "library.db"
	thumbsDirName       = "thumbs"
)

// Session represents an open library directory with its own SQLite writer pool
// and background job tracking.
type Session struct {
	Meta      LibraryMeta
	Dir       string
	ThumbsDir string
	Store     *store.Store
	Warnings  []string

	mu         sync.Mutex
	activeJobs int
	closing    bool
	closed     bool
	doneCh     chan struct{}
	onClosed   func()
}

// AcquireJob registers an in-flight background job so switching away from this
// library does not close its SQLite pool prematurely.
func (s *Session) AcquireJob() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closing || s.closed {
		return errors.New("library session is closing")
	}
	s.activeJobs++
	return nil
}

// ReleaseJob marks one background job as finished and closes the session's
// SQLite pool if retirement or shutdown was requested.
func (s *Session) ReleaseJob() {
	var shouldClose bool
	s.mu.Lock()
	if s.activeJobs > 0 {
		s.activeJobs--
	}
	if s.activeJobs == 0 && s.closing && !s.closed {
		s.closed = true
		shouldClose = true
	}
	s.mu.Unlock()

	if shouldClose {
		_ = s.Store.Close()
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
	s.closing = true
	if s.activeJobs == 0 {
		s.closed = true
		closeNow = true
	}
	s.mu.Unlock()

	if closeNow {
		err := s.Store.Close()
		close(s.doneCh)
		if s.onClosed != nil {
			s.onClosed()
		}
		return err
	}
	return nil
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

// Manager coordinates ~/.folio/config.json and open library sessions.
type Manager struct {
	mu        sync.Mutex
	appDir    string
	config    Config
	sessions  map[string]*Session
	retiring  map[*Session]struct{}
	activeDir string
}

// NewManager initializes the global Folio app directory, loads config.json, and
// opens the active library (auto-creating the default library on first launch).
func NewManager(ctx context.Context, appDir string) (*Manager, error) {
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
		appDir:   cleanAppDir,
		config:   cfg,
		sessions: make(map[string]*Session),
		retiring: make(map[*Session]struct{}),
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

// AppWarnings returns non-blocking filesystem advisories for the global app dir.
func (m *Manager) AppWarnings() []string {
	return CheckLocalFS(m.appDir)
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
	m.mu.Lock()
	defer m.mu.Unlock()

	for _, sess := range m.sessions {
		if sess.Meta.UUID == id && !sess.IsClosed() {
			return sess, true
		}
	}
	for sess := range m.retiring {
		if sess.Meta.UUID == id && !sess.IsClosed() {
			return sess, true
		}
	}
	return nil, false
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
	m.mu.Lock()
	if existing, ok := m.sessions[canonDir]; ok && !existing.IsClosed() {
		if makeActive {
			prev := m.sessions[m.activeDir]
			m.activeDir = canonDir
			m.upsertLibraryConfigLocked(existing.Meta, canonDir, true)
			if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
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
		return existing, nil
	}
	m.mu.Unlock()

	sess, err := openSession(ctx, canonDir)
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
	}

	m.sessions[canonDir] = sess
	if makeActive || m.activeDir == "" {
		m.activeDir = canonDir
		m.upsertLibraryConfigLocked(sess.Meta, canonDir, true)
	} else {
		m.upsertLibraryConfigLocked(sess.Meta, canonDir, false)
	}

	if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
		delete(m.sessions, canonDir)
		m.mu.Unlock()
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

	return sess, nil
}

// Close retires all active and retiring sessions and waits for running background
// jobs to finish until ctx expires.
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
		if err := s.Retire(); err != nil {
			errs = append(errs, err)
		}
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

func openSession(ctx context.Context, canonDir string) (*Session, error) {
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

	return &Session{
		Meta:      meta,
		Dir:       canonDir,
		ThumbsDir: thumbsDir,
		Store:     st,
		Warnings:  warnings,
		doneCh:    make(chan struct{}),
	}, nil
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
