# Frontend Runtime (`@wailsio/runtime` `3.1.0`)

Source: `frontend/node_modules/@wailsio/runtime/types/*.d.ts` and `dist/*.js`.

## 1. Module Exports (`@wailsio/runtime`)

Top-level named exports from `@wailsio/runtime`:
- `Application`: `Hide(): Promise<void>`, `Show(): Promise<void>`, `Quit(): Promise<void>`
- `Browser`: `OpenURL(url: string | URL): Promise<void>`
- `Call`: `Call(options: CallOptions)`, `ByName(methodName, ...args)`, `ByID(methodID, ...args)`, `RuntimeError`
- `Clipboard`: `SetText(text: string): Promise<void>`, `Text(): Promise<string>`
- `Dialogs`: `Info`, `Warning`, `Error`, `Question` (return `Promise<string>` button label); `OpenFile` (`Promise<string>` or `Promise<string[]>` when `AllowsMultipleSelection: true`); `SaveFile` (`Promise<string>`)
- `Events`: `On`, `Once`, `OnMultiple`, `Off`, `OffAll`, `Emit`, `WailsEvent`, `Types` (plus `CustomEvents` interface augmented by generated bindings)
- `Flags`: runtime flags passed via Go `application.Options.Flags`
- `Screens`: `GetAll()`, `GetPrimary()`, `GetCurrent()`, `GetByID(id)`, `GetByIndex(index)`
- `System`: `Environment()`, `IsWindows()`, `IsLinux()`, `IsMac()`, `IsIOS()`, `IsAndroid()`, `IsMobile()`, `IsDesktop()`, `IsAMD64()`, `IsARM()`, `IsARM64()`, `IsDebug()`
- `Window`: instance/getter (`Window.Get(name)` or default window) with `Show()`, `Hide()`, `Close()`, `Focus()`, `Center()`, `Size()`, `SetSize(w, h)`, `Position()`, `SetPosition(x, y)`, `RelativePosition()`, `SetRelativePosition(x, y)`, `Width()`, `Height()`, `Name()`, `Minimise()`, `UnMinimise()`, `IsMinimised()`, `Maximise()`, `UnMaximise()`, `ToggleMaximise()`, `IsMaximised()`, `Fullscreen()`, `UnFullscreen()`, `ToggleFullscreen()`, `IsFullscreen()`, `Restore()`, `SetTitle(t)`, `SetFrameless(b)`, `ToggleFrameless()`, `SetAlwaysOnTop(b)`, `SetBackgroundColour(r,g,b,a)`, `SetResizable(b)`, `Resizable()`, `SetMinSize(w,h)`, `SetMaxSize(w,h)`, `DisableSizeConstraints()`, `EnableSizeConstraints()`, `SetFullscreenButtonEnabled(b)`, `GetScreen()`, `GetZoom()`, `SetZoom(z)`, `Zoom()`, `ZoomIn()`, `ZoomOut()`, `ZoomReset()`, `Reload()`, `ForceReload()`, `OpenDevTools()`, `IsFocused()`
- `Stream` / `JSONStream` / `WailsSocket`: bidirectional streams wired to `app.HandleStream(...)`
- `WML`: `Enable()`, `Reload()`
- `CancellablePromise`: returned by generated service calls; includes `.cancel(cause?)`
- `Create`: internal helper consumed by generated bindings (`@ignore`)
- `setTransport`, `getTransport`, `loadOptionalScript`, `objectNames`, `clientId`

## 2. Calling Generated Bindings & Cancellation

Generated service functions return `CancellablePromise<T>`:

```ts
import * as GreetService from '../bindings/myapp/greetservice';
import { Events } from '@wailsio/runtime';

const pending = GreetService.LongTask('input');
// Cancel in-flight call (cancels Go's ctx.Done() if method takes context.Context)
pending.cancel('user aborted');

try {
  const result = await GreetService.Greet('World');
} catch (err) {
  // Go error -> RuntimeError; custom MarshalError JSON lands on err.cause
  console.error(err);
}
```

`CancellablePromise` static helpers: `all`, `allSettled`, `any`, `race`, `cancel`, `timeout(ms, cause?)`, `sleep(ms, value?)`, `resolve`, `reject`, `withResolvers`.

## 3. CSS Properties & WML Attributes

Side-effect imports loaded automatically by `@wailsio/runtime`:
- **Window drag (`drag.js`):** `--wails-draggable: drag` enables dragging; `--wails-draggable: no-drag` exempts child controls.
- **Windows non-client regions (`appregion.js`):** `--wails-non-client-region: caption | minimize | maximize | close`.
- **Context menu (`contextmenu.js`):**
  - `--default-contextmenu: auto | show | hide` (inherits like normal CSS; when `IsDebug()` is true, `processDefaultContextMenu` returns early and always shows the default browser context menu regardless of `--default-contextmenu`; in non-debug builds `auto` allows it on `contentEditable`, selected text, `input`, or `textarea`).
  - `--custom-contextmenu: <menu-name>` and `--custom-contextmenu-data: <string>` invoke registered Go `ContextMenu`.
- **File drops:** Add `data-file-drop-target` on elements when `WebviewWindowOptions.EnableFileDrop` is true.
- **WML (`wml.js`):** Declarative HTML attributes (`wml-*` or `data-wml-*`):
  - `wml-event` / `data-wml-event` — emits named Wails event
  - `wml-window` / `data-wml-window` + optional `wml-target-window` — calls method on `Window.Get(targetWindow)`
  - `wml-openurl` / `data-wml-openurl` — opens URL via `Browser.OpenURL`
  - `wml-confirm` / `data-wml-confirm` — prompts Yes/No `Dialogs.Question` before executing
  - `wml-trigger` / `data-wml-trigger` — DOM event name (defaults to `"click"`)
  Call `WML.Reload()` after dynamically inserting WML-annotated DOM nodes.

## 4. Pitfalls

- Importing `frontend/bindings/...` with `-i` (`wails3 generate bindings -ts -i`) generates TypeScript interfaces instead of classes, avoiding runtime class wrappers when you only pass JSON DTOs.
- Calling `Events.On('custom:event', ...)` without importing the generated events module (or `bindings/.../index.ts`) leaves `ev.data` typed as `any` instead of the Go payload type.
- Do not call `wails` v2 `window.go.*` or `window.runtime.*`; import from `@wailsio/runtime` and your generated `bindings/` directory.
