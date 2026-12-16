# CLI, Dev Mode, Taskfiles & Build Tags

Source: `wails3 -help`, `wails3 <cmd> -help`, `internal/commands/task_wrapper.go`, and `pkg/application/` build constraints.

## 1. `wails3` CLI Commands (`v3.1.0`)

| Command | Purpose |
| --- | --- |
| `wails3 dev` | Run development mode (`-config ./build/config.yml`, `-port`, `-s` HTTPS, `-tags`, `-appargs`). |
| `wails3 build` | Build project (`-tags`, `-obfuscated`, `-garbleargs`). |
| `wails3 package` | Package distributable bundle (`.app`/DMG, AppImage/deb/rpm, NSIS/MSIX). |
| `wails3 run` | Build and run app. |
| `wails3 task` | Run Taskfile v3 tasks (`wails3 task check`, `wails3 task build`, `-list-all`, `-dry`). |
| `wails3 generate bindings` | Generate TS/JS service bindings, models, and custom event types. |
| `wails3 generate icons` | Generate `.icns`, `.ico`, and macOS `Assets.car` icon assets. |
| `wails3 doctor` / `doctor-ng` | Inspect toolchain, WebView, and platform SDK readiness. |
| `wails3 mcp` | Run the Wails project MCP server. |
| `wails3 signing` / `sign` / `entitlements` | Configure and run code signing / macOS entitlements. |
| `wails3 updater` | Generate keys, manifests, and signatures for `app.Updater`. |
| `wails3 version` | Print CLI version (`v3.1.0`). |

## 2. `WAILS_PUREGO=1` & `EXTRA_TAGS`

In `internal/commands/task_wrapper.go`:
- Setting `WAILS_PUREGO=1` (or `true`, `on`, `yes`) causes `wails3 build`, `wails3 dev`, and `wails3 task` wrappers to automatically append `purego` to Go build tags.
- In generated `build/darwin/Taskfile.yml` and `build/linux/Taskfile.yml`, `purego` can be added to `EXTRA_TAGS` and `CGO_ENABLED` derived automatically:
  ```yaml
  CGO_ENABLED: '{{if (has "purego" (splitList "," (.EXTRA_TAGS | default "")))}}0{{else}}1{{end}}'
  ```
- On Windows (`build/windows/Taskfile.yml`), `CGO_ENABLED: "0"` is the default without `purego`.

## 3. `build/config.yml` & `wails3 dev`

`wails3 dev -config ./build/config.yml` watches Go files (`ignore` excludes `frontend`, `node_modules`, `.git`, `bin`, `*_test.go`) and runs `dev_mode.executes`:
1. Blocking rebuild (e.g. `wails3 build DEV=true` or `-tags purego` in dev flags).
2. Background frontend dev server (e.g. Vite) exporting `FRONTEND_DEVSERVER_URL` (default port via `WAILS_VITE_PORT`, e.g. `9245`) and waiting for HTTP 200 readiness.
3. Primary app process (`exit_policy: shutdown`).

If `frontend/embed.go` embeds `frontend/dist`, ensure `frontend/dist` exists before running `go vet` / `go test` / `go build` on a fresh checkout (run `pnpm --dir frontend install` and build frontend once).

## 4. Build Tags Reference

| Build Tag | Effect |
| --- | --- |
| `purego` | Selects CGO-free macOS (Cocoa/WKWebView via `ebitengine/purego/objc`) and Linux (GTK4/WebKitGTK 6.0 via `dlopen`) backends. |
| `gtk3` | Combined with `purego` (or `cgo`) on Linux to target legacy GTK3 + WebKit2GTK 4.1. |
| `production` | Enables `application_production.go` (`isDebugMode = false`, disables `FRONTEND_DEVSERVER_URL` dev proxy check in `preRun()`, strips dev-only logging/roles/devtools defaults). |
| `devtools` | Re-enables devtools / Safari inspection in `production` builds. |
| `private_mac_apis` | Opts into private macOS WebKit APIs required for `MacBackdropTransparent` webview transparency and `OpenInspectorOnStartup`. |
| `strictevents` | In non-`production` builds, enables strict event validation (`events_strict.go`). |
| `server` | Compiles headless/server transport variants and excludes desktop GUI files (`!server`). |
| `wails_obfuscated` | Used with `garble` and `wails3 generate bindings -obfuscated` to keep binding method IDs stable. |

## 5. Pitfalls

- Passing `DEV=true` vs production builds changes generated binding tags if `BUILD_FLAGS` differs; pass consistent `-f '-tags purego'` when regenerating bindings.
- `wails3` tasks using `CGO_ENABLED=0` without `-tags purego` (or `WAILS_PUREGO=1`) fail on macOS/Linux at `internal/buildguard`.
- Always check `git diff` after `wails3 task common:update:build-assets`, as it overwrites `Info.plist`, Windows manifests, and `.desktop` templates from `build/config.yml`.
