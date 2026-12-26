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
	"unicode/utf8"

	"folio/internal/export"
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
		if capBytes >= ThumbCapUnlimited {
			m.thumbCapBytes = capBytes
			m.thumbCapOverridden = true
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

// WithStartupResumeDelay delays initial startup background resume work so cold
// launch UI painting and first queries run uncontested.
func WithStartupResumeDelay(delay time.Duration) ManagerOption {
	return func(m *Manager) {
		if delay > 0 {
			m.startupResumeDelay = delay
		}
	}
}

// Manager coordinates ~/.folio/config.json and open library sessions.
type Manager struct {
	mu                 sync.Mutex
	closed             bool
	appDir             string
	appWarnings        []string
	config             Config
	sessions           map[string]*Session
	retiring           map[*Session]struct{}
	opening            map[string]chan struct{}
	uuidMu             sync.RWMutex
	byUUID             map[string]*Session
	activeDir          string
	backend            media.Backend
	thumbCapBytes      int64
	thumbCapOverridden bool
	autoPrewarmBudget  int
	startupResumeDelay time.Duration
	hooksMu            sync.RWMutex
	hooks              SessionHooks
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
		cfg = Config{
			Version:  currentConfigVersion,
			Settings: DefaultGlobalSettings(),
		}
	}
	if cfg.Version == 0 {
		cfg.Version = currentConfigVersion
	}
	cfg.Settings = normalizeGlobalSettings(cfg.Settings)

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
		if !dirExists(targetDir) {
			m.appWarnings = append(m.appWarnings, fmt.Sprintf("active library path %s is currently unavailable", targetDir))
			fallbackDir := m.findAvailableLibraryDir(targetDir)
			if fallbackDir == "" {
				defaultDir := filepath.Join(cleanAppDir, "libraries", "default")
				if _, err := m.CreateLibrary(ctx, defaultDir, "Default Library"); err != nil {
					return nil, fmt.Errorf("create fallback library: %w", err)
				}
				return m, nil
			}
			targetDir = fallbackDir
		}
		if _, err := m.openOrSwitch(ctx, targetDir, true, m.startupResumeDelay); err != nil {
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
		ThumbCapBytes: m.thumbCapBytes,
	}
	if err := writeJSONAtomic(metaPath, meta); err != nil {
		return nil, err
	}

	return m.SwitchLibrary(ctx, canonDir)
}

// OpenLibrary opens an existing library directory without switching the active UI
// pointer unless no active library is set.
func (m *Manager) OpenLibrary(ctx context.Context, dir string) (*Session, error) {
	return m.openOrSwitch(ctx, dir, false, 0)
}

// SwitchLibrary opens target dir as the active library. If the previous active
// library has running background jobs, it remains open until those jobs finish.
func (m *Manager) SwitchLibrary(ctx context.Context, dir string) (*Session, error) {
	return m.openOrSwitch(ctx, dir, true, 0)
}

func (m *Manager) openOrSwitch(ctx context.Context, dir string, makeActive bool, resumeDelay time.Duration) (*Session, error) {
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
				existing.StartResumeBackgroundWork()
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
		if cur, ok := m.byUUID[sess.UUID]; ok && cur == sess {
			delete(m.byUUID, sess.UUID)
		}
		m.uuidMu.Unlock()
	}

	prevActiveDir := m.activeDir
	prevConfig := cloneConfig(m.config)
	skipConfigWrite := prevActiveDir == "" && prevConfig.ActiveLibrary == canonDir && m.hasMatchingLibraryEntryLocked(canonDir, sess.UUID, sess.Meta.Name)
	m.sessions[canonDir] = sess
	m.uuidMu.Lock()
	m.byUUID[sess.UUID] = sess
	m.uuidMu.Unlock()
	if makeActive || m.activeDir == "" {
		m.activeDir = canonDir
		m.upsertLibraryConfigLocked(sess.Meta, canonDir, true)
	} else {
		m.upsertLibraryConfigLocked(sess.Meta, canonDir, false)
	}

	if !skipConfigWrite {
		if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
			delete(m.sessions, canonDir)
			m.activeDir = prevActiveDir
			m.config = prevConfig
			releaseOpening()
			m.mu.Unlock()
			m.uuidMu.Lock()
			if cur, ok := m.byUUID[sess.UUID]; ok && cur == sess {
				delete(m.byUUID, sess.UUID)
			}
			m.uuidMu.Unlock()
			_ = sess.Retire()
			return nil, err
		}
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

	sess.scheduleStartupResume(resumeDelay)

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
	cfg.Settings.ExportPresets = slices.Clone(cfg.Settings.ExportPresets)
	if cfg.Window != nil {
		w := *cfg.Window
		cfg.Window = &w
	}
	return cfg
}

// WindowState returns the persisted desktop window geometry, if present.
func (m *Manager) WindowState() *WindowState {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.config.Window == nil {
		return nil
	}
	w := *m.config.Window
	return &w
}

// UpdateWindowState persists the latest desktop window bounds into config.json.
func (m *Manager) UpdateWindowState(ws WindowState) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return errors.New("library manager is closed")
	}
	if m.config.Window != nil && *m.config.Window == ws {
		return nil
	}
	prev := cloneConfig(m.config)
	next := ws
	m.config.Window = &next
	if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
		m.config = prev
		return err
	}
	return nil
}

func dirExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

func (m *Manager) findAvailableLibraryDir(excludeDir string) string {
	for _, entry := range m.config.Libraries {
		if entry.Dir == "" || entry.Dir == excludeDir {
			continue
		}
		if dirExists(entry.Dir) {
			return entry.Dir
		}
	}
	return ""
}

func (m *Manager) hasMatchingLibraryEntryLocked(dir, uuidStr, name string) bool {
	for _, entry := range m.config.Libraries {
		if entry.Dir == dir {
			return entry.UUID == uuidStr && entry.Name == name
		}
	}
	return false
}

// GlobalSettings returns a copy of application-wide settings stored in config.json.
func (m *Manager) GlobalSettings() GlobalSettings {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := m.config.Settings
	out.ExportPresets = slices.Clone(out.ExportPresets)
	return out
}

// UpdateAppearance validates and persists the global appearance preference.
func (m *Manager) UpdateAppearance(raw AppearancePreference) (GlobalSettings, error) {
	mode, ok := NormalizeAppearance(string(raw))
	if !ok {
		return GlobalSettings{}, fmt.Errorf("%w: %q", ErrInvalidAppearance, raw)
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return GlobalSettings{}, errors.New("library manager is closed")
	}
	prev := cloneConfig(m.config)
	m.config.Settings.Appearance = mode
	if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
		m.config = prev
		return GlobalSettings{}, err
	}
	out := m.config.Settings
	out.ExportPresets = slices.Clone(out.ExportPresets)
	return out, nil
}

// UpdateLanguage validates and persists the global language preference.
func (m *Manager) UpdateLanguage(raw LanguagePreference) (GlobalSettings, error) {
	lang, ok := NormalizeLanguage(string(raw))
	if !ok {
		return GlobalSettings{}, fmt.Errorf("%w: %q", ErrInvalidLanguage, raw)
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return GlobalSettings{}, errors.New("library manager is closed")
	}
	prev := cloneConfig(m.config)
	m.config.Settings.Language = lang
	if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
		m.config = prev
		return GlobalSettings{}, err
	}
	out := m.config.Settings
	out.ExportPresets = slices.Clone(out.ExportPresets)
	return out, nil
}

// UpdateWatermarkIdentity validates and persists the global default watermark identity.
func (m *Manager) UpdateWatermarkIdentity(id WatermarkIdentity) (GlobalSettings, error) {
	norm, err := ValidateWatermarkIdentity(id)
	if err != nil {
		return GlobalSettings{}, err
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return GlobalSettings{}, errors.New("library manager is closed")
	}
	prev := cloneConfig(m.config)
	m.config.Settings.WatermarkIdentity = norm
	if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
		m.config = prev
		return GlobalSettings{}, err
	}
	out := m.config.Settings
	out.ExportPresets = slices.Clone(out.ExportPresets)
	return out, nil
}

// SaveExportPreset creates or updates a global named export preset in config.json.
func (m *Manager) SaveExportPreset(preset ExportPreset) (GlobalSettings, error) {
	norm, err := ValidateExportPreset(preset)
	if err != nil {
		return GlobalSettings{}, err
	}
	if norm.ID == "" {
		id, err := uuid.NewV7()
		if err != nil {
			return GlobalSettings{}, fmt.Errorf("generate preset uuid: %w", err)
		}
		norm.ID = id.String()
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return GlobalSettings{}, errors.New("library manager is closed")
	}
	prev := cloneConfig(m.config)
	nextPresets := slices.Clone(m.config.Settings.ExportPresets)
	replaced := false
	for i := range nextPresets {
		if nextPresets[i].ID == norm.ID {
			nextPresets[i] = norm
			replaced = true
			break
		}
	}
	if !replaced {
		nextPresets = append(nextPresets, norm)
	}
	m.config.Settings.ExportPresets = nextPresets
	if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
		m.config = prev
		return GlobalSettings{}, err
	}
	out := m.config.Settings
	out.ExportPresets = slices.Clone(out.ExportPresets)
	return out, nil
}

// DeleteExportPreset removes a global export preset by ID from config.json.
func (m *Manager) DeleteExportPreset(presetID string) (GlobalSettings, error) {
	id := strings.TrimSpace(presetID)
	if id == "" {
		return GlobalSettings{}, ErrPresetNotFound
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return GlobalSettings{}, errors.New("library manager is closed")
	}
	idx := slices.IndexFunc(m.config.Settings.ExportPresets, func(p ExportPreset) bool {
		return p.ID == id
	})
	if idx < 0 {
		return GlobalSettings{}, ErrPresetNotFound
	}

	prev := cloneConfig(m.config)
	m.config.Settings.ExportPresets = slices.Delete(slices.Clone(m.config.Settings.ExportPresets), idx, idx+1)
	if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
		m.config = prev
		return GlobalSettings{}, err
	}
	out := m.config.Settings
	out.ExportPresets = slices.Clone(out.ExportPresets)
	return out, nil
}

// UpdateActiveLibrarySettings updates name, thumbnail cache cap, and/or default export
// directory on the active library's library.json (and config.json when renamed).
func (m *Manager) UpdateActiveLibrarySettings(ctx context.Context, patch LibrarySettingsPatch) (LibraryMeta, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return LibraryMeta{}, err
	}

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return LibraryMeta{}, errors.New("library manager is closed")
	}
	sess := m.sessions[m.activeDir]
	if sess == nil || sess.IsClosed() {
		m.mu.Unlock()
		return LibraryMeta{}, errors.New("no active library session")
	}

	prevMeta := sess.MetaSnapshot()
	nextMeta := prevMeta
	nameChanged := false
	capChanged := false

	if patch.Name != nil {
		trimmed := strings.TrimSpace(*patch.Name)
		if trimmed == "" || utf8.RuneCountInString(trimmed) > maxLibraryNameRunes {
			m.mu.Unlock()
			return LibraryMeta{}, ErrInvalidLibraryName
		}
		if trimmed != nextMeta.Name {
			nextMeta.Name = trimmed
			nameChanged = true
		}
	}

	if patch.ThumbCapBytes != nil {
		capBytes := *patch.ThumbCapBytes
		if capBytes != ThumbCapUnlimited && (capBytes < MinThumbCapBytes || capBytes > MaxThumbCapBytes) {
			m.mu.Unlock()
			return LibraryMeta{}, ErrInvalidThumbCap
		}
		if capBytes != nextMeta.EffectiveThumbCapBytes() || nextMeta.ThumbCapBytes == 0 {
			nextMeta.ThumbCapBytes = capBytes
			capChanged = true
		}
	}

	if patch.DefaultExportDir != nil {
		rawDir := strings.TrimSpace(*patch.DefaultExportDir)
		if rawDir == "" {
			nextMeta.DefaultExportDir = ""
		} else {
			absDir, err := filepath.Abs(rawDir)
			if err != nil {
				m.mu.Unlock()
				return LibraryMeta{}, fmt.Errorf("%w: %w", export.ErrInvalidDestination, err)
			}
			cleanDir := filepath.Clean(absDir)
			if err := export.CheckDestinationWritable(cleanDir); err != nil {
				m.mu.Unlock()
				return LibraryMeta{}, err
			}
			nextMeta.DefaultExportDir = cleanDir
		}
	}

	metaPath := filepath.Join(sess.Dir, libraryMetaFileName)
	if err := writeJSONAtomic(metaPath, nextMeta); err != nil {
		m.mu.Unlock()
		return LibraryMeta{}, err
	}

	if nameChanged {
		prevConfig := cloneConfig(m.config)
		for i := range m.config.Libraries {
			if m.config.Libraries[i].Dir == sess.Dir {
				m.config.Libraries[i].Name = nextMeta.Name
			}
		}
		if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
			m.config = prevConfig
			_ = writeJSONAtomic(metaPath, prevMeta)
			m.mu.Unlock()
			return LibraryMeta{}, err
		}
	}

	sess.setMeta(nextMeta)
	effectiveCap := nextMeta.EffectiveThumbCapBytes()
	hooks := m.sessionHooks()
	m.mu.Unlock()

	if capChanged {
		sess.SetThumbCapBytes(effectiveCap)
	}
	if hooks.OnStateChanged != nil {
		hooks.OnStateChanged(nextMeta.UUID)
	}
	return nextMeta, nil
}

// RemoveRegisteredLibrary removes a non-active library entry from config.json
// without deleting any files on disk.
func (m *Manager) RemoveRegisteredLibrary(dir string) error {
	trimmed := strings.TrimSpace(dir)
	if trimmed == "" {
		return ErrLibraryNotRegistered
	}
	cleanTarget, resolvedTarget := canonicalizeMaybeMissing(trimmed)

	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed {
		return errors.New("library manager is closed")
	}

	if m.activeDir != "" && (m.activeDir == cleanTarget || m.activeDir == resolvedTarget) {
		return ErrCannotRemoveActiveLibrary
	}

	idx := slices.IndexFunc(m.config.Libraries, func(entry LibraryEntry) bool {
		cleanEntry, resolvedEntry := canonicalizeMaybeMissing(entry.Dir)
		return cleanEntry == cleanTarget || cleanEntry == resolvedTarget ||
			resolvedEntry == cleanTarget || resolvedEntry == resolvedTarget
	})
	if idx < 0 {
		return ErrLibraryNotRegistered
	}

	prev := cloneConfig(m.config)
	m.config.Libraries = slices.Delete(slices.Clone(m.config.Libraries), idx, idx+1)
	if err := writeJSONAtomic(filepath.Join(m.appDir, configFileName), m.config); err != nil {
		m.config = prev
		return err
	}
	return nil
}

func canonicalizeMaybeMissing(raw string) (string, string) {
	clean := filepath.Clean(strings.TrimSpace(raw))
	if abs, err := filepath.Abs(clean); err == nil {
		clean = filepath.Clean(abs)
	}
	if eval, err := filepath.EvalSymlinks(clean); err == nil {
		return clean, filepath.Clean(eval)
	}
	cur := clean
	var tail []string
	for {
		parent := filepath.Dir(cur)
		if parent == cur {
			break
		}
		tail = append(tail, filepath.Base(cur))
		cur = parent
		if eval, err := filepath.EvalSymlinks(cur); err == nil {
			slices.Reverse(tail)
			parts := append([]string{eval}, tail...)
			return clean, filepath.Clean(filepath.Join(parts...))
		}
	}
	return clean, clean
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

	warnings := m.warningsForLibraryDir(canonDir)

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
		UUID:         meta.UUID,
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
	effectiveCap := meta.EffectiveThumbCapBytes()
	if m.thumbCapOverridden && meta.ThumbCapBytes == 0 {
		effectiveCap = m.thumbCapBytes
	}

	sess.scans = newScanQueue(sess, m.backend, m.sessionHooks)
	sess.exports = newExportQueue(sess, m.backend, m.sessionHooks)
	sess.media = newMediaScheduler(sess, m.backend, effectiveCap, m.autoPrewarmBudget, m.sessionHooks)
	return sess, nil
}

func (m *Manager) warningsForLibraryDir(canonDir string) []string {
	if evalAppDir, err := filepath.EvalSymlinks(m.appDir); err == nil {
		evalAppDir = filepath.Clean(evalAppDir)
		if rel, relErr := filepath.Rel(evalAppDir, canonDir); relErr == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
			return slices.Clone(m.appWarnings)
		}
	}
	return CheckLocalFS(canonDir)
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
