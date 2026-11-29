# Technology Choices & Trade-offs

This document records the technical stack decisions for Folio, the constraints driving them, Slice 1 verification targets, and documented alternative paths.

## Hard Constraints

- `CGO_ENABLED=0` for every binary (`folio` and `folio-server`), cross-compilable and reproducible without C toolchains.
- Single-binary desktop shell (`cmd/folio`) embedding `frontend/dist/`.
- `cmd/folio-server` strictly isolated from Wails, frontend, scanning, media decoding/encoding, and DB write code (enforced by `wails3 task check`).

## Desktop Shell & Frontend

| Layer | Choice | Rationale | Alternatives Rejected |
| :--- | :--- | :--- | :--- |
| Desktop Runtime | Wails v3 (`purego` tag) | Native OS webview with small binary footprint, pure-Go macOS bindings via `ebitengine/purego`, `AssetOptions.Middleware` + `http.ServeContent` for fast range-capable local image streaming. | Electron (heavy RAM/bundle), Tauri (adds Rust toolchain alongside Go server). |
| UI Framework | SolidJS | Fine-grained reactivity fits high-frequency virtual grid scrolling, keyboard culling, and selection state without virtual-DOM diff overhead. | React (heavier re-render tuning on dense grids). |
| Styling | Panda CSS (`strictTokens: true`) | Zero-runtime build-time CSS with compile-time token safety enforcing the neutral monochrome palette and explicit layout/layer tokens in `frontend/panda.config.ts`. | Tailwind / ad-hoc CSS (harder to enforce strict token discipline). |
| UI Primitives | `@ark-ui/solid` (on demand) | Accessible headless primitives (dialogs, popovers, selects) styled with Panda tokens, added only when needed. | Custom ARIA widgets from scratch. |
| Grid Virtualization | Pure-TS justified row layout + virtual window | Photography grids need aspect-ratio-preserving rows computed cheaply from SQLite `width`/`height` before images decode; pure-TS math is easily unit-tested with `vitest`. | Fixed-aspect square CSS grid (crops portrait/landscape framing). |

## Storage & Search

| Layer | Choice | Rationale | Notes |
| :--- | :--- | :--- | :--- |
| Data Directory | `~/.folio` (`--data-dir` / `FOLIO_DATA_DIR`) | Transparent, cross-platform location for CLI/service debugging without macOS `~/Library` nesting, `~/Documents` TCC prompts, or Windows `%AppData%\Roaming` sync. | Reject network/cloud-synced paths (SMB/NFS/iCloud); exclude `thumbs/` (and default `derivatives/`) from macOS Time Machine without root; cap `thumbs/` size. |
| Database | `modernc.org/sqlite` (driver `"sqlite"`) | Pure-Go SQLite (`CGO_ENABLED=0`) with WAL mode, `mode=ro` reader support for `folio-server`, and built-in FTS5 support. | `mattn/go-sqlite3` (requires cgo). Set pragmas in DSN URI; writer uses `SetMaxOpenConns(1)` + `BEGIN IMMEDIATE`; `folio-server` requires dir write permission for `-shm` creation. |
| Query Generation | `sqlc` + parameterized filter builder | `sqlc` ensures type-safe CRUD and schema verification; a small parameterized SQL builder + Go FTS5 sanitizer handles optional multi-facet filters safely. | Pure ORM (reflection overhead, opaque SQL). |
| FTS5 Indexing | External content table (`content='assets'`) + SQLite triggers | Avoids duplicating text storage and keeps index synchronized atomically on insert/update/delete. | Independent duplicate FTS table (drift risk). |
| Migrations | `PRAGMA user_version` + embedded `.sql` files | ~30 lines of Go with `embed.FS`, zero external dependencies, preserves `uuid`, `share_token`, and curation metadata across upgrades. | "Rebuild DB on schema change" (breaks external consumer URLs). |

## Media Pipeline (`CGO_ENABLED=0`)

| Concern | Choice | Rationale | Verification Needed in Slice 1 |
| :--- | :--- | :--- | :--- |
| Decode, EXIF, Scaling & Color (macOS `darwin`) | `ebitengine/purego` → `ImageIO` (`CGImageSource`) + `CoreGraphics` (`CGBitmapContext` sRGB) | `ebitengine/purego` is already in `go.mod` with `CGO_ENABLED=0`. `ImageIO` natively decodes Canon `CR3`, Fujifilm `RAF`, Sony `ARW`, Nikon `NEF`, `DNG`, 10-bit/HDR Gain Map `HEIC`, JPEG/PNG/WebP, extracts EXIF, applies orientation, and converts Display P3 (`nclx` + ICC) / AdobeRGB to sRGB via `CoreGraphics`. | Benchmark throughput and RSS on 24MP–45MP HEIC and CR3/RAF/ARW/NEF fixtures; verify premultiplied alpha handling when feeding `gen2brain/webp`. |
| Cross-Platform Interface (`!darwin`) | Build-tag isolated `internal/media` (`darwin` vs `!darwin`) | Keeps Windows and Linux buildable without stalling v1 on pure-Go RAW/Gain Map parsers; full non-macOS media parity can be plugged behind the same interface later. | Verify cross-compilation (`GOOS=linux`, `GOOS=windows`) passes cleanly in CI/checks. |
| WebP Encoding (`CGO_ENABLED=0`) | `gen2brain/webp` (`wazero` WASM in bounded worker pool) | macOS `ImageIO` (`CGImageDestination`) supports decoding WebP but **cannot encode WebP**. `gen2brain/webp` runs deterministic sRGB WebP encoding with metadata stripped across all platforms (`sync.Pool` buffer reuse). | Benchmark 2560px WebP encode throughput and RSS on Apple Silicon; verify output files contain zero EXIF/XMP/ICC chunks. |
| Placeholders | ThumbHash (pure Go) | Compact (~25 bytes), encodes aspect ratio cleanly, decodes client-side in <1ms for smooth progressive rendering in both desktop and external consumers. | Standardize base64 encoding in DTOs. |

## Public Server (`folio-server`)

| Concern | Choice | Rationale |
| :--- | :--- | :--- |
| HTTP Stack | Go stdlib `net/http` (Go 1.22+ method/path routing) | Zero external dependencies, minimal binary, clean graceful shutdown and middleware composition (CORS, logging, security headers). |
| Caching & Cache Busting | Versioned asset URL `/{token}/{uuid}/{rev}/{variant}.webp` + `Cache-Control: public, max-age=31536000, immutable` | Lets CDNs cache derivatives indefinitely while in-place file edits or rotation overrides bump `{rev}` and invalidate immediately; DB verification prevents unauthorized token/UUID mixing. |
| Service Lifecycle | `github.com/kardianos/service` | Installs, starts, and stops `folio-server` cleanly as a non-root macOS `LaunchAgent` (`UserService: true`), Linux `systemd --user`, or Windows service from inside `folio`. |
| Network Exposure | Out of scope (Cloudflare Tunnel / Tailscale / reverse proxy) | Keeps TLS, auth edges, and domain routing decoupled from the local read-only server. |

---

## Decision Log & Future Alternatives

### 2026-11-29: Superseding `bep/imagemeta` vs `evanoberholster/imagemeta` with Route 1 (`purego` `ImageIO`)
- **Why changed**: Investigation showed `bep/imagemeta` reads metadata actively and securely, but lacks RAW embedded JPEG preview extraction as well as Canon `.CR3` and Fujifilm `.RAF` support. `evanoberholster/imagemeta` extracts `CR3` and TIFF-RAW previews, but also lacks `.RAF` support and sees slower upstream maintenance. Meanwhile, hand-rolling ICC v2/v4 + HEIC `nclx`/CICP + HDR Gain Map color conversion in pure Go is error-prone.
- **Selected Route 1**: `darwin` uses `ebitengine/purego` → `ImageIO` / `CoreGraphics` for decoding, EXIF extraction, scaling, and sRGB color conversion; `gen2brain/webp` encodes stripped WebP derivatives; `!darwin` stays buildable behind `internal/media`.
- **Deferred Alternative — Route 2 (Pure-Go Cross-Platform Parity)**: If full Linux/Windows media parity is prioritized later without native APIs, plug `bep/imagemeta` + `github.com/kovidgoyal/imaging` (MIT license, pure-Go ICC v2/v4 + CICP/nclx color management + Lanczos) + lightweight RAW preview container extractors (`evanoberholster/imagemeta` + 4-byte Big-Endian `0x54`/`0x58` `.RAF` JPEG extraction) behind the `!darwin` `internal/media` backend.
- **Deferred Alternative — Route 3 (`wazero` WASM RAW/Metadata Engines)**: If sensor-level RAW demosaicing or universal exotic camera MakerNote parsing becomes necessary, evaluate compiling Rust `rawler` (LGPL-2.1) + `kamadak-exif` to `wasm32-wasip1`, or using `yashikota/exiftool-go` (`zeroperl` + `wazero`) strictly as an isolated fallback for unrecognized formats.
