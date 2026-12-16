# Services, Bindings & Code Generation

Source: `go doc` (`pkg/application`), `wails3 generate bindings -help`, and `internal/generator/` in `v3.1.0`.

## 1. Service Registration & Lifecycle

Wrap any pointer to a concrete named struct with `application.NewService(&MyService{})` or `application.NewServiceWithOptions(&MyService{}, application.ServiceOptions{...})`. Register services either in `application.Options.Services` or dynamically via `app.RegisterService(svc)` before `app.Run()`.

```go
type SettingsService struct {
	ctx context.Context
}

func (s *SettingsService) ServiceName() string {
	return "Settings"
}

func (s *SettingsService) ServiceStartup(ctx context.Context, opts application.ServiceOptions) error {
	s.ctx = ctx
	return nil
}

func (s *SettingsService) ServiceShutdown() error {
	return nil
}
```

Optional interfaces on `application`:
- `ServiceName`: `ServiceName() string` — overrides logging/debugging name (overridden by non-empty `ServiceOptions.Name`).
- `ServiceStartup`: `ServiceStartup(ctx context.Context, options ServiceOptions) error` — runs in registration order (`Options.Services` first, then `app.RegisterService`). `ctx` is valid for the app lifetime and cancelled right before shutdown. Returning a non-nil error aborts `app.Run()` (wrapped with the service name) and shuts down any already-started services.
- `ServiceShutdown`: `ServiceShutdown() error` — runs in **reverse** registration order after all `App.OnShutdown` hooks complete. Non-nil errors go to `Options.ErrorHandler` wrapped with the service name.

## 2. `ServiceOptions`, HTTP Routes & Error Marshaling

```go
type ServiceOptions struct {
	Name         string
	Route        string
	MarshalError func(error) []byte
}
```

- **HTTP Route mounting:** If the service instance implements `http.Handler` (`ServeHTTP(http.ResponseWriter, *http.Request)`) and `ServiceOptions.Route` is non-empty, Wails mounts it on the internal asset server at that prefix.
- **Custom error marshaling:** Returning an error from a bound Go method rejects the frontend `CancellablePromise` with a `RuntimeError` whose `.cause` contains the JSON produced by `ServiceOptions.MarshalError` (if non-nil and returning non-nil valid JSON) or `Options.MarshalError`.

## 3. Method Signatures, Cancellation & Generator Rules

Exported methods on registered service structs are exposed to the frontend:
- Optional first parameter `context.Context`: receives a per-call cancellable context. Cancelling the frontend `CancellablePromise` (`promise.cancel()`) or closing/navigating the calling window cancels `ctx.Done()`.
- Allowed return shapes: `()`, `(error)`, `(T)`, `(T, error)`, or multi-value tuples `(T1, T2, ..., error)`.
- Struct fields must be exported to appear in generated TS models; JSON struct tags (`json:"name,omitempty"`) control generated TypeScript property names and optionality.

### Source Directives (`//wails:...`)

Verified in `internal/generator/collect/directive.go` and `testcases/directives/`:
- `//wails:internal` — hides a struct, method, or field from binding generation.
- `//wails:include [target:]<glob>` — includes custom JS/TS files relative to the Go package into generated output.
- `//wails:inject [target:]<code>` — injects raw TS/JS lines into generated output (targets: `**`, `*c`, `*i`, `j*`, `jc`, `ji`, `t*`, `tc`, `ti`).

## 4. `wails3 generate bindings` CLI & Output Layout

Always include `-f '-tags purego'` when generating bindings under `CGO_ENABLED=0` on macOS/Linux so type-checking resolves the purego backend cleanly:

```sh
CGO_ENABLED=0 wails3 generate bindings -d frontend/bindings -f '-tags purego' -clean=true -ts -i ./...
```

Useful flags from `wails3 generate bindings -help`:
- `-d <dir>` — output directory (default `"frontend/bindings"`).
- `-clean` — clean output directory before generation (default `true`).
- `-f <flags>` — extra space-separated Go build flags (e.g. `-f '-tags purego'`).
- `-ts` — generate TypeScript instead of JS + JSDoc.
- `-i` — generate TypeScript interfaces instead of classes for models.
- `-names` — call methods by FQN (`$Call.ByName`) instead of numeric ID (`$Call.ByID`).
- `-obfuscated` / `-obfuscated-output <file>` — emit stable binding ID metadata for obfuscated (`garble`) builds.
- `-noevents` — skip generating custom event types.
- `-noindex` — skip generating `index.ts` barrel files.
- `-b` — import bundled runtime instead of `@wailsio/runtime`.
- `-dry` — verify generation without writing files.

Generated layout under `-d frontend/bindings`:
- `<module>/<pkg>/<servicename>.ts` — exports one `function MethodName(...): $CancellablePromise<...>` per exported Go method.
- `<module>/<pkg>/models.ts` — exported structs/enums (interfaces with `-i`, classes without `-i`).
- `<module>/<pkg>/index.ts` — barrel re-exporting services (`import * as ServiceName from "./servicename"`) and models/types.
- `github.com/wailsapp/wails/v3/pkg/events/` (or package owning `RegisterEvent` calls) — `eventdata.d.ts` (module augmentation for `@wailsio/runtime`'s `Events.CustomEvents`) and `events.ts` (`export const ...`).

## 5. Pitfalls

- Passing an interface value or non-pointer value to `application.NewService` produces an invalid `Service`; pass `&MyService{}`.
- Running `wails3 generate bindings` without `-f '-tags purego'` under `CGO_ENABLED=0` prints ~111 warnings from the darwin backend.
- Changing a Go service method signature or adding a bound method without re-running `wails3 generate bindings` leaves stale `$Call.ByID(...)` IDs on the frontend.
- Do not edit files inside `frontend/bindings/` manually; `-clean=true` wipes and regenerates the directory.
