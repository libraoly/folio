# App Lifecycle, Windows & Screens

Source: `CGO_ENABLED=0 GOFLAGS=-tags=purego go doc github.com/wailsapp/wails/v3/pkg/application`

## Table of Contents

- [1. `application.Options` & `App`](#1-applicationoptions--app)
- [2. `WindowManager` & `WebviewWindowOptions`](#2-windowmanager--webviewwindowoptions)
- [3. `Window` Interface & Main-Thread Safety](#3-window-interface--main-thread-safety)
- [4. Platform Options (`Mac`, `Linux`, `Windows`)](#4-platform-options-mac-linux-windows)
- [5. Frameless Windows, Draggable Regions & File Drops](#5-frameless-windows-draggable-regions--file-drops)
- [6. `Screen` & `ScreenManager`](#6-screen--screenmanager)
- [7. Pitfalls](#7-pitfalls)

---

## 1. `application.Options` & `App`

Create the singleton with `application.New(opts)` and retrieve it anywhere later with `application.Get()`.

Key `application.Options` fields:
- `Name string`, `Description string`, `Icon []byte`
- `Services []Service`
- `MarshalError func(error) []byte` — global error JSON marshaler for bound service errors (service-level `ServiceOptions.MarshalError` takes precedence when returning non-nil)
- `BindAliases map[uint32]uint32` — maps alias method IDs to generated IDs
- `Logger *slog.Logger`, `LogLevel slog.Level`
- `Assets AssetOptions`
- `Flags map[string]any` — exposed to frontend via `Flags` runtime module
- `PanicHandler func(*PanicDetails)`
- `DisableDefaultSignalHandler bool`
- `KeyBindings map[string]func(window Window)`
- `OnShutdown func()` — runs before `ServiceShutdown`
- `PostShutdown func()` — runs after shutdown finishes
- `ShouldQuit func() bool` — return `false` to cancel quit
- `RawMessageHandler func(window Window, message string, originInfo *OriginInfo)`
- `WarningHandler func(string)`, `ErrorHandler func(err error)`
- `FileAssociations []string` — extensions with leading dot (e.g. `".txt"`)
- `SingleInstance *SingleInstanceOptions`
- `Transport Transport` — overrides default HTTP IPC transport
- `Mac MacOptions`, `Windows WindowsOptions`, `Linux LinuxOptions`, `IOS IOSOptions`, `Android AndroidOptions`

`App` exposes manager fields:
- `Window *WindowManager`
- `ContextMenu *ContextMenuManager`
- `KeyBinding *KeyBindingManager`
- `Browser *BrowserManager`
- `Env *EnvironmentManager`
- `Dialog *DialogManager`
- `Event *EventManager`
- `Menu *MenuManager`
- `Screen *ScreenManager`
- `Clipboard *ClipboardManager`
- `SystemTray *SystemTrayManager`
- `Autostart *AutostartManager`
- `GlobalShortcut *GlobalShortcutManager`
- `Updater *updater.Updater`
- `Logger *slog.Logger`

Key `App` methods: `Run() error`, `Quit()`, `Show()`, `Hide()`, `Context() context.Context`, `Config() Options`, `Capabilities() capabilities.Capabilities`, `GetPID() int`, `NewMenu() *Menu`, `OnShutdown(func())`, `RegisterService(Service)`, `SetIcon([]byte)`, `HandleStream(name string, handler StreamHandler)`.

## 2. `WindowManager` & `WebviewWindowOptions`

`app.Window` methods:
- `New() *WebviewWindow` / `NewWithOptions(WebviewWindowOptions) *WebviewWindow`
- `NewNotchWindow(NotchWindowOptions) *NotchWindow`
- `Current() Window`, `Get(name string) (Window, bool)`, `GetByName(name string) (Window, bool)`, `GetByID(id uint) (Window, bool)`, `GetAll() []Window`
- `Add(Window)`, `Remove(windowID uint)`, `RemoveByName(name string) bool`, `OnCreate(func(Window))`

Key `WebviewWindowOptions` fields:
- Identity & content: `Name`, `Title`, `URL`, `HTML`, `JS`, `CSS`, `AllowSimpleEventEmit` (keep `false` unless loading trusted `InitialHTML` with no asset origin)
- Geometry & state: `Width`, `Height`, `MinWidth`, `MinHeight`, `MaxWidth`, `MaxHeight`, `X`, `Y`, `InitialPosition WindowStartPosition`, `Screen *Screen`, `StartState WindowState`, `DisableResize`, `Frameless`, `AlwaysOnTop`, `Hidden`
- Appearance: `BackgroundType BackgroundType`, `BackgroundColour RGBA` (`application.NewRGB(r, g, b)` / `application.NewRGBA(r, g, b, a)`)
- Webview & interaction: `Zoom float64`, `ZoomControlEnabled bool`, `EnableFileDrop bool`, `Permissions map[PermissionType]Permission`, `DevToolsEnabled bool`, `OpenInspectorOnStartup bool`, `DefaultContextMenuDisabled bool`, `KeyBindings map[string]func(Window)`, `IgnoreMouseEvents bool`, `ContentProtectionEnabled bool`
- Transient behavior: `HideOnFocusLost bool` (auto-disabled on Linux focus-follows-mouse WMs), `HideOnEscape bool`
- Menus: `UseApplicationMenu bool` (Windows/Linux; macOS menu is always global)
- Toolbar buttons: `MinimiseButtonState`, `MaximiseButtonState`, `CloseButtonState`, `FullscreenButtonState` (`ButtonState`)
- Platform sub-structs: `Mac MacWindow`, `Windows WindowsWindow`, `Linux LinuxWindow`

## 3. `Window` Interface & Main-Thread Safety

`Window` methods cover lifecycle (`Show`, `Hide`, `Close`, `Focus`, `Run`), geometry (`Size`, `SetSize`, `Width`, `Height`, `Position`, `SetPosition`, `RelativePosition`, `SetRelativePosition`, `Bounds`, `SetBounds`, `Center`, `SetMinSize`, `SetMaxSize`, `EnableSizeConstraints`, `DisableSizeConstraints`, `SetResizable`, `Resizable`, `SetScreen`, `GetScreen`), state (`Minimise`, `UnMinimise`, `IsMinimised`, `Maximise`, `UnMaximise`, `ToggleMaximise`, `IsMaximised`, `Fullscreen`, `UnFullscreen`, `ToggleFullscreen`, `IsFullscreen`, `Restore`, `IsVisible`, `IsFocused`, `SetAlwaysOnTop`, `SetFrameless`, `ToggleFrameless`, `SetIgnoreMouseEvents`, `IsIgnoreMouseEvents`, `SetEnabled`, `Flash`, `SetContentProtection`, `SnapAssist`), webview (`SetURL`, `SetHTML`, `ExecJS`, `Reload`, `ForceReload`, `OpenDevTools`, `GetZoom`, `SetZoom`, `Zoom`, `ZoomIn`, `ZoomOut`, `ZoomReset`, `Print`), events/menus (`OnWindowEvent`, `RegisterHook`, `EmitEvent`, `DispatchWailsEvent`, `SetMenu`, `ShowMenuBar`, `HideMenuBar`, `ToggleMenuBar`, `OpenContextMenu`), and native handle (`NativeWindow() unsafe.Pointer`, `AttachModal(Window)`).

Every public `*WebviewWindow` method that calls into AppKit/GTK/WebView2 dispatches internally via `application.InvokeSync`, so calling `Window` methods from background goroutines is safe. Only direct calls against `win.NativeWindow()` or your own `purego` UI bindings require explicit `application.InvokeSync`.

## 4. Platform Options (`Mac`, `Linux`, `Windows`)

### macOS (`MacOptions` & `MacWindow`)
- `MacOptions`: `ActivationPolicy` and `ApplicationShouldTerminateAfterLastWindowClosed`.
- `MacWindow.TitleBar` presets: `MacTitleBarDefault`, `MacTitleBarHidden`, `MacTitleBarHiddenInset`, `MacTitleBarHiddenInsetUnified` (fields: `AppearsTransparent`, `Hide`, `HideTitle`, `FullSizeContent`, `UseToolbar`, `HideToolbarSeparator`, `ShowToolbarWhenFullscreen`, `ToolbarStyle` (`MacToolbarStyleAutomatic`, `MacToolbarStyleExpanded`, `MacToolbarStylePreference`, `MacToolbarStyleUnified`, `MacToolbarStyleUnifiedCompact`)).
- `MacWindow.Backdrop`: `MacBackdropNormal`, `MacBackdropTransparent`, `MacBackdropTranslucent`, `MacBackdropLiquidGlass`.
  - **Caveat:** `MacBackdropTransparent` makes the `NSWindow` transparent, but making the `WKWebView` itself transparent requires `-tags private_mac_apis` (otherwise the webview stays opaque over the backdrop).
- `MacWindow.Appearance`: `DefaultAppearance`, `NSAppearanceNameAqua`, `NSAppearanceNameDarkAqua`, `NSAppearanceNameVibrantLight`, `NSAppearanceNameAccessibilityHighContrast*`.
- Other `MacWindow` options: `DisableShadow`, `CornerType`, `CornerRadius`, `InvisibleTitleBarHeight`, `WindowLevel`, `CollectionBehavior`, `TabbingMode`, `LiquidGlass` (`MacLiquidGlass`), `DisableEscapeExitsFullscreen`, `WindowClass` (`MacWindowClassPanel` with `PanelPreferences`), `WebviewPreferences`, `EventMapping`.

### Linux (`LinuxOptions` & `LinuxWindow`)
- `LinuxOptions`: `DisableQuitOnLastWindowClosed`, `ProgramName` (sets `g_set_prgname()` / Wayland `app_id`; defaults to `ApplicationID` when set), `ApplicationID` (must satisfy `g_application_id_is_valid()`, mandatory in sandboxed/Flatpak builds).
- `LinuxWindow`: `Icon []byte`, `WindowIsTranslucent bool`, `WebviewGpuPolicy` (`WebviewGpuPolicyAlways`, `WebviewGpuPolicyOnDemand`, `WebviewGpuPolicyNever`), `WindowDidMoveDebounceMS uint16`, `Menu *Menu`, `MenuStyle LinuxMenuStyle`.

### Windows (`WindowsOptions` & `WindowsWindow`)
- `WindowsOptions`: `WndClass`, `DisableQuitOnLastWindowClosed`, `WebviewUserDataPath`, `WebviewBrowserPath`, `EnabledFeatures`, `DisabledFeatures`, `AdditionalBrowserArgs`, `UseVisualHosting` (recommended over RDP).
- `WindowsWindow`: `BackdropType`, `DisableIcon`, `Theme`, `CustomTheme`, `DisableFramelessWindowDecorations`, `WindowMask`, `WindowMaskDraggable`, `NonClientRegionSupport`, `WebView2CompositionHosting`, `HiddenOnTaskbar`, `EnableSwipeGestures`, `Menu`, `DisableMenu`, `Permissions`, `ExStyle`, `GeneralAutofillEnabled`, `PasswordAutosaveEnabled`.

## 5. Frameless Windows, Draggable Regions & File Drops

Verified in `@wailsio/runtime/dist/drag.js` and `appregion.js`:
- **JS/CSS window dragging (all platforms):** Set `--wails-draggable: drag` on the header/drag element, and `--wails-draggable: no-drag` on interactive children (buttons, inputs). `drag.js` intercepts primary mouse down on elements where `getComputedStyle(el).getPropertyValue("--wails-draggable").trim() === "drag"`.
- **macOS native title-bar drag:** Set `MacWindow.InvisibleTitleBarHeight` for native AppKit drag handling in frameless/hidden-titlebar windows.
- **Windows non-client regions:** When `WindowsWindow.NonClientRegionSupport` or `WebView2CompositionHosting` is enabled, `appregion.js` reads `--wails-non-client-region` with values `caption`, `minimize`, `maximize`, or `close` and reports physical-pixel rectangles to WebView2.
- **Native file drops:** Set `EnableFileDrop: true` on `WebviewWindowOptions` and mark DOM drop zones with `data-file-drop-target`. Handle `events.Common.WindowFilesDropped` on the window via `win.OnWindowEvent(...)` and inspect `event.Context().DroppedFiles()` and `event.Context().DropTargetDetails()`.

## 6. `Screen` & `ScreenManager`

`app.Screen` provides `GetAll() []*Screen`, `GetPrimary() *Screen`, `GetByID(string) *Screen`, `GetByIndex(int) *Screen`, `ScreenNearestDipPoint`, `ScreenNearestDipRect`, `ScreenNearestPhysicalPoint`, `ScreenNearestPhysicalRect`, and DIP/physical coordinate converters (`DipToPhysicalPoint`, `DipToPhysicalRect`, `PhysicalToDipPoint`, `PhysicalToDipRect`). Pass a `*Screen` to `WebviewWindowOptions.Screen` with `InitialPosition` (`WindowCentered` or `WindowXY`) for predictable multi-monitor placement.

## 7. Pitfalls

- `OpenInspectorOnStartup: true` on macOS uses a private WebKit API and is ignored unless built with `-tags private_mac_apis`. Use Safari Web Inspector on macOS 13.3+ in dev builds or `-tags devtools`.
- Calling `app.Window.New()` / `NewWithOptions()` before `app.New(...)` is impossible because `Window` is a field on `*App`. Do not call old v3-alpha `app.NewWebviewWindowWithOptions`.
- On macOS, `FullscreenButtonState` and `MaximiseButtonState` both control `NSWindowZoomButton`; the more restrictive state wins.
