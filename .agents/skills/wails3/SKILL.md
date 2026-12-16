---
name: wails3
description: Wails v3 (v3.1.0, locked by go.mod) desktop apps built CGO-free with the purego backend. Use whenever writing, reviewing, or debugging Go code that imports github.com/wailsapp/wails/v3 (application, events, services); Wails services and generated TS bindings; typed custom events; windows, menus, dialogs, system tray, and key bindings; asset server handlers and middleware; @wailsio/runtime calls in the frontend; wails3 CLI, Taskfile, and dev or build issues; CGO_ENABLED=0, -tags purego, WAILS_PUREGO, or buildguard errors; or calling native macOS or Linux APIs through ebitengine/purego next to Wails. Use it even when the prompt only says desktop shell, Go to frontend binding, or native window. Not for Wails v2.
---

# Wails v3 (`v3.1.0`) + Purego Desktop Development

This skill targets **Wails `v3.1.0`** (`github.com/wailsapp/wails/v3 v3.1.0`) and **`@wailsio/runtime` `3.1.0`** running **CGO-free (`CGO_ENABLED=0`)** via the `purego` backend (`github.com/ebitengine/purego v0.11.1`).

## 1. Version Pin & Source Verification

All APIs in this skill are verified against `v3.1.0`. Before relying on memory—or if `go.mod` changes—check drift and read the locked module directly:

```sh
bash .agents/skills/wails3/scripts/check-version.sh
W=$(go list -m -f '{{.Dir}}' github.com/wailsapp/wails/v3)
CGO_ENABLED=0 GOFLAGS=-tags=purego go doc github.com/wailsapp/wails/v3/pkg/application.<Symbol>
CGO_ENABLED=0 GOFLAGS=-tags=purego go doc -src github.com/wailsapp/wails/v3/pkg/application.<Type>.<Method>
```

- If `check-version.sh` reports a mismatch, treat `references/*.md` as potentially stale and re-verify signatures with `go doc` (`-all` for packages, `-src` for implementations).
- Inspect frontend runtime contracts in `frontend/node_modules/@wailsio/runtime/types/*.d.ts` and framework examples under `"$W/examples/"`.

## 2. Backend & Build-Tag Matrix (`CGO_ENABLED=0`)

`internal/buildguard` blocks builds on macOS and Linux when `CGO_ENABLED=0` is set without `-tags purego` (emitting `undefined: requires_CGO_ENABLED_1_or_build_tag_purego`), because the default desktop backends on those platforms require cgo.

| Target OS | Backend | Required Flags (`CGO_ENABLED=0`) | Notes |
| --- | --- | --- | --- |
| `darwin` | Cocoa / WKWebView via `purego/objc` | `-tags purego` | Frameworks `dlopen`'d at runtime; links only `libSystem`/`CoreFoundation`/`Security`. |
| `linux` (default) | GTK4 + WebKitGTK 6.0 via `purego` | `-tags purego` | Floor: GTK 4.8, WebKitGTK 2.40 (Debian 12). Cross-compiles from macOS without a C toolchain. |
| `linux` (legacy) | GTK3 + WebKit2GTK 4.1 via `purego` | `-tags purego,gtk3` | Legacy fallback when GTK4/WebKitGTK 6.0 are absent. |
| `windows` | WebView2 / Win32 | *(none)* | Pure Go by default; `-tags purego` is unnecessary (no-op). |
| `server` | Headless HTTP/WebSocket transport | `-tags server` | Server mode (`!server` guards desktop UI files). |

**Rule:** Under `CGO_ENABLED=0`, pass `-tags purego` to every `go build`, `go vet`, `go test`, `go run`, and `golangci-lint` command on macOS/Linux (or `GOFLAGS=-tags=purego` for `go doc`), and pass `-f '-tags purego'` to `wails3 generate bindings` (omitting it prints ~111 darwin type-check warnings). For `wails3` CLI tasks, `WAILS_PUREGO=1` injects the `purego` tag automatically.

## 3. Minimal App Skeleton

```go
package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	app := application.New(application.Options{
		Name: "MyApp",
		Services: []application.Service{
			application.NewService(&GreetService{}),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})

	app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:  "MyApp",
		Width:  1024,
		Height: 720,
		URL:    "/",
	})

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
```

## 4. Core Rules & Design Rationale

- **Bind services as pointers to concrete structs:** Pass `application.NewService(&MyService{})` (or `application.NewServiceWithOptions(&MyService{}, application.ServiceOptions{...})`) in `Options.Services` or `app.RegisterService`. Implement optional `ServiceStartup(ctx context.Context, options application.ServiceOptions) error`, `ServiceShutdown() error`, and `ServiceName() string`. Startup runs in registration order and aborts `app.Run()` on error (rolling back already-started services in reverse order); `OnShutdown` hooks run before `ServiceShutdown`.
- **Regenerate bindings whenever bound Go methods, DTOs, or registered events change:** The frontend calls methods by generated ID (`$Call.ByID`) unless `-names` is used, so signature or struct changes silently break IPC until `wails3 generate bindings` runs.
- **Register typed events in `init()` with constant names:** Call `application.RegisterEvent[Payload]("domain:action")` directly inside `init()`. Duplicate registrations panic, payloads must match the registered type exactly (no implicit conversion), and indirect calls cannot be discovered by the generator.
- **Emit events through `app.Event.Emit` or `window.EmitEvent`:** `app.Event.Emit(name, data...)` broadcasts to all windows; `win.EmitEvent(name, data...)` targets a single window. Retrieve the singleton outside `main` via `application.Get()`.
- **Main-thread confinement:** Public `application.Window` methods (for example `win.SetTitle`) already dispatch through `application.InvokeSync` internally, so calling them from goroutines is safe. Reserve `application.InvokeSync`, `application.InvokeSyncWithResult`, `application.InvokeSyncWithError`, `application.InvokeSyncWithResultAndError`, and `application.InvokeAsync` for **your own** native OS calls (AppKit/GTK) or `win.NativeWindow()` manipulation.
- **Asset URLs & dev mode:** Embed production assets with `application.AssetFileServerFS(fs)` (or `BundledAssetFileServer`). During `wails3 dev`, Wails sets `FRONTEND_DEVSERVER_URL` and proxies requests automatically. Do not use `wails3 dev` URLs as a substitute for `AssetOptions.Handler` in production builds.

## 5. Stale APIs (Do Not Use)

Verified absent in Wails `v3.1.0`:
- **Wails v2 APIs:** `wails.Run(...)`, `runtime.EventsEmit(ctx, ...)`, `runtime.WindowSetTitle(ctx, ...)` do not exist.
- **Early v3 alpha names:** `app.NewWebviewWindowWithOptions(...)` (use `app.Window.NewWithOptions(...)`), `app.Events` (field is `app.Event`), `App.EmitEvent(...)` (still mentioned in a doc comment on `RegisterEvent`, but `App` has no `EmitEvent` method — use `app.Event.Emit(...)` or `app.Event.EmitEvent(...)`).

## 6. Custom Purego Interop Next to Wails

When calling macOS Cocoa/AppKit or Linux C libraries directly with `github.com/ebitengine/purego` alongside Wails:
- Put Darwin calls in `//go:build darwin` files (works under both `purego` and `cgo` builds).
- `purego.Dlopen` frameworks once via `sync.Once`; cache `objc.SEL` lookups.
- Run AppKit/UI mutations on the main thread via `application.InvokeSync` / `application.InvokeSyncWithResult`.
- `objc.NewBlock` returns a `+1` retained block and pins the Go closure in a global cache: call `block.Release()` immediately after the ObjC call that copies it (`dispatch_async`, `beginSheetModalForWindow:...`, etc.).
- Wrap ObjC work executed on plain Go goroutine threads in an `NSAutoreleasePool` pinned with `runtime.LockOSThread()` (`defer runtime.UnlockOSThread()` and `defer pool.Send(sel("drain"))`).
- On Linux, never call variadic C functions with purego, keep `purego.NewCallback` allocations fixed/global, and nil-check optional symbols newer than GTK 4.8 / WebKitGTK 2.40.

See [references/purego.md](references/purego.md) for patterns, runtime library floors, and Linux distro package mappings.

## 7. Reference Index

- [references/app-and-windows.md](references/app-and-windows.md) — `application.Options`, `App` managers, `WindowManager`, `WebviewWindowOptions`, `Window` interface, `MacWindow`/`LinuxWindow`/`WindowsWindow`, `Screen`, frameless dragging (`--wails-draggable`).
- [references/services-and-bindings.md](references/services-and-bindings.md) — `Service` lifecycle, `ServiceOptions`, `Route` HTTP handlers, `MarshalError`, context cancellation, generator directives (`//wails:`), and TS output layout.
- [references/events.md](references/events.md) — `RegisterEvent`, `EventManager`, `events.Common`/`Mac`/`Linux`/`Windows`, hooks vs listeners, and frontend `Events` typing.
- [references/assets-and-http.md](references/assets-and-http.md) — `AssetOptions`, `Middleware`, `FRONTEND_DEVSERVER_URL`, platform origins (`wails://` vs `wails.localhost`), `HandleStream`/`StreamConn`, and custom `Transport`.
- [references/native-ui.md](references/native-ui.md) — `Menu`/`Role`, `DialogManager`, `SystemTray`, `Clipboard`, `KeyBindingManager`, `GlobalShortcutManager`, `ContextMenu`, `SingleInstanceOptions`, `AutostartManager`, and `pkg/services/*`.
- [references/frontend-runtime.md](references/frontend-runtime.md) — `@wailsio/runtime` `3.1.0` exports, `CancellablePromise`, `Window`, `Dialogs`, `WML` attributes, and calling generated bindings.
- [references/purego.md](references/purego.md) — `buildguard`, macOS/Linux purego internals, runtime library sonames/floors, `objc.NewBlock` lifetime, `NSAutoreleasePool`, and cross-compilation.
- [references/cli-and-build.md](references/cli-and-build.md) — `wails3` commands, `generate bindings` flags, `WAILS_PUREGO`, `build/config.yml` dev mode, Taskfile `purego`/`production` wiring, and `server` tag.

## 8. Verification Checklist

Run after changes to Go desktop code, services, events, or build configuration:

```sh
CGO_ENABLED=0 go vet -tags purego ./...
CGO_ENABLED=0 go test -tags purego ./...
CGO_ENABLED=0 wails3 generate bindings -f '-tags purego' -ts -i ./...
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go vet -tags purego ./...
```
