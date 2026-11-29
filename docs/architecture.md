# Architecture

## Overview

Folio is a local-first photo curation desktop app (`folio`) paired with a standalone, read-only headless HTTP server (`folio-server`) designed to serve external consumers (personal websites, portfolios, blogs, static site generators, or custom clients) behind a deployer-managed tunnel, reverse proxy, and CDN.

## Processes

- `folio` — Wails v3 desktop app (`cmd/folio`). Sole writer of the library database, local thumbnail cache, and public derivative cache. Manages root folder scanning, curation metadata, HiDPI thumbnails, public derivatives, local media streaming via Wails `AssetOptions.Middleware` (`http.ServeContent` with HTTP `Range`, `ETag`, and path-jail validation), and OS service lifecycle for `folio-server`.
- `folio-server` — public read-only HTTP server (`cmd/folio-server`, REST JSON API + pre-generated WebP derivatives, no built-in web UI). Runs as a non-root OS user service (`LaunchAgent` with `UserService: true` on macOS, `systemd --user` on Linux, Windows service) managed by `folio` via `github.com/kardianos/service`, and outlives the desktop app. Receives explicit `-addr`, `-data-dir`, log output path (`~/Library/Logs/Folio/` on macOS), and optional CORS allowlist. TLS, domains, tunnels, and reverse proxies belong to the deployer.

## Data & Storage

- Default data dir: `~/.folio` (resolved via `os.UserHomeDir()`, overridable via `--data-dir` or `FOLIO_DATA_DIR`):
  - `library.db` (`-wal`, `-shm`) — SQLite library index, curation metadata, collections, and FTS5 index.
  - `config.json` — server listen address, CORS origins, thumbnail cache limits, and app settings.
  - `thumbs/` — local desktop HiDPI thumbnails and cached previews; excluded from macOS Time Machine (sticky `tmutil` / `com.apple.metadata:com_apple_backup_excludeItem` xattr without root) and bounded by a configurable cache size limit / LRU eviction.
  - `derivatives/` — metadata-stripped public sRGB WebP derivatives for published collections; excluded from macOS Time Machine by default (user-overridable) so backups stay lean without sacrificing offline-drive availability.
- Local filesystem requirement: `~/.folio` must reside on a local filesystem. SMB, NFS, and cloud-synced folders (such as iCloud Drive) break SQLite WAL `mmap`/`fcntl` locking and must be rejected/warned on startup.
- SQLite via `modernc.org/sqlite` (driver `"sqlite"`, FTS5 built in).
  - Desktop (`cmd/folio`): DSN pragmas `_pragma=journal_mode(WAL)`, `_pragma=synchronous(NORMAL)`, `_pragma=busy_timeout(5000)`, `_pragma=foreign_keys(1)`; `SetMaxOpenConns(1)` and `BEGIN IMMEDIATE` for write transactions.
  - Server (`cmd/folio-server`): `file:...?mode=ro&_pragma=busy_timeout(5000)&_pragma=query_only(1)` (never `immutable=1`), pooled read connections (`SetMaxOpenConns(4)`). The OS user running `folio-server` must retain write permission on `~/.folio` so SQLite can create/update `-shm` when opening a checkpointed WAL DB while `folio` is closed.
- Queries via `sqlc`, paired with a parameterized dynamic filter builder and a Go-side FTS5 query sanitizer for safe multi-facet search.
- Schema evolution: incremental forward-only SQL migrations tracked with `PRAGMA user_version` (embedded `.sql` files) so `asset.uuid`, `collection.share_token`, captions, ratings, and collection order persist across upgrades.
- Library metadata (`title`, `caption`, `alt`, `tags`, `rating`, `pick/reject`, `orientation_override`, `collections`, visibility, opt-in DTO flags) lives in SQLite. XMP sidecars are out of scope.
- Originals are never modified, moved, or deleted.

## Library Roots, Identity & Scanning

- Watched root folders (local or external drives) and virtual `collections` are decoupled. Users browse via disk folder tree, global timeline, or collections.
- RAW and same-name JPEG files are indexed as **separate independent assets** (`1:1` per physical file), tagged with `format`/`mime` so grid badges and format filters distinguish them cleanly.
- Lightroom-style state machine (`online`, `missing`, `offline` root):
  - Offline drive protection: if a watched root path is unmounted or unreachable during a scan, mark the root `offline`, skip the `missing` sweep, and preserve all indexed items, metadata, and generated public derivatives.
  - Incremental rescan uses `size + mtime`. Identity fingerprint uses `xxhash` of head 64KB + tail 64KB + file size:
    - Unseen `(root_id, rel_path)` inside an `online` root → mark asset `missing` (never auto-delete; preserve `uuid`, metadata, and published derivatives until explicitly purged or relocated).
    - New path matching `xxhash` against a **`missing`** asset → move/rename; relink existing record to the new `(root_id, rel_path)` and restore `online` while preserving `uuid`, `rev`, metadata, and derivatives.
    - New path matching `xxhash` against an already **`online`** asset → create a separate duplicate asset instead of hijacking the existing record.
    - Existing `(root_id, rel_path)` with changed `xxhash` → in-place edit/re-export; update hashes/EXIF/dimensions, preserve `uuid` and curation metadata, increment `asset.rev`, and regenerate local thumb + published derivatives.
- Non-destructive logical rotation (`orientation_override` in SQLite) overrides EXIF orientation at render/export time and increments `asset.rev` when changed on a published asset.
- Scanner skips symlinks by default (preventing directory cycles) and ignores system junk (`.DS_Store`, `._*`, `.Trashes`, `.Spotlight-V100`, `.fseventsd`, `Thumbs.db`, `.git`).
- Filesystem watching (`fsnotify`) is deferred (`kqueue` uses one fd per file on macOS).

## Media Pipeline (`CGO_ENABLED=0`)

- Scope (v1): photos first (`JPEG`, `PNG`, `WebP`, `HEIC`, plus camera `RAW` containers such as `CR3`, `RAF`, `ARW`, `NEF`, `DNG`, `CR2`). Video thumbnails and video metadata stripping are deferred to post-v1 (requires external `ffmpeg`).
- Interface-isolated `internal/media` (`MetadataReader`, `ImageDecoder`, `WebPEncoder`):
  - **macOS (`//go:build darwin`)**: `ebitengine/purego` calling native `ImageIO` (`CGImageSource`) + `CoreGraphics` (`CGBitmapContextCreate` with `kCGColorSpaceSRGB`) for hardware-accelerated decoding, EXIF extraction, auto-orientation, downsampling, 10-bit/HDR Gain Map HEIC, camera RAW (`CR3`/`RAF`/`ARW`/`NEF`/`DNG`), and Display P3 (`nclx` + ICC) / AdobeRGB → sRGB conversion.
  - **Windows & Linux (`!darwin`)**: builds cleanly behind the same `internal/media` interfaces (minimal baseline initially; full pure-Go/WASM decoding documented as a future expansion in [docs/technology.md](technology.md)).
  - **WebP encoding & placeholders (cross-platform)**: macOS `ImageIO` decodes WebP but cannot encode it (`CGImageDestination` lacks WebP write support), so `gen2brain/webp` (`wazero` WASM in a bounded worker pool with `sync.Pool` buffer reuse) handles all metadata-stripped sRGB WebP encoding. ThumbHash is computed in pure Go and stored in SQLite.
- Local vs public derivatives:
  - Local desktop grid thumbnails (`thumbs/`): HiDPI-grade (~`800px` long edge, sRGB) generated for indexed assets; Lightbox streams original files (JPEG/PNG/WebP) or cached high-res sRGB previews (HEIC/RAW) via Wails `AssetOptions.Middleware`.
  - Public derivatives (`derivatives/`): pre-generated **only** for assets belonging to `unlisted` or `public` collections, in fixed sRGB metadata-stripped WebP tiers (`sm: 800px`, `md: 1600px`, `lg: 2560px` long edge). No 4K tier in v1.

## Public Surface (`folio-server`)

- `Collection` is the sole publishing unit (`private`, `unlisted`, `public`). Assets outside published collections are never reachable.
- `GET /v1/collections` — lists `public` collections only (`slug`, `token`, `title`, `description`, `cover`, `item_count`, `updated_at`).
- `GET /v1/collections/{tokenOrSlug}` — resolves `public` collections by `slug` or `share_token`, and `unlisted` collections strictly by `share_token`; returns collection metadata and ordered item DTOs.
- `GET /v1/assets/{token}/{uuid}/{rev}/{variant}.webp` — queries SQLite first to confirm `(token, uuid, rev)` belongs to an active `public` or `unlisted` collection, then serves the pre-generated static WebP derivative with `Cache-Control: public, max-age=31536000, immutable` and `ETag`. Updating an asset in-place bumps `{rev}` to bust CDN caches cleanly.
- Allow-list DTOs: never expose local paths, sequential DB IDs, or private tags. Shooting parameters, GPS coordinates, and device serials default to omitted and are included only when explicitly enabled per collection.
- Configurable CORS origin allowlist for browser-side external frontend requests.

## Frontend

- Single Wails desktop frontend at `frontend/` (`pnpm`, single Vite and Panda CSS config; no public web UI).
- SolidJS + Panda CSS (`strictTokens: true`, neutral-only palette + explicit `sizes`/`zIndex` semantic tokens in `frontend/panda.config.ts`); `@ark-ui/solid` introduced when the first interactive primitive needs it.
- Pure-TS justified virtual grid layout (tested via unit tests) with density control and ThumbHash progressive placeholders; keyboard-driven Lightbox culling (`1–5` rating, Pick/Reject, `B` quick-add to target collection); metadata inspector (`Title`, `Caption`, `Alt`, `Tags`, `Format`, sanitized EXIF); drag-and-drop collection ordering and cover selection; FTS5 + multi-facet filtering.
- Navigation: view stack (`push` / `present` / `window`), non-top views kept alive and hidden. One command registry feeds `Cmd+K`, shortcuts, context menus, and native menu/tray events.
- State: Solid signals and stores; no router, no external state library.

## Platforms

macOS first. Windows and Linux stay buildable.

## Contracts & Roadmap

- Contracts: [docs/spec/database.md](spec/database.md), [docs/spec/public-api.md](spec/public-api.md), [docs/spec/storage-and-media.md](spec/storage-and-media.md)
- Phased milestones: [docs/roadmap.md](roadmap.md)
- Tech choices & benchmarks: [docs/technology.md](technology.md)
