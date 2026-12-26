package desktop

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"runtime/debug"
	"slices"
	"strings"
	"sync"
	"time"

	"folio/internal/desktop/native"
	"folio/internal/export"
	"folio/internal/library"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	shutdownWaitTimeout  = 10 * time.Second
	libStatCacheTTL      = 15 * time.Second
	libStatTimeout       = 250 * time.Millisecond
	thumbTouchQueueDepth = 256
	memoryReleaseDelay   = 2 * time.Second
)

var errNoActiveSession = errors.New("no active library session")

type thumbTouchReq struct {
	sess    *library.Session
	relPath string
	ts      time.Time
}

type libExistsCacheEntry struct {
	exists    bool
	checkedAt time.Time
}

// Runtime coordinates shared library manager state, Wails event emission,
// native directory picking, and idempotent shutdown across desktop services.
type Runtime struct {
	logger        *slog.Logger
	exportPreview *ExportPreviewService

	mu           sync.RWMutex
	mgr          *library.Manager
	app          *application.App
	win          application.Window
	picker       native.DirectoryPicker
	runCtx       context.Context
	appDirSource library.AppDirSource
	logDir       string
	closeLog     func()
	systemLocale string
	closeOnce    sync.Once

	touchOnce sync.Once
	touchCh   chan thumbTouchReq
	touchStop chan struct{}
	touchWg   sync.WaitGroup

	libExistsMu sync.Mutex
	libExists   map[string]libExistsCacheEntry

	freeMemMu     sync.Mutex
	freeMemTimer  *time.Timer
	freeMemClosed bool
}

// NewRuntime creates a desktop runtime wired to mgr and installs session hooks.
func NewRuntime(mgr *library.Manager, logger *slog.Logger) *Runtime {
	if logger == nil {
		logger = slog.Default()
	}
	rt := &Runtime{
		logger:    logger,
		touchStop: make(chan struct{}),
		libExists: make(map[string]libExistsCacheEntry),
	}
	rt.exportPreview = newExportPreviewServiceWithOnIdle(rt.scheduleMemoryRelease)
	rt.AttachManager(mgr)
	return rt
}

func (rt *Runtime) scheduleMemoryRelease() {
	if rt == nil {
		return
	}
	rt.freeMemMu.Lock()
	defer rt.freeMemMu.Unlock()
	if rt.freeMemClosed {
		return
	}
	if rt.freeMemTimer == nil {
		rt.freeMemTimer = time.AfterFunc(memoryReleaseDelay, func() {
			debug.FreeOSMemory()
		})
		return
	}
	rt.freeMemTimer.Reset(memoryReleaseDelay)
}

// AttachManager binds mgr to the runtime and installs library session hooks.
func (rt *Runtime) AttachManager(mgr *library.Manager) {
	if rt == nil || mgr == nil {
		return
	}
	rt.mu.Lock()
	rt.mgr = mgr
	rt.mu.Unlock()

	mgr.SetSessionHooks(library.SessionHooks{
		OnStateChanged: func(libraryUUID string) {
			rt.EmitEvent(EventStateChanged, libraryUUID)
		},
		OnScanBatch: func(batch library.ScanBatchEvent) {
			rt.EmitEvent(EventScanBatch, toScanBatchDTO(batch))
		},
		OnScanCompleted: func(summary library.ScanSummary) {
			rt.LogScanSummary(summary)
			rt.EmitEvent(EventScanCompleted, ToScanSummaryDTOForLocale(summary, rt.Locale()))
			rt.scheduleMemoryRelease()
		},
		OnPrewarmChanged: func(st library.ThumbPrewarmState) {
			rt.EmitEvent(EventPrewarmChanged, ToPrewarmStateDTO(st))
			if !st.Active {
				rt.scheduleMemoryRelease()
			}
		},
		OnThumbhashChanged: func(st library.ThumbhashState) {
			rt.EmitEvent(EventThumbhashProgress, toThumbhashStateDTO(st))
			if !st.Active {
				rt.scheduleMemoryRelease()
			}
		},
		OnThumbhashesUpdated: func(batch library.ThumbhashBatchEvent) {
			rt.EmitEvent(EventThumbhashesUpdated, toThumbhashBatchDTO(batch))
		},
		OnExportProgress: func(progress export.Progress) {
			rt.EmitEvent(EventExportProgress, toExportProgressDTO(progress))
		},
		OnExportCompleted: func(summary export.Summary) {
			rt.logExportSummary(summary)
			rt.EmitEvent(EventExportCompleted, toExportSummaryDTO(summary))
			rt.scheduleMemoryRelease()
		},
	})
}

func (rt *Runtime) touchThumbAsync(sess *library.Session, relPath string, ts time.Time) {
	if rt == nil || sess == nil {
		return
	}
	rt.touchOnce.Do(func() {
		rt.touchCh = make(chan thumbTouchReq, thumbTouchQueueDepth)
		rt.touchWg.Add(1)
		go func() {
			defer rt.touchWg.Done()
			for {
				select {
				case <-rt.touchStop:
					return
				case req := <-rt.touchCh:
					if req.sess != nil && !req.sess.IsClosed() {
						if err := req.sess.TouchThumbFile(req.relPath, req.ts); err != nil && rt.logger != nil {
							rt.logger.Warn("touch thumbnail mtime failed", "rel", req.relPath, "err", err)
						}
					}
				}
			}
		}()
	})
	select {
	case <-rt.touchStop:
	case rt.touchCh <- thumbTouchReq{sess: sess, relPath: relPath, ts: ts}:
	default:
	}
}

// Attach binds the live Wails application and main window to the runtime.
func (rt *Runtime) Attach(app *application.App, win application.Window) {
	rt.mu.Lock()
	rt.picker = nil
	rt.app = app
	rt.win = win
	if app != nil {
		rt.picker = native.NewDirectoryPicker(app, win)
	}
	rt.mu.Unlock()
}

// ApplyWindowAppearance updates native window appearance.
func (rt *Runtime) ApplyWindowAppearance(appearance string) {
	if rt == nil {
		return
	}
	rt.mu.RLock()
	win := rt.win
	rt.mu.RUnlock()

	native.SetWindowAppearance(win, appearance)
}

// SetRunContext stores the Wails service lifecycle context for background calls.
func (rt *Runtime) SetRunContext(ctx context.Context) {
	rt.mu.Lock()
	rt.runCtx = ctx
	rt.mu.Unlock()
}

// SetSystemLocale records the OS preferred language tag detected at desktop launch.
func (rt *Runtime) SetSystemLocale(raw string) {
	if rt == nil {
		return
	}
	rt.mu.Lock()
	rt.systemLocale = strings.TrimSpace(raw)
	rt.mu.Unlock()
}

// Locale returns the resolved desktop UI locale for global preferences and OS language.
func (rt *Runtime) Locale() Locale {
	if rt == nil {
		return LocaleEN
	}
	pref := library.LanguageSystem
	if mgr := rt.Manager(); mgr != nil {
		pref = mgr.GlobalSettings().Language
	}
	rt.mu.RLock()
	sys := rt.systemLocale
	rt.mu.RUnlock()
	return ResolveLocale(pref, sys)
}

func (rt *Runtime) pickerTitle(key string) string {
	return pickerTitleForLocale(rt.Locale(), key)
}

// RefreshApplicationMenu rebuilds and replaces the native application menu for the active locale.
func (rt *Runtime) RefreshApplicationMenu() {
	if rt == nil {
		return
	}
	rt.mu.RLock()
	app := rt.app
	rt.mu.RUnlock()
	if app == nil || app.Menu == nil {
		return
	}
	app.Menu.SetApplicationMenu(BuildApplicationMenu(rt))
}

// SetDiagnostics records app-dir override metadata, log directory, and log cleanup callback.
func (rt *Runtime) SetDiagnostics(source library.AppDirSource, logDir string, closeLog func()) {
	rt.mu.Lock()
	rt.appDirSource = source
	rt.logDir = logDir
	rt.closeLog = closeLog
	rt.mu.Unlock()
}

// Diagnostics returns the recorded app-dir source and log directory.
func (rt *Runtime) Diagnostics() (library.AppDirSource, string) {
	rt.mu.RLock()
	defer rt.mu.RUnlock()
	src := rt.appDirSource
	if src == "" {
		src = library.AppDirSourceDefault
	}
	return src, rt.logDir
}

// Shutdown closes the export preview service and library manager at most once.
func (rt *Runtime) Shutdown() {
	rt.closeOnce.Do(func() {
		rt.freeMemMu.Lock()
		rt.freeMemClosed = true
		if rt.freeMemTimer != nil {
			rt.freeMemTimer.Stop()
			rt.freeMemTimer = nil
		}
		rt.freeMemMu.Unlock()

		close(rt.touchStop)
		rt.touchWg.Wait()

		rt.mu.Lock()
		rt.picker = nil
		mgr := rt.mgr
		closeLog := rt.closeLog
		rt.closeLog = nil
		rt.mu.Unlock()

		if rt.exportPreview != nil {
			rt.exportPreview.Close()
		}
		if mgr != nil {
			ctx, cancel := context.WithTimeout(context.Background(), shutdownWaitTimeout)
			defer cancel()
			if err := mgr.Close(ctx); err != nil {
				rt.logger.Error("close library manager", "err", err)
			}
		}
		if closeLog != nil {
			closeLog()
		}
	})
}

// Manager returns the underlying multi-library manager.
func (rt *Runtime) Manager() *library.Manager {
	if rt == nil {
		return nil
	}
	rt.mu.RLock()
	mgr := rt.mgr
	rt.mu.RUnlock()
	return mgr
}

// ExportPreview returns the runtime's shared export preview cache and logo registry.
func (rt *Runtime) ExportPreview() *ExportPreviewService {
	if rt == nil {
		return nil
	}
	return rt.exportPreview
}

// ActiveSession returns the current active library session or an error if none is open.
func (rt *Runtime) ActiveSession() (*library.Session, error) {
	mgr := rt.Manager()
	if mgr == nil {
		return nil, errNoActiveSession
	}
	sess := mgr.ActiveSession()
	if sess == nil {
		return nil, errNoActiveSession
	}
	return sess, nil
}

// ActiveLibraryUUID returns the UUID of the active library session, or empty when none is open.
func (rt *Runtime) ActiveLibraryUUID() string {
	mgr := rt.Manager()
	if mgr == nil {
		return ""
	}
	if sess := mgr.ActiveSession(); sess != nil {
		return sess.UUID
	}
	return ""
}

// OpContext returns the service lifecycle context, falling back to context.Background.
func (rt *Runtime) OpContext() context.Context {
	rt.mu.RLock()
	ctx := rt.runCtx
	rt.mu.RUnlock()
	if ctx != nil {
		return ctx
	}
	return context.Background()
}

// CallContext merges a per-call context with the service lifecycle context so
// canceling either ends the operation.
func (rt *Runtime) CallContext(callCtx context.Context) (context.Context, context.CancelFunc) {
	rt.mu.RLock()
	runCtx := rt.runCtx
	rt.mu.RUnlock()

	if callCtx == nil {
		if runCtx != nil {
			return runCtx, func() {}
		}
		return context.Background(), func() {}
	}
	if runCtx == nil || callCtx == runCtx {
		return callCtx, func() {}
	}

	merged, cancel := context.WithCancel(callCtx)
	stop := context.AfterFunc(runCtx, cancel)
	return merged, func() {
		stop()
		cancel()
	}
}

// SetPicker injects a directory picker implementation (intended for tests).
func (rt *Runtime) SetPicker(p native.DirectoryPicker) {
	rt.mu.Lock()
	rt.picker = p
	rt.mu.Unlock()
}

// PickDirectory prompts the user to choose a directory via the attached OS picker.
func (rt *Runtime) PickDirectory(ctx context.Context, title string) (string, error) {
	rt.mu.RLock()
	picker := rt.picker
	rt.mu.RUnlock()
	if picker == nil {
		return "", errors.New("application dialog unavailable")
	}
	return picker.Pick(ctx, title)
}

// PickFile prompts the user to choose a single file via the attached OS picker.
func (rt *Runtime) PickFile(ctx context.Context, title string) (string, error) {
	rt.mu.RLock()
	picker := rt.picker
	rt.mu.RUnlock()
	if picker == nil {
		return "", errors.New("application dialog unavailable")
	}
	return picker.PickFile(ctx, title)
}

// OpenDirectory opens an existing directory in the OS file manager.
func (rt *Runtime) OpenDirectory(dir string) error {
	clean := filepath.Clean(strings.TrimSpace(dir))
	if clean == "" || !filepath.IsAbs(clean) {
		return export.ErrInvalidDestination
	}
	info, err := os.Stat(clean)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return library.ErrNotDirectory
	}

	rt.mu.RLock()
	app := rt.app
	rt.mu.RUnlock()
	if app == nil || app.Browser == nil {
		return errors.New("file browser unavailable")
	}
	return app.Browser.OpenFile(clean)
}

// RevealPath opens path in the OS file manager (Finder / Explorer / file manager).
func (rt *Runtime) RevealPath(path string) error {
	clean := filepath.Clean(strings.TrimSpace(path))
	if clean == "" || !filepath.IsAbs(clean) {
		return export.ErrInvalidDestination
	}
	info, err := os.Stat(clean)
	if err != nil {
		return err
	}

	rt.mu.RLock()
	app := rt.app
	rt.mu.RUnlock()
	if app == nil {
		return errors.New("file browser unavailable")
	}
	if app.Env != nil {
		if err := app.Env.OpenFileManager(clean, !info.IsDir()); err == nil {
			return nil
		}
	}
	if info.IsDir() && app.Browser != nil {
		return app.Browser.OpenFile(clean)
	}
	return errors.New("file browser unavailable")
}

// EmitEvent dispatches a named Wails custom event when an application is attached.
func (rt *Runtime) EmitEvent(name string, payload any) {
	rt.mu.RLock()
	app := rt.app
	rt.mu.RUnlock()
	if app == nil || app.Event == nil {
		return
	}
	app.Event.Emit(name, payload)
}

func (rt *Runtime) checkLibrariesExist(entries []library.LibraryEntry, activeDir string) []bool {
	out := make([]bool, len(entries))
	now := time.Now()
	var pending []int

	rt.libExistsMu.Lock()
	for i, entry := range entries {
		if entry.Dir == activeDir {
			out[i] = true
			continue
		}
		if cached, ok := rt.libExists[entry.Dir]; ok && now.Sub(cached.checkedAt) < libStatCacheTTL {
			out[i] = cached.exists
			continue
		}
		pending = append(pending, i)
	}
	rt.libExistsMu.Unlock()

	if len(pending) == 0 {
		return out
	}

	var wg sync.WaitGroup
	for _, idx := range pending {
		dir := entries[idx].Dir
		wg.Add(1)
		go func(i int, d string) {
			defer wg.Done()
			done := make(chan bool, 1)
			go func() {
				info, err := os.Stat(d)
				done <- (err == nil && info.IsDir())
			}()
			var exists bool
			timer := time.NewTimer(libStatTimeout)
			select {
			case exists = <-done:
				timer.Stop()
			case <-timer.C:
				exists = false
			}
			out[i] = exists
			rt.libExistsMu.Lock()
			rt.libExists[d] = libExistsCacheEntry{exists: exists, checkedAt: time.Now()}
			rt.libExistsMu.Unlock()
		}(idx, dir)
	}
	wg.Wait()
	return out
}

// AppState builds the current desktop snapshot from the active library session.
func (rt *Runtime) AppState(ctx context.Context) (AppStateDTO, error) {
	mgr := rt.Manager()
	sess, err := rt.ActiveSession()
	if err != nil || mgr == nil {
		return AppStateDTO{}, errNoActiveSession
	}

	snap, err := sess.CatalogSnapshot(ctx)
	if err != nil {
		return AppStateDTO{}, err
	}

	meta := sess.MetaSnapshot()
	rawLibs := mgr.ListLibraries()
	existsList := rt.checkLibrariesExist(rawLibs, sess.Dir)
	libs := make([]LibraryDTO, 0, len(rawLibs))
	var activeLib LibraryDTO
	for i, entry := range rawLibs {
		isActive := entry.Dir == sess.Dir
		dto := LibraryDTO{
			UUID:       entry.UUID,
			Name:       entry.Name,
			Dir:        entry.Dir,
			LastOpened: unixNanoToMilli(entry.LastOpened),
			Active:     isActive,
			Exists:     existsList[i],
		}
		if isActive {
			dto.Name = meta.Name
			activeLib = dto
		}
		libs = append(libs, dto)
	}
	if activeLib.UUID == "" {
		activeLib = LibraryDTO{
			UUID:   sess.UUID,
			Name:   meta.Name,
			Dir:    sess.Dir,
			Active: true,
			Exists: true,
		}
	}

	scanState := sess.ScanState()
	prewarmState := sess.PrewarmState()
	thumbhashState := sess.ThumbhashStateCached()
	exportState := sess.ExportState()
	supportedFormats := toFormatStrings(sess.SupportedExportFormats())
	defaultExportDir := meta.DefaultExportDir
	if defaultExportDir == "" {
		defaultExportDir = export.DefaultDestinationDir()
	}

	roots := make([]RootDTO, 0, len(snap.Roots))
	for _, row := range snap.Roots {
		isScanning := scanState.Active && (scanState.All || slices.Contains(scanState.RootIDs, row.ID))
		isPrewarming := prewarmState.Active && slices.Contains(prewarmState.RootIDs, row.ID)
		roots = append(roots, RootDTO{
			ID:           row.ID,
			AbsPath:      row.AbsPath,
			Label:        row.Label,
			Status:       row.Status,
			OnlineCount:  row.OnlineCount,
			MissingCount: row.MissingCount,
			LastScanAt:   nullableUnixNanoToMilli(row.LastScanAt),
			Scanning:     isScanning,
			Prewarming:   isPrewarming,
		})
	}

	tags := make([]TagDTO, 0, len(snap.Tags))
	for _, row := range snap.Tags {
		tags = append(tags, TagDTO{
			ID:         row.ID,
			Name:       row.Name,
			AssetCount: row.AssetCount,
		})
	}

	collections := collectionsToDTO(sess.UUID, snap.Collections)

	formats := make([]FormatFacetDTO, 0, len(snap.Formats))
	for _, row := range snap.Formats {
		formats = append(formats, FormatFacetDTO{
			Format: row.Format,
			Count:  row.Count,
		})
	}

	years := make([]YearFacetDTO, 0, len(snap.Years))
	for _, row := range snap.Years {
		years = append(years, YearFacetDTO{
			Year:  row.Year,
			Count: row.Count,
		})
	}

	gs := mgr.GlobalSettings()
	return AppStateDTO{
		ActiveLibrary: activeLib,
		Libraries:     libs,
		Roots:         roots,
		Tags:          tags,
		Collections:   collections,
		Formats:       formats,
		Years:         years,
		TotalOnline:   snap.TotalOnline,
		TotalMissing:  snap.TotalMissing,
		Warnings:      mergeWarnings(mgr.AppWarnings(), sess.Warnings),
		Scanning:      scanState.Active,
		ScanProgress: ScanProgressDTO{
			Active:  scanState.Active,
			Scanned: scanState.Scanned,
			Total:   scanState.Total,
		},
		Prewarm: PrewarmProgressDTO{
			Active:    prewarmState.Active,
			Manual:    prewarmState.Manual,
			Completed: prewarmState.Completed,
			Total:     prewarmState.Total,
		},
		Thumbhash: ThumbhashProgressDTO{
			Active:    thumbhashState.Active,
			Completed: thumbhashState.Completed,
			Total:     thumbhashState.Total,
		},
		Export:                 toExportProgressDTO(exportState),
		SupportedExportFormats: supportedFormats,
		DefaultExportDir:       defaultExportDir,
		Appearance:             string(gs.Appearance),
		Language:               string(gs.Language),
	}, nil
}

func (rt *Runtime) logExportSummary(summary export.Summary) {
	if summary.Canceled || rt.logger == nil || summary.Failed == 0 {
		return
	}
	rt.logger.Warn("export completed with item failures",
		"library_uuid", summary.LibraryUUID,
		"job_id", summary.JobID,
		"failed", summary.Failed,
		"failures", summary.Failures,
	)
}

// LogScanSummary writes detailed scan errors and unreadable-file diagnostics to the runtime logger.
func (rt *Runtime) LogScanSummary(summary library.ScanSummary) {
	if summary.Canceled || rt.logger == nil {
		return
	}
	if len(summary.Errors) > 0 {
		rt.logger.Warn("catalog scan completed with errors",
			"library_uuid", summary.LibraryUUID,
			"error_count", len(summary.Errors),
			"errors", summary.Errors,
		)
	}
	if summary.UnreadableFiles > 0 {
		rt.logger.Warn("catalog scan encountered unreadable files",
			"library_uuid", summary.LibraryUUID,
			"unreadable_count", summary.UnreadableFiles,
			"details", summary.UnreadableDetails,
		)
	}
}

func mergeWarnings(groups ...[]string) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0)
	for _, group := range groups {
		for _, w := range group {
			if w == "" {
				continue
			}
			if _, ok := seen[w]; ok {
				continue
			}
			seen[w] = struct{}{}
			out = append(out, w)
		}
	}
	return out
}
