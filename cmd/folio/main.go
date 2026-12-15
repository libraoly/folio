package main

import (
	"context"
	"flag"
	"log"
	"log/slog"
	"os"

	"folio/frontend"
	"folio/internal/library"
	"folio/internal/media"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	registerMacAccentColorDefault()

	dataDirFlag := flag.String("data-dir", "", "override Folio application data directory")
	flag.Parse()

	appDir, err := library.ResolveAppDir(*dataDirFlag)
	if err != nil {
		return err
	}

	ctx := context.Background()
	backend := media.NewBackend()
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		return err
	}

	svc := NewFolioService(mgr)
	logger := slog.New(slog.NewTextHandler(os.Stderr, nil))

	app := application.New(application.Options{
		Name:   "Folio",
		Logger: logger,
		Services: []application.Service{
			application.NewService(svc),
		},
		Assets: application.AssetOptions{
			Handler:    application.AssetFileServerFS(frontend.FS()),
			Middleware: newThumbMiddleware(mgr, logger),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
		OnShutdown: func() {
			svc.closePicker()
			shutdownCtx, cancel := context.WithTimeout(context.Background(), shutdownWaitTimeout)
			defer cancel()
			if closeErr := mgr.Close(shutdownCtx); closeErr != nil {
				logger.Error("close library manager", "err", closeErr)
			}
		},
	})

	win := app.Window.NewWithOptions(mainWindowOptions())
	svc.setApp(app, win)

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
