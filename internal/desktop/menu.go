package desktop

import (
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func buildApplicationMenu(rt *Runtime) *application.Menu {
	menu := application.NewMenu()

	emitOpenSettings := func(section string) {
		if rt != nil {
			rt.EmitEvent(EventOpenSettings, section)
		}
	}

	if runtime.GOOS == "darwin" {
		appMenu := menu.AddSubmenu("Folio")
		appMenu.Add("About Folio").OnClick(func(_ *application.Context) {
			emitOpenSettings("about")
		})
		appMenu.AddSeparator()
		appMenu.Add("Settings…").SetAccelerator("CmdOrCtrl+,").OnClick(func(_ *application.Context) {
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

	fileMenu := menu.AddSubmenu("File")
	fileMenu.Add("Settings…").SetAccelerator("CmdOrCtrl+,").OnClick(func(_ *application.Context) {
		emitOpenSettings("")
	})
	fileMenu.AddSeparator()
	fileMenu.AddRole(application.CloseWindow)

	menu.AddRole(application.EditMenu)
	menu.AddRole(application.ViewMenu)
	menu.AddRole(application.WindowMenu)

	helpMenu := menu.AddSubmenu("Help")
	helpMenu.Add("About Folio").OnClick(func(_ *application.Context) {
		emitOpenSettings("about")
	})

	return menu
}
