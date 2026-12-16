# Events (Custom Typed Events & System Events)

Source: `go doc` (`pkg/application`, `pkg/events`) and `@wailsio/runtime/types/events.d.ts`.

## 1. Typed Custom Events (`RegisterEvent`)

Declare typed events at package scope using `application.RegisterEvent[Data](name)` inside an `init()` function:

```go
package desktop

import "github.com/wailsapp/wails/v3/pkg/application"

const EventSettingsChanged = "settings:changed"

type SettingsPayload struct {
	Theme string `json:"theme"`
}

func init() {
	application.RegisterEvent[SettingsPayload](EventSettingsChanged)
}
```

Rules from `go doc application.RegisterEvent`:
- Call directly with constant arguments inside `init()`. Indirect calls or wrappers prevent `wails3 generate bindings` from discovering the event and generating `Events.CustomEvents` typing.
- Registering the same event name twice panics.
- `EventManager.Emit` and `Window.EmitEvent` enforce the registered Go type **exactly** at runtime (no implicit conversion; emitting `EventSettingsChanged` with anything other than `SettingsPayload` fails).
- For payload-free events, use `application.RegisterEvent[application.Void]("app:ready")` (or `struct{}`).

## 2. Emitting & Subscribing in Go (`EventManager`)

Access via `app.Event` (`*application.EventManager`):

```go
// Broadcast to all windows and Go listeners
app.Event.Emit(EventSettingsChanged, SettingsPayload{Theme: "dark"})

// Target a specific window
win.EmitEvent(EventSettingsChanged, SettingsPayload{Theme: "dark"})

// Subscribe in Go (returns an unsubscribe func)
unsub := app.Event.On(EventSettingsChanged, func(event *application.CustomEvent) {
	// event.Name, event.Data, event.Sender, event.Cancel(), event.IsCancelled()
})
defer unsub()
```

Full `EventManager` surface:
- `Emit(name string, data ...any) bool`
- `EmitEvent(event *CustomEvent) bool`
- `On(name string, callback func(event *CustomEvent)) func()`
- `OnMultiple(name string, callback func(event *CustomEvent), counter int)`
- `Off(name string)` / `Reset()`
- `OnApplicationEvent(eventType events.ApplicationEventType, callback func(event *ApplicationEvent)) func()`
- `RegisterApplicationEventHook(eventType events.ApplicationEventType, callback func(event *ApplicationEvent)) func()`

Note: `CustomEvent.Data` arrives from Go emissions with its typed Go value, or decoded JSON when emitted from JS (`Events.Emit`). `EventManager.Emit` sets `CustomEvent.Data` to `nil` (0 args), `data[0]` (1 arg), or `data` (>1 args). For registered events, type mismatches are reported via `Options.ErrorHandler` and the event is cancelled; `Emit` returns `true` when `event.IsCancelled()` (cancelled by a hook or rejected by a type mismatch).

## 3. Application & Window Lifecycle Events (`pkg/events`)

`github.com/wailsapp/wails/v3/pkg/events` exposes platform event tables:
- `events.Common` — cross-platform app & window events:
  - App: `ApplicationStarted`, `ApplicationOpenedWithFile`, `ApplicationLaunchedWithUrl`, `ThemeChanged`, `SystemDidWake`, `SystemWillSleep`, `BatteryChanged`, `NetworkChanged`, `ScreenLocked`, `ScreenUnlocked`, `LowMemory`
  - Window: `WindowClosing`, `WindowDidMove`, `WindowDidResize`, `WindowDPIChanged`, `WindowFilesDropped`, `WindowFocus`, `WindowFullscreen`, `WindowHide`, `WindowLostFocus`, `WindowMaximise`, `WindowMinimise`, `WindowToggleFrameless`, `WindowRestore`, `WindowRuntimeReady`, `WindowShow`, `WindowUnFullscreen`, `WindowUnMaximise`, `WindowUnMinimise`, `WindowZoom`, `WindowZoomIn`, `WindowZoomOut`, `WindowZoomReset`
- `events.Mac`, `events.Linux`, `events.Windows`, `events.IOS`, `events.Android` — OS-specific event constants (mappable via `MacWindow.EventMapping` or `WindowsWindow.EventMapping`).

### Listeners vs Hooks (Cancelling `WindowClosing` / `ApplicationStarted`)

- `app.Event.RegisterApplicationEventHook(eventType, cb)` and `win.RegisterHook(eventType, cb)` run synchronously **before** action execution and can call `event.Cancel()` (for example, intercepting `events.Common.WindowClosing` to hide instead of closing).
- `app.Event.OnApplicationEvent(...)` and `win.OnWindowEvent(...)` run as regular listeners.

Inspecting event context:
- `ApplicationEvent.Context()` (`ApplicationEventContext`): `Filename() string`, `OpenedFiles() []string`, `URL() string`, `IsDarkMode() bool`, `HasVisibleWindows() bool`, `Data() map[string]any`.
- `WindowEvent.Context()` (`WindowEventContext`): `DroppedFiles() []string`, `DropTargetDetails() *DropTargetDetails`.

## 4. Frontend Events (`@wailsio/runtime`)

```ts
import { Events } from '@wailsio/runtime';
// Import generated bindings index/events once so CustomEvents module augmentation is loaded
import './bindings/myapp/events';

const off = Events.On('settings:changed', (ev) => {
  // ev.data is typed as SettingsPayload via CustomEvents augmentation
  console.log(ev.data.theme);
});
```

`Events` exports: `On`, `Once`, `OnMultiple`, `Off`, `OffAll`, `Emit`, `WailsEvent`, `Types` (all `events.Common` / platform event constants). Calling `Events.Emit(name, data)` returns `Promise<boolean>`.

## 5. Pitfalls

- **`App` has no `EmitEvent` method:** Despite an outdated mention in `RegisterEvent`'s doc comment, `App` emits via `app.Event.Emit(name, data...)` or `app.Event.EmitEvent(customEvent)`.
- **`app.Event` vs `app.Events`:** The `App` field name is singular `Event`, not `Events`.
- **Uncleaned listeners:** Store the `() => void` returned by `Events.On` / `app.Event.On` / `win.OnWindowEvent` and call it on component unmount or teardown.
