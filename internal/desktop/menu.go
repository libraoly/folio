package desktop

import (
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func buildApplicationMenu(rt *Runtime) *application.Menu {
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

	if runtime.GOOS == "darwin" {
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
		appMenu.AddSeparator()
		appMenu.AddRole(application.Hide)
		appMenu.AddRole(application.HideOthers)
		appMenu.AddRole(application.UnHide)
		appMenu.AddSeparator()
		appMenu.AddRole(application.Quit)

		menu.AddRole(application.FileMenu)
		menu.AddRole(application.EditMenu)
		menu.AddRole(application.ViewMenu)
		menu.AddRole(application.WindowMenu)
		menu.AddRole(application.HelpMenu)
		return menu
	}

	fileMenu := menu.AddSubmenu(labels.fileMenu)
	fileMenu.Add(labels.settings).SetAccelerator("CmdOrCtrl+,").OnClick(func(_ *application.Context) {
		emitOpenSettings("")
	})
	fileMenu.AddSeparator()
	fileMenu.AddRole(application.CloseWindow)

	menu.AddRole(application.EditMenu)
	menu.AddRole(application.ViewMenu)
	menu.AddRole(application.WindowMenu)

	helpMenu := menu.AddSubmenu(labels.helpMenu)
	helpMenu.Add(labels.aboutFolio).OnClick(func(_ *application.Context) {
		emitOpenSettings("about")
	})

	return menu
}
