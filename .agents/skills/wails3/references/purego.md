# Purego Backends & Native Interop (`CGO_ENABLED=0`)

Source: `internal/buildguard/`, `pkg/application/PUREGO_MACOS.md`, `PUREGO_LINUX.md`, `PUREGO_REVIEW.md`, `darwin_purego_cocoa.go`, `mainthread_darwin_purego.go`, and `linux_purego_lib.go`.

## 1. `buildguard` & Backend Selection

`internal/buildguard/guard.go` carries:
```go
//go:build ((linux && !android) || (darwin && !ios)) && !cgo && !purego && !server
```
Compiling on macOS or Linux with `CGO_ENABLED=0` and without `-tags purego` fails immediately with:
`undefined: requires_CGO_ENABLED_1_or_build_tag_purego`

- `darwin && purego`: drives Objective-C runtime via `github.com/ebitengine/purego` + `github.com/ebitengine/purego/objc`. System frameworks (`Foundation`, `AppKit`, `WebKit`, `CoreGraphics`, `UniformTypeIdentifiers`) are `dlopen`'d at runtime; the binary links only `libSystem` / `CoreFoundation` / `Security`. Full macOS feature parity is implemented (`PUREGO_MACOS.md`, criticals C1–C3 and majors M1–M14 resolved as of 2026-07-02/03).
- `linux && purego`: drives GTK4 + WebKitGTK 6.0 via `dlopen(3)` + `purego.RegisterLibFunc`. Adding `gtk3` (`-tags purego,gtk3`) selects legacy GTK3 + WebKit2GTK 4.1.
- `windows`: pure Go by default (`CGO_ENABLED=0`); `purego` tag has no effect.
- Cross-compilation: `GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -tags purego ./...` (and `go vet`) works from macOS with zero C toolchain or sysroot.

## 2. Linux Purego Runtime Requirements & Floors

Minimum supported versions (`internal/puregocheck/floors.json`): **GTK 4.8** and **WebKitGTK 2.40** (Debian 12 baseline). Missing libraries fail with one aggregated error naming the OS package to install.

| Library | Soname(s) | Debian / Ubuntu Package |
| --- | --- | --- |
| GLib / GObject / Gio | `libglib-2.0.so.0`, `libgobject-2.0.so.0`, `libgio-2.0.so.0` | `libglib2.0-0` |
| GTK4 | `libgtk-4.so.1` | `libgtk-4-1` |
| WebKitGTK | `libwebkitgtk-6.0.so.4` | `libwebkitgtk-6.0-4` |
| JavaScriptCore | `libjavascriptcoregtk-6.0.so.1` | `libjavascriptcoregtk-6.0-1` |
| libsoup | `libsoup-3.0.so.0` | `libsoup-3.0-0` |
| libX11 *(optional)* | `libX11.so.6` | Only needed for X11 global shortcuts |

Linux purego specifics:
- Symbols newer than GTK 4.8 / WebKitGTK 2.40 (e.g., `gdk_monitor_get_scale`, `GtkFileDialog` in 4.10+) are resolved optionally and nil-checked at runtime, degrading gracefully on older distros.
- X11 window helpers are resolved via `dlsym(RTLD_DEFAULT)` from GTK's X11 backend and no-op on Wayland.

## 3. Writing Custom `purego` Code Alongside Wails (macOS)

Keep custom Cocoa/AppKit helpers in `//go:build darwin` files (without `&& purego`, because `ebitengine/purego` works under both `purego` and `cgo` builds).

### Essential Pattern

1. **Load frameworks once with `sync.Once`:**
   ```go
   var frameworksOnce sync.Once

   func loadFrameworks() {
       frameworksOnce.Do(func() {
           for _, fw := range []string{
               "/System/Library/Frameworks/Foundation.framework/Foundation",
               "/System/Library/Frameworks/AppKit.framework/AppKit",
           } {
               if _, err := purego.Dlopen(fw, purego.RTLD_NOW|purego.RTLD_GLOBAL); err != nil {
                   panic("dlopen " + fw + ": " + err.Error())
               }
           }
       })
   }
   ```
2. **Cache `objc.SEL` lookups:** `objc.RegisterName(name)` behind a `sync.RWMutex` map avoids repeated runtime lookups on hot paths.
3. **Confine AppKit / UI calls to the main thread:** Use `application.InvokeSync`, `application.InvokeSyncWithResult`, or `application.InvokeAsync` so UI mutations never run on arbitrary goroutines.
4. **Always `Release()` every `objc.NewBlock`:**
   `objc.NewBlock(fn)` returns a `+1` heap block owned by you and pins the Go closure in a global cache until refcount reaches 0. Objective-C APIs (`dispatch_async`, `CFRunLoopPerformBlock`, `beginSheetModalForWindow:completionHandler:`) retain/copy their own reference synchronously, so **call `block.Release()` immediately after the ObjC call returns** (if the callback fires asynchronously later, it runs on the retained copy).
5. **Wrap off-main-thread ObjC bursts in a thread-pinned `NSAutoreleasePool`:**
   Plain Go goroutines have no ambient autorelease pool, and draining a pool on a different OS thread than the one that pushed it causes `SIGSEGV`. Pin the goroutine while the pool is live:
   ```go
   func withAutoreleasePool(fn func()) {
       runtime.LockOSThread()
       defer runtime.UnlockOSThread()
       pool := objc.ID(objc.GetClass("NSAutoreleasePool")).Send(sel("alloc")).Send(sel("init"))
       defer pool.Send(sel("drain"))
       fn()
   }
   ```
6. **Check selectors / nil IDs:** Guard optional selectors (`respondsToSelector:`) or OS-version-specific classes (`objc.GetClass(...) == 0`) before messaging to avoid uncaught `NSInvalidArgumentException` aborts (pure Go has no `@try/@catch`).
7. **Keep `purego.NewCallback` allocations bounded:** Purego has a fixed callback trampoline pool; register callbacks once globally, never per request/window/menu item.

## 4. Writing Custom `purego` Code Alongside Wails (Linux)

- **No variadic C calls:** `purego` cannot call variadic C functions (`gtk_file_chooser_dialog_new`, `g_object_set`, etc.). Use non-variadic `_value` / `_with_properties` / manual builder APIs instead.
- **Nil-check optional symbols:** Resolve symbols newer than the floor safely and check non-zero before calling.
- **Fixed callbacks:** Allocate `purego.NewCallback` trampolines once and dispatch via an ID/handle table.
- **Memory ownership:** Respect GLib ownership rules (`const char*` borrowed vs `char*` owned requiring `g_free`).

## 5. Testing Purego Code

```sh
CGO_ENABLED=0 go vet -tags purego ./...
CGO_ENABLED=0 go test -tags purego ./...
```

Avoid running `go vet` directly on `github.com/wailsapp/wails/v3/pkg/...` subpackages because purego uintptr-to-`unsafe.Pointer` conversions inside Wails' own bindings emit benign `unsafeptr` notices (`PUREGO_REVIEW.md`); vet your own packages (`./...`).
