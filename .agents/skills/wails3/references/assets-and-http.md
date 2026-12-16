# Asset Server, HTTP Middleware, Streams & Transports

Source: `go doc` (`pkg/application`), `internal/assetserver/`, and `@wailsio/runtime/types/stream.d.ts`.

## 1. `AssetOptions` & Embedded Asset Servers

```go
//go:embed all:frontend/dist
var assets embed.FS

app := application.New(application.Options{
	Assets: application.AssetOptions{
		Handler:        application.AssetFileServerFS(assets),
		Middleware:     myMiddleware,
		DisableLogging: false,
	},
})
```

- `application.AssetFileServerFS(assets fs.FS) http.Handler`: serves an `fs.FS` (automatically strips a single top-level directory such as `frontend/dist`, falls back to `index.html` for SPA routing, sets MIME types).
- `application.BundledAssetFileServer(assets fs.FS) http.Handler`: in addition to serving the `fs.FS` (and proxying `FRONTEND_DEVSERVER_URL`), it also serves the compiled runtime at `/wails/runtime.js` (providing the production bundle when built with `-tags production`).
- `AssetOptions.DisableLogging`: disables per-request asset server access logging.

## 2. HTTP `Middleware` & `ChainMiddleware`

`type Middleware func(next http.Handler) http.Handler`

Wails runs `AssetOptions.Middleware` **before** internal asset/runtime middlewares. Return early without calling `next.ServeHTTP(w, r)` to serve custom routes (thumbnails, media streams, local files), or delegate to `next` for normal frontend files and `/wails/*` runtime endpoints:

```go
func customMediaMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/media/") {
			serveLocalMedia(w, r)
			return
		}
		next.ServeHTTP(w, r)
	})
}
```

Compose multiple middlewares with `application.ChainMiddleware(m1, m2)`.

Alternative: register a service implementing `http.Handler` with `application.ServiceOptions{Route: "/api"}` to mount it directly at `/api`.

## 3. Dev Server Proxy & Platform Origins

- **Dev mode (`wails3 dev`):** Sets `FRONTEND_DEVSERVER_URL` (for example `http://localhost:9245`). When set in non-`production` builds, `app.Run()` waits up to 10×500ms for the dev server to respond and proxies frontend asset requests to it, while still invoking `AssetOptions.Middleware` and `/wails/*` runtime handlers.
- **Platform webview origins in production:**
  - macOS (`WKWebView`) & Linux (`WebKitGTK`): `wails://` custom scheme (`WKURLSchemeHandler` / `webkit_web_context_register_uri_scheme`).
  - Windows (`WebView2`) & Android: `http://wails.localhost` / `https://wails.localhost`.
- Always use relative paths (`/media/...`, `/wails/runtime`) from the frontend rather than hardcoding `wails://` or `http://wails.localhost` so asset URLs work identically across `wails3 dev` and all OS production builds.
- Under `darwin && purego`, `WKURLSchemeHandler` task writes are confined to the main thread via `dispatch_sync` and checked against a stopped-task registry so cancelled requests never trigger uncaught `NSException`s.

## 4. Bidirectional Streams (`HandleStream` & `Stream` / `JSONStream`)

For high-throughput byte or JSON message streaming without polling or event overhead:

**Go:**
```go
app.HandleStream("telemetry", func(conn *application.StreamConn) {
	defer conn.Close()
	for {
		var req map[string]any
		if err := conn.ReceiveJSON(&req); err != nil {
			return // client closed or disconnected
		}
		if err := conn.SendJSON(map[string]any{"ok": true}); err != nil {
			return
		}
	}
})
```

`StreamConn` methods: `Close() error`, `Context() context.Context`, `Name() string`, `Receive() ([]byte, error)`, `ReceiveJSON(v any) error`, `Send([]byte) error`, `SendJSON(v any) error`, `TrySend([]byte) error`, `Window() Window`.

**Frontend (`@wailsio/runtime`):**
- `Stream(name: string): WailsSocket | WebSocket` — raw bytes (`string | ArrayBufferLike | ArrayBufferView | Blob`).
- `JSONStream(name: string): JSONSocket` — automatic `JSON.stringify` on `send()` and `JSON.parse` on `onmessage` `ev.data`.

## 5. Custom IPC `Transport`

`Options.Transport` accepts any implementation of `application.Transport` (e.g. a custom WebSocket server for remote/headless UIs). If the transport also implements `WailsEventListener` (`DispatchWailsEvent(event *CustomEvent)`), Wails forwards emitted events automatically; implementing `TransportHTTPHandler` (`Handler() func(next http.Handler) http.Handler`) mounts HTTP middleware on the asset server.

## 6. Pitfalls

- Intercepting `/wails/*` inside `AssetOptions.Middleware` breaks `@wailsio/runtime` IPC calls (`/wails/runtime`). Only match your own route prefixes and forward everything else to `next`.
- Setting `FRONTEND_DEVSERVER_URL` in production has no effect when built with `-tags production` (`application_production.go` makes `preRun()` a no-op).
- `ServiceOptions.Route` mounts an `http.Handler` service on the asset server; do not forget to implement `http.Handler` on that service struct.
