package desktop

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"math"
	"path/filepath"
	"runtime/debug"
	"sync"

	"folio/frontend"
	"folio/internal/desktop/native"
	"folio/internal/library"
	"folio/internal/media"

	"github.com/wailsapp/wails/v3/pkg/application"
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
		debug.SetMemoryLimit(1536 << 20)
	}
	native.RegisterAccentColorDefault()

	appDir, appDirSource, err := library.ResolveAppDirWithSource(cfg.DataDir)
	if err != nil {
		return err
	}

	logger, logDir, closeLog := OpenAppLogger(appDir)

	ctx := context.Background()
	backend := media.NewBackend()
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		closeLog()
		return err
	}

	rt := NewRuntime(mgr, logger)
	rt.SetSystemLocale(native.SystemPreferredLanguage())
	rt.SetDiagnostics(appDirSource, logDir, closeLog)
	defer rt.Shutdown()

	var mainWinMu sync.RWMutex
	var mainWin application.Window

	sum := sha256.Sum256([]byte(filepath.Clean(appDir)))
	uniqueID := "com.uyloal.folio.d" + hex.EncodeToString(sum[:6])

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
			Handler:    application.AssetFileServerFS(frontend.FS()),
			Middleware: NewAssetMiddleware(mgr, rt.ExportPreview(), logger),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
		Linux: application.LinuxOptions{
			ApplicationID: "com.uyloal.folio",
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
		OnShutdown: rt.Shutdown,
	})

	app.Menu.SetApplicationMenu(buildApplicationMenu(rt))

	startDark := resolveStartupDarkMode(mgr.GlobalSettings().Appearance)
	win := app.Window.NewWithOptions(MainWindowOptionsForTheme(startDark))
	mainWinMu.Lock()
	mainWin = win
	mainWinMu.Unlock()
	rt.Attach(app, win)

	return app.Run()
}

func resolveStartupDarkMode(pref library.AppearancePreference) bool {
	switch pref {
	case library.AppearanceLight:
		return false
	case library.AppearanceDark:
		return true
	default:
		return native.IsSystemDarkMode()
	}
}

// MainWindowOptions returns the default dark-mode Wails window configuration.
func MainWindowOptions() application.WebviewWindowOptions {
	return MainWindowOptionsForTheme(true)
}

// MainWindowOptionsForTheme returns Wails window configuration matching dark or light startup theme.
func MainWindowOptionsForTheme(dark bool) application.WebviewWindowOptions {
	titleBar := application.MacTitleBarHiddenInset
	titleBar.ToolbarStyle = application.MacToolbarStyleUnifiedCompact

	bg := application.NewRGB(17, 17, 17)
	if !dark {
		bg = application.NewRGB(245, 245, 245)
	}

	return application.WebviewWindowOptions{
		Title:     "Folio",
		Width:     1280,
		Height:    820,
		MinWidth:  760,
		MinHeight: 540,
		Mac: application.MacWindow{
			Backdrop: application.MacBackdropNormal,
			TitleBar: titleBar,
		},
		BackgroundColour: bg,
		URL:              "/",
	}
}
