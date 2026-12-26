package desktop

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"folio/internal/desktop/native"
	"folio/internal/export"
	"folio/internal/library"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const shutdownWaitTimeout = 10 * time.Second

var errNoActiveSession = errors.New("no active library session")

// Runtime coordinates shared library manager state, Wails event emission,
// native directory picking, and idempotent shutdown across desktop services.
type Runtime struct {
	mgr           *library.Manager
	logger        *slog.Logger
	exportPreview *ExportPreviewService

	mu           sync.RWMutex
	app          *application.App
	picker       native.DirectoryPicker
	runCtx       context.Context
	appDirSource library.AppDirSource
	logDir       string
	closeLog     func()
	systemLocale string
	closeOnce    sync.Once
}

// NewRuntime creates a desktop runtime wired to mgr and installs session hooks.
func NewRuntime(mgr *library.Manager, logger *slog.Logger) *Runtime {
	if logger == nil {
		logger = slog.Default()
	}
	rt := &Runtime{
		mgr:           mgr,
		logger:        logger,
		exportPreview: newExportPreviewService(),
	}
	if mgr != nil {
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
			},
			OnPrewarmChanged: func(st library.ThumbPrewarmState) {
				rt.EmitEvent(EventPrewarmChanged, ToPrewarmStateDTO(st))
			},
			OnThumbhashChanged: func(st library.ThumbhashState) {
				rt.EmitEvent(EventThumbhashProgress, toThumbhashStateDTO(st))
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
			},
		})
	}
	return rt
}

// Attach binds the live Wails application and main window to the runtime.
func (rt *Runtime) Attach(app *application.App, win application.Window) {
	rt.mu.Lock()
	oldPicker := rt.picker
	rt.picker = nil
	rt.app = app
	var nextPicker native.DirectoryPicker
	if app != nil {
		nextPicker = native.NewDirectoryPicker(app, win)
		rt.picker = nextPicker
	}
	rt.mu.Unlock()

	if oldPicker != nil {
		oldPicker.Close()
	}
	if nextPicker != nil {
		nextPicker.AttachLifecycle()
	}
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
	if rt.mgr != nil {
		pref = rt.mgr.GlobalSettings().Language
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
	app.Menu.SetApplicationMenu(buildApplicationMenu(rt))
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

// Shutdown closes the native directory picker and library manager at most once.
func (rt *Runtime) Shutdown() {
	rt.closeOnce.Do(func() {
		rt.mu.Lock()
		picker := rt.picker
		rt.picker = nil
		closeLog := rt.closeLog
		rt.closeLog = nil
		rt.mu.Unlock()

		if picker != nil {
			picker.Close()
		}
		if rt.mgr != nil {
			ctx, cancel := context.WithTimeout(context.Background(), shutdownWaitTimeout)
			defer cancel()
			if err := rt.mgr.Close(ctx); err != nil {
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
	return rt.mgr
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
	if rt.mgr == nil {
		return nil, errNoActiveSession
	}
	sess := rt.mgr.ActiveSession()
	if sess == nil {
		return nil, errNoActiveSession
	}
	return sess, nil
}

// ActiveLibraryUUID returns the UUID of the active library session, or empty when none is open.
func (rt *Runtime) ActiveLibraryUUID() string {
	if rt.mgr == nil {
		return ""
	}
	if sess := rt.mgr.ActiveSession(); sess != nil {
		return sess.MetaSnapshot().UUID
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

// AppState builds the current desktop snapshot from the active library session.
func (rt *Runtime) AppState(ctx context.Context) (AppStateDTO, error) {
	sess, err := rt.ActiveSession()
	if err != nil {
		return AppStateDTO{}, err
	}

	snap, err := sess.CatalogSnapshot(ctx)
	if err != nil {
		return AppStateDTO{}, err
	}

	meta := sess.MetaSnapshot()
	rawLibs := rt.mgr.ListLibraries()
	libs := make([]LibraryDTO, 0, len(rawLibs))
	var activeLib LibraryDTO
	for _, entry := range rawLibs {
		isActive := entry.Dir == sess.Dir
		exists := isActive
		if !exists {
			if info, statErr := os.Stat(entry.Dir); statErr == nil && info.IsDir() {
				exists = true
			}
		}
		dto := LibraryDTO{
			UUID:       entry.UUID,
			Name:       entry.Name,
			Dir:        entry.Dir,
			LastOpened: unixNanoToMilli(entry.LastOpened),
			Active:     isActive,
			Exists:     exists,
		}
		if isActive {
			dto.Name = meta.Name
			activeLib = dto
		}
		libs = append(libs, dto)
	}
	if activeLib.UUID == "" {
		activeLib = LibraryDTO{
			UUID:   meta.UUID,
			Name:   meta.Name,
			Dir:    sess.Dir,
			Active: true,
			Exists: true,
		}
	}

	scanState := sess.ScanState()
	prewarmState := sess.PrewarmState()
	thumbhashState := sess.ThumbhashState()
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

	collections := collectionsToDTO(meta.UUID, snap.Collections)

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

	gs := rt.mgr.GlobalSettings()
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
		Warnings:      mergeWarnings(rt.mgr.AppWarnings(), sess.Warnings),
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
