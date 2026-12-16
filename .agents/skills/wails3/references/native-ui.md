# Native UI, Menus, Dialogs, Tray & Built-in Services

Source: `go doc` (`pkg/application` & `pkg/services/*`) in Wails `v3.1.0`.

## 1. Menus & Roles (`MenuManager`, `Menu`, `MenuItem`, `Role`)

- Create menus with `app.NewMenu()` or `app.Menu.New()` (or `application.NewMenu()` / `application.DefaultApplicationMenu()`).
- Attach global menu via `app.Menu.SetApplicationMenu(menu)` or `app.Menu.Set(menu)`, and per-window menus (Windows/Linux) via `win.SetMenu(menu)`.
- Build items: `menu.Add("Label")`, `menu.AddCheckbox("Checked", true)`, `menu.AddRadio("Choice", false)`, `menu.AddSeparator()`, `menu.AddSubmenu("Sub")`, `menu.AddRole(application.EditMenu)`, `menu.AddSectionHeader("Header")`.
- Configure `MenuItem`: `.OnClick(func(ctx *application.Context) { ... })`, `.SetAccelerator("CmdOrCtrl+S")`, `.SetEnabled(bool)`, `.SetChecked(bool)`, `.SetHidden(bool)`, `.SetTooltip(string)`, `.SetBitmap([]byte)`, `.SetRole(application.Role)`.
- Call `menu.Update()` after mutating menu items at runtime. Call `menu.Destroy()` when discarding dynamic menus.
- Built-in roles (`application.Role`): `AppMenu`, `FileMenu`, `EditMenu`, `ViewMenu`, `WindowMenu`, `ServicesMenu`, `HelpMenu`, `About`, `Quit`, `Hide`, `HideOthers`, `ShowAll`, `UnHide`, `BringAllToFront`, `Undo`, `Redo`, `Cut`, `Copy`, `Paste`, `PasteAndMatchStyle`, `SelectAll`, `Delete`, `CloseWindow`, `Reload`, `ForceReload`, `OpenDevTools`, `ResetZoom`, `ZoomIn`, `ZoomOut`, `ToggleFullscreen`, `Minimise`, `Zoom`, `FullScreen`, `NewFile`, `Open`, `Save`, `SaveAs`, `Revert`, `Print`, `PageLayout`, `Find`, `FindAndReplace`, `FindNext`, `FindPrevious`, `Help`.
- Standard item helpers: `application.NewAppMenu()`, `NewEditMenu()`, `NewFileMenu()`, `NewViewMenu()`, `NewWindowMenu()`, `NewHelpMenu()`, `NewQuitMenuItem()`, `NewAboutMenuItem()`, etc.

## 2. Dialogs (`DialogManager`)

Message dialogs (`Info`, `Warning`, `Error`, `Question`):
```go
dlg := app.Dialog.Question().
	SetTitle("Confirm").
	SetMessage("Save changes?").
	AttachToWindow(win)
saveBtn := dlg.AddButton("Save").OnClick(func() { /* ... */ })
cancelBtn := dlg.AddButton("Cancel")
dlg.SetDefaultButton(saveBtn).SetCancelButton(cancelBtn)
dlg.Show()
```

File dialogs (`OpenFile`, `OpenFileWithOptions`, `SaveFile`, `SaveFileWithOptions`):
```go
path, err := app.Dialog.OpenFile().
	SetTitle("Select Folder").
	CanChooseDirectories(true).
	CanChooseFiles(false).
	AttachToWindow(win).
	PromptForSingleSelection()
```
- Multi-select: `PromptForMultipleSelection() ([]string, error)`.
- Save file: `app.Dialog.SaveFile().SetFilename("export.png").AddFilter("PNG", "*.png").PromptForSingleSelection()`.
- Note: `PromptForSingleSelection` returns an empty string if called before `app.Run()` has started an application loop.

## 3. System Tray, Context Menus, Clipboard & Environment

- **System Tray (`app.SystemTray.New()`):** `SetIcon([]byte)`, `SetDarkModeIcon([]byte)`, `SetTemplateIcon([]byte)`, `SetLabel(string)`, `SetTooltip(string)`, `SetMenu(*Menu)`, `AttachWindow(Window)` (auto-positions & toggles popup window with `WindowOffset(int)` / `WindowDebounce(time.Duration)`), `OnClick`/`OnDoubleClick`/`OnRightClick`/`OnRightDoubleClick`/`OnMouseEnter`/`OnMouseLeave`, `ShowMenu()`, `OpenMenu()`, `Show()`, `Hide()`, `Destroy()`.
- **Context Menus (`app.ContextMenu`):** `cm := app.ContextMenu.New()`, populate with `Menu` methods, register via `app.ContextMenu.Add("my-menu", cm)`, trigger from CSS (`--custom-contextmenu: my-menu; --custom-contextmenu-data: ...`) or `win.OpenContextMenu(&application.ContextMenuData{...})`. Read clicked item/data inside `OnClick(func(ctx *application.Context))` via `ctx.ClickedMenuItem()`, `ctx.ContextMenuData()`, `ctx.IsChecked()`.
- **Clipboard (`app.Clipboard`):** `SetText(string) bool`, `Text() (string, bool)`.
- **Browser & File Manager (`app.Browser`, `app.Env`):** `app.Browser.OpenURL(url)`, `app.Browser.OpenFile(path)`, `app.Env.OpenFileManager(path, selectFile)`, `app.Env.IsDarkMode()`, `app.Env.GetAccentColor()`, `app.Env.Info()`.

## 4. Key Bindings, Global Shortcuts, Single Instance & Autostart

- **Window / App Key Bindings (`KeyBindingManager` / `Options.KeyBindings`):** `app.KeyBinding.Add("CmdOrCtrl+K", func(w application.Window) { ... })`, `Remove(...)`, `GetAll()`. Fires when an app window has focus.
- **Global Shortcuts (`app.GlobalShortcut`):** `Register(accelerator, func()) error`, `Unregister(accelerator)`, `UnregisterAll()`, `IsRegistered(accelerator)`. Uses Carbon on macOS (`purego` supported) and XGrabKey (`libX11.so.6`) or Wayland portal on Linux.
- **Single Instance (`Options.SingleInstance`):** Provide `UniqueID` (e.g. `"com.example.myapp"`) and `OnSecondInstanceLaunch func(SecondInstanceData)` to forward args/URLs/data to the running instance.
- **Autostart (`app.Autostart`):** `Enable()`, `EnableWithOptions(AutostartOptions)`, `Disable()`, `IsEnabled()`, `Status()`.

## 5. Built-in `pkg/services/*` Packages (`purego` Status)

All six built-in services under `github.com/wailsapp/wails/v3/pkg/services/` compile cleanly under `CGO_ENABLED=0 -tags purego`:

| Package | Service | `purego` Notes |
| --- | --- | --- |
| `pkg/services/kvstore` | `kvstore.New()` / `NewWithConfig` | Pure Go file-backed key-value store. |
| `pkg/services/fileserver` | `fileserver.New()` / `NewWithConfig` | Pure Go `http.Handler` service (`Configure`). |
| `pkg/services/log` | `log` (`Config`, `Level`) | Pure Go `slog` logging service. |
| `pkg/services/sqlite` | `sqlite` (`Config`, `SQLiteService`) | Uses `modernc.org/sqlite` (pure Go, no cgo). |
| `pkg/services/dock` | `dock.New()` / `NewWithOptions` | Has `dock_darwin_purego.go` for macOS badges (`BadgeOptions` ignored on macOS). |
| `pkg/services/notifications` | `notifications` | Has `notifications_darwin_purego.go` (note `go vet` prints 4 benign `unsafeptr` notices in that dependency file if vetted directly). macOS requires a bundled & signed `.app`. |

## 6. Pitfalls

- On Linux, menu accelerators are app-wide (GTK4 binds to `app.*` actions, GTK3 shares one accelerator group), so duplicate shortcuts across two windows' menus conflict.
- `app.Dialog.OpenFile()` blocks the caller while presenting the modal/sheet; run long post-dialog work asynchronously if needed rather than assuming non-blocking callback semantics.
- Setting `WebviewWindowOptions.DefaultContextMenuDisabled: true` disables the browser default context menu, or override via CSS `--default-contextmenu: hide | show | auto`.
