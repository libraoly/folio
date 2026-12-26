package desktop

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"log/slog"
	"math"
	"path/filepath"
	"runtime/debug"
	"sync"
	"time"

	"folio/frontend"
	"folio/internal/desktop/native"
	"folio/internal/library"
	"folio/internal/media"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// Config specifies startup parameters for the desktop application shell.
type Config struct {
	DataDir string
}

// Run initializes the Folio library manager, binds Wails services, opens the
// main window, and executes the desktop event loop.
func Run(cfg Config) error {
	// Keep a soft Go heap target when GOMEMLIMIT is unset so decode/export spikes reclaim promptly.
	if debug.SetMemoryLimit(-1) == math.MaxInt64 {
		debug.SetMemoryLimit(768 << 20)
	}

	appDir, appDirSource, err := library.ResolveAppDirWithSource(cfg.DataDir)
	if err != nil {
		return err
	}

	// Resolve OS theme/locale early and read WindowState from the already-loaded
	// manager before creating the window.
	sysDark, sysLocale := native.InitStartupAppearanceAndLocale()

	logWriter := NewSwitchableLogWriter()
	logger := slog.New(slog.NewTextHandler(logWriter, nil))

	rt := NewRuntime(nil, logger)
	rt.SetSystemLocale(sysLocale)
	defer rt.Shutdown()

	var mainWinMu sync.RWMutex
	var mainWin application.Window

	sum := sha256.Sum256([]byte(filepath.Clean(appDir)))
	uniqueID := "com.libraoly.folio.d" + hex.EncodeToString(sum[:6])

	app := application.New(application.Options{
		Name:   "Folio",
		Logger: logger,
		Services: []application.Service{
			application.NewService(NewLibraryService(rt)),
			application.NewService(NewRootService(rt)),
			application.NewService(NewAssetService(rt)),
			application.NewService(NewTagService(rt)),
			application.NewService(NewCollectionService(rt)),
			application.NewService(NewExportService(rt)),
			application.NewService(NewSettingsService(rt)),
		},
		Assets: application.AssetOptions{
			Handler:        application.AssetFileServerFS(frontend.FS()),
			Middleware:     NewRuntimeAssetMiddleware(rt, logger),
			DisableLogging: true,
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
		Linux: application.LinuxOptions{
			ApplicationID: "com.libraoly.folio",
		},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: uniqueID,
			OnSecondInstanceLaunch: func(_ application.SecondInstanceData) {
				mainWinMu.RLock()
				w := mainWin
				mainWinMu.RUnlock()
				if w != nil {
					w.UnMinimise()
					w.Show()
					w.Focus()
				}
			},
		},
		PanicHandler: func(details *application.PanicDetails) {
			if details != nil {
				logger.Error("unhandled desktop panic", "error", details.Error, "stack", details.StackTrace)
			}
		},
		OnShutdown: rt.Shutdown,
	})

	fileLogWriter, logDir, closeLog := OpenAppLoggerWithWriter(appDir)
	logWriter.SetTarget(fileLogWriter)
	rt.SetDiagnostics(appDirSource, logDir, closeLog)

	ctx := context.Background()
	backend := media.NewBackend()
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(backend),
		library.WithStartupResumeDelay(1500*time.Millisecond),
	)
	if err != nil {
		logger.Error("initialize library manager failed", "err", err)
		return err
	}
	rt.AttachManager(mgr)

	app.Menu.SetApplicationMenu(BuildApplicationMenu(rt))

	pref := mgr.GlobalSettings().Appearance
	winOpts := MainWindowOptionsForAppearance(pref, sysDark)
	ApplyWindowState(&winOpts, mgr.WindowState())
	win := app.Window.NewWithOptions(winOpts)
	mainWinMu.Lock()
	mainWin = win
	mainWinMu.Unlock()
	rt.Attach(app, win)
	bindMainWindowEvents(win, mgr, rt, winOpts)

	return app.Run()
}

const (
	windowMinWidth       = 760
	windowMinHeight      = 540
	windowMaxDimension   = 8192
	windowPosMin         = -4000
	windowPosMax         = 16000
	windowSaveDebounceMS = 400
)

// ApplyWindowState restores saved window dimensions, screen coordinates, and maximized
// state onto opts while enforcing minimum and sane coordinate bounds.
func ApplyWindowState(opts *application.WebviewWindowOptions, ws *library.WindowState) {
	if opts == nil || ws == nil {
		return
	}
	if ws.Width >= windowMinWidth && ws.Height >= windowMinHeight {
		opts.Width = min(ws.Width, windowMaxDimension)
		opts.Height = min(ws.Height, windowMaxDimension)
	}
	if ws.HasPos && ws.X >= windowPosMin && ws.X <= windowPosMax && ws.Y >= windowPosMin && ws.Y <= windowPosMax {
		opts.InitialPosition = application.WindowXY
		opts.X = ws.X
		opts.Y = ws.Y
	}
	if ws.Maximized {
		opts.StartState = application.WindowStateMaximised
	}
}

func bindMainWindowEvents(
	win application.Window,
	mgr *library.Manager,
	rt *Runtime,
	initialOpts application.WebviewWindowOptions,
) {
	if win == nil {
		return
	}

	var mu sync.Mutex
	normalW := initialOpts.Width
	normalH := initialOpts.Height
	normalX := initialOpts.X
	normalY := initialOpts.Y
	hasPos := initialOpts.InitialPosition == application.WindowXY
	if saved := mgr.WindowState(); saved != nil {
		if saved.Width >= windowMinWidth && saved.Height >= windowMinHeight {
			normalW = min(saved.Width, windowMaxDimension)
			normalH = min(saved.Height, windowMaxDimension)
		}
		if saved.HasPos {
			normalX = saved.X
			normalY = saved.Y
			hasPos = true
		}
	}
	var saveTimer *time.Timer
	closing := false

	snapshotState := func() library.WindowState {
		maximised := win.IsMaximised()
		if !maximised {
			if w, h := win.Size(); w >= windowMinWidth && h >= windowMinHeight {
				normalW = min(w, windowMaxDimension)
				normalH = min(h, windowMaxDimension)
			}
			x, y := win.Position()
			if x >= windowPosMin && x <= windowPosMax && y >= windowPosMin && y <= windowPosMax {
				normalX = x
				normalY = y
				hasPos = true
			}
		}
		return library.WindowState{
			Width:     normalW,
			Height:    normalH,
			X:         normalX,
			Y:         normalY,
			HasPos:    hasPos,
			Maximized: maximised,
		}
	}

	scheduleSave := func() {
		mu.Lock()
		if closing {
			mu.Unlock()
			return
		}
		ws := snapshotState()
		if saveTimer != nil {
			saveTimer.Stop()
		}
		saveTimer = time.AfterFunc(windowSaveDebounceMS*time.Millisecond, func() {
			mu.Lock()
			isClosing := closing
			mu.Unlock()
			if isClosing {
				return
			}
			if err := mgr.UpdateWindowState(ws); err != nil && rt != nil && rt.logger != nil {
				rt.logger.Warn("save window state failed", "err", err)
			}
		})
		mu.Unlock()
	}

	win.OnWindowEvent(events.Common.WindowDidResize, func(_ *application.WindowEvent) {
		scheduleSave()
	})
	win.OnWindowEvent(events.Common.WindowDidMove, func(_ *application.WindowEvent) {
		scheduleSave()
	})
	win.OnWindowEvent(events.Common.WindowClosing, func(_ *application.WindowEvent) {
		mu.Lock()
		closing = true
		if saveTimer != nil {
			saveTimer.Stop()
			saveTimer = nil
		}
		ws := snapshotState()
		mu.Unlock()
		if err := mgr.UpdateWindowState(ws); err != nil && rt != nil && rt.logger != nil {
			rt.logger.Warn("save window state failed", "err", err)
		}
	})
	win.OnWindowEvent(events.Common.WindowFilesDropped, func(e *application.WindowEvent) {
		if e == nil || e.Context() == nil {
			return
		}
		files := e.Context().DroppedFiles()
		if len(files) == 0 {
			return
		}
		rt.EmitEvent(EventFilesDropped, files)
	})
}

func resolveStartupDarkModeWithSystem(pref library.AppearancePreference, sysDark bool) bool {
	switch pref {
	case library.AppearanceLight:
		return false
	case library.AppearanceDark:
		return true
	default:
		return sysDark
	}
}

// MainWindowOptions returns the default dark-mode Wails window configuration.
func MainWindowOptions() application.WebviewWindowOptions {
	return MainWindowOptionsForTheme(true)
}

// MainWindowOptionsForTheme returns Wails window configuration matching dark or light startup theme.
func MainWindowOptionsForTheme(dark bool) application.WebviewWindowOptions {
	if dark {
		return MainWindowOptionsForAppearance(library.AppearanceDark, true)
	}
	return MainWindowOptionsForAppearance(library.AppearanceLight, false)
}

// MainWindowOptionsForAppearance returns Wails window configuration matching explicit or system appearance.
func MainWindowOptionsForAppearance(pref library.AppearancePreference, sysDark bool) application.WebviewWindowOptions {
	titleBar := application.MacTitleBarHiddenInset
	titleBar.ToolbarStyle = application.MacToolbarStyleUnifiedCompact

	dark := resolveStartupDarkModeWithSystem(pref, sysDark)
	bg := application.NewRGB(17, 17, 17)
	if !dark {
		bg = application.NewRGB(245, 245, 245)
	}

	macAppearance := application.DefaultAppearance
	switch pref {
	case library.AppearanceLight:
		macAppearance = application.NSAppearanceNameAqua
	case library.AppearanceDark:
		macAppearance = application.NSAppearanceNameDarkAqua
	}

	return application.WebviewWindowOptions{
		Title:                      "Folio",
		Width:                      1280,
		Height:                     820,
		MinWidth:                   760,
		MinHeight:                  540,
		EnableFileDrop:             true,
		DefaultContextMenuDisabled: true,
		UseApplicationMenu:         true,
		Mac: application.MacWindow{
			Appearance:                   macAppearance,
			Backdrop:                     application.MacBackdropNormal,
			TitleBar:                     titleBar,
			DisableEscapeExitsFullscreen: true,
		},
		BackgroundColour: bg,
		URL:              "/",
	}
}
