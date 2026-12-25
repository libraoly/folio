package desktop

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"log/slog"
	"os"
	"path/filepath"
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
	native.RegisterAccentColorDefault()

	appDir, err := library.ResolveAppDir(cfg.DataDir)
	if err != nil {
		return err
	}

	ctx := context.Background()
	backend := media.NewBackend()
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		return err
	}

	logger := slog.New(slog.NewTextHandler(os.Stderr, nil))
	rt := NewRuntime(mgr, logger)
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
		},
		Assets: application.AssetOptions{
			Handler:    application.AssetFileServerFS(frontend.FS()),
			Middleware: newAssetMiddleware(mgr, rt.ExportPreview(), logger),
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

	win := app.Window.NewWithOptions(mainWindowOptions())
	mainWinMu.Lock()
	mainWin = win
	mainWinMu.Unlock()
	rt.Attach(app, win)

	return app.Run()
}

func mainWindowOptions() application.WebviewWindowOptions {
	titleBar := application.MacTitleBarHiddenInset
	titleBar.ToolbarStyle = application.MacToolbarStyleUnifiedCompact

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
		BackgroundColour: application.NewRGB(17, 17, 17),
		URL:              "/",
	}
}
