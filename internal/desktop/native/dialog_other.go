//go:build !darwin

package native

import (
	"context"
	"errors"

	"github.com/wailsapp/wails/v3/pkg/application"
)

type directoryPicker struct {
	app    *application.App
	window application.Window
}

// NewDirectoryPicker creates a directory picker backed by Wails's standard file dialog.
func NewDirectoryPicker(app *application.App, win application.Window) DirectoryPicker {
	return &directoryPicker{
		app:    app,
		window: win,
	}
}

func (p *directoryPicker) AttachLifecycle() {}

func (p *directoryPicker) Invalidate() {}

func (p *directoryPicker) Pick(ctx context.Context, title string) (string, error) {
	return p.pickPath(ctx, title, false)
}

func (p *directoryPicker) PickFile(ctx context.Context, title string) (string, error) {
	return p.pickPath(ctx, title, true)
}

func (p *directoryPicker) pickPath(ctx context.Context, title string, chooseFiles bool) (string, error) {
	if p == nil || p.app == nil {
		return "", errors.New("application dialog unavailable")
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	dlg := p.app.Dialog.OpenFile().
		SetTitle(title).
		SetMessage(title).
		CanChooseDirectories(!chooseFiles).
		CanChooseFiles(chooseFiles).
		CanCreateDirectories(!chooseFiles)
	win := p.window
	if win == nil {
		win = p.app.Window.Current()
	}
	if win != nil {
		dlg.AttachToWindow(win)
	}
	return dlg.PromptForSingleSelection()
}

func (p *directoryPicker) Close() {}
