package desktop

import (
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// BuildApplicationMenu constructs the native OS menu bar localized to rt's active locale.
func BuildApplicationMenu(rt *Runtime) *application.Menu {
	menu := application.NewMenu()
	labels := menuLabelsForLocale(LocaleEN)
	if rt != nil {
		labels = menuLabelsForLocale(rt.Locale())
	}

	emitOpenSettings := func(section string) {
		if rt != nil {
			rt.EmitEvent(EventOpenSettings, section)
		}
	}
	emitMenuAction := func(action string) {
		if rt != nil {
			rt.EmitEvent(EventMenuAction, action)
		}
	}

	isMac := runtime.GOOS == "darwin"
	if isMac {
		appMenu := menu.AddSubmenu("Folio")
		appMenu.Add(labels.aboutFolio).OnClick(func(_ *application.Context) {
			emitOpenSettings("about")
		})
		appMenu.AddSeparator()
		appMenu.Add(labels.settings).SetAccelerator("CmdOrCtrl+,").OnClick(func(_ *application.Context) {
			emitOpenSettings("")
		})
		appMenu.AddSeparator()
		appMenu.AddRole(application.ServicesMenu)
		if application.Get() != nil {
			appMenu.AddSeparator()
			appMenu.AddRole(application.Hide)
			appMenu.AddRole(application.HideOthers)
			appMenu.AddRole(application.UnHide)
			appMenu.AddSeparator()
			appMenu.AddRole(application.Quit)
		}
	}

	fileMenu := menu.AddSubmenu(labels.fileMenu)
	fileMenu.Add(labels.addRoot).OnClick(func(_ *application.Context) {
		emitMenuAction("add-root")
	})
	fileMenu.Add(labels.createLibrary).OnClick(func(_ *application.Context) {
		emitMenuAction("create-library")
	})
	fileMenu.Add(labels.openLibrary).OnClick(func(_ *application.Context) {
		emitMenuAction("open-library")
	})
	fileMenu.AddSeparator()
	fileMenu.Add(labels.exportPhotos).SetAccelerator("CmdOrCtrl+Shift+E").OnClick(func(_ *application.Context) {
		emitMenuAction("open-export")
	})
	if !isMac {
		fileMenu.AddSeparator()
		fileMenu.Add(labels.settings).SetAccelerator("CmdOrCtrl+,").OnClick(func(_ *application.Context) {
			emitOpenSettings("")
		})
	}
	fileMenu.AddSeparator()
	fileMenu.AddRole(application.CloseWindow)

	editMenu := menu.AddSubmenu(labels.editMenu)
	editMenu.AddRole(application.Undo)
	editMenu.AddRole(application.Redo)
	editMenu.AddSeparator()
	editMenu.AddRole(application.Cut)
	editMenu.AddRole(application.Copy)
	editMenu.AddRole(application.Paste)
	editMenu.AddRole(application.SelectAll)

	viewMenu := menu.AddSubmenu(labels.viewMenu)
	viewMenu.Add(labels.commandPalette).SetAccelerator("CmdOrCtrl+K").OnClick(func(_ *application.Context) {
		emitMenuAction("open-command-palette")
	})
	viewMenu.Add(labels.toggleSidebar).SetAccelerator("CmdOrCtrl+\\").OnClick(func(_ *application.Context) {
		emitMenuAction("toggle-sidebar")
	})
	viewMenu.Add(labels.toggleInspect).SetAccelerator("CmdOrCtrl+I").OnClick(func(_ *application.Context) {
		emitMenuAction("toggle-inspector")
	})
	viewMenu.AddSeparator()
	viewMenu.AddRole(application.ToggleFullscreen)

	menu.AddRole(application.WindowMenu)

	helpMenu := menu.AddSubmenu(labels.helpMenu)
	helpMenu.Add(labels.shortcuts).SetAccelerator("CmdOrCtrl+/").OnClick(func(_ *application.Context) {
		emitMenuAction("open-shortcuts")
	})
	helpMenu.Add(labels.openLogs).OnClick(func(_ *application.Context) {
		emitMenuAction("open-logs")
	})
	if !isMac {
		helpMenu.AddSeparator()
		helpMenu.Add(labels.aboutFolio).OnClick(func(_ *application.Context) {
			emitOpenSettings("about")
		})
	}

	return menu
}
