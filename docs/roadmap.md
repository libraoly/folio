# Roadmap

Folio grows in layered, runnable milestones. Each slice ends in a working product before the next layer begins.

## Current Status

| Field | State |
| :--- | :--- |
| **Active Stage** | **Milestone 0 Complete → Starting Slice 1** |
| **Next Immediate Work** | Commit docs & `docs/spec/` baseline → `001_init.sql` + `sqlc` → `internal/media` `darwin` `purego` `ImageIO` + `gen2brain/webp` spike |
| **Last Updated** | 2026-11-29 |

---

## Milestone 0: Scaffold (Completed)

- [x] Wails v3 + SolidJS + Panda CSS (`strictTokens: true`, neutral palette) desktop shell in `cmd/folio` and `frontend/`
- [x] Minimal read-only HTTP server in `cmd/folio-server` with `/healthz` and graceful shutdown
- [x] Cross-platform Taskfiles (`Taskfile.yml`, `build/`) and boundary check (`wails3 task check`) ensuring `folio-server` never imports Wails or frontend code

---

## Slice 1: Local Indexer, Media Pipeline & High-Quality Viewer

**Goal**: Index local or external photo folders safely into SQLite and browse them in a crisp HiDPI justified virtual grid and Lightbox.

### Deliverables
- **Engineering Baseline & Contracts**
  - [ ] Install and configure `sqlc` (`sqlc.yaml`) and `golangci-lint` (`.golangci.yml`).
  - [ ] Expand `Taskfile.yml` `check` target to enforce `CGO_ENABLED=0 go vet -tags purego ./...` and `CGO_ENABLED=0 go test -tags purego ./...` alongside `typecheck` and `folio-server` boundary checks.
  - [ ] Add `vitest` to `frontend/` for pure-TS justified layout and query-builder tests.
- **Database & Migrations (`internal/store`)**
  - [ ] Implement `~/.folio` data-dir resolver (`--data-dir` / `FOLIO_DATA_DIR`), local-FS check, and macOS Time Machine exclusion for `thumbs/` (and default `derivatives/`).
  - [ ] Implement `PRAGMA user_version` forward migration runner + embedded `001_init.sql` matching [docs/spec/database.md](spec/database.md).
  - [ ] Core tables: `roots`, `assets`, `asset_exif`, `fts_assets` (external content + sync triggers), plus `sqlc` repository layer.
- **Scanner & Identity (`internal/library`)**
  - [ ] Add/remove watched root folders; mark unreachable/unmounted external drives `offline` without losing records or published derivatives.
  - [ ] Index RAW and same-name JPEG as separate independent assets with `format`/`mime` metadata.
  - [ ] Implement Lightroom-style state machine (`online` / `missing` / `offline`), incremental `size + mtime` fast path, `xxhash` (head 64KB + tail 64KB + size) move matching strictly against `missing` assets, and in-place overwrite handling (preserve `uuid`, bump `rev`).
  - [ ] Skip symlinks by default and ignore system junk (`.DS_Store`, `._*`, `.Trashes`, `.Spotlight-V100`, `.fseventsd`, `Thumbs.db`).
- **Media & Color Pipeline (`internal/media`)**
  - [ ] **Slice 1 Spike**: Build fixture corpus (Display P3 HEIC, HDR Gain Map HEIC, AdobeRGB JPEG, Orientation `1–8`, Canon `CR3`, Fujifilm `RAF`, Sony `ARW`, Nikon `NEF`, `DNG`, GPS/serial EXIF samples) and benchmark `darwin` `purego` `ImageIO`/`CoreGraphics` sRGB decode + `gen2brain/webp` throughput and peak RSS. Record findings in [docs/technology.md](technology.md).
  - [ ] Bounded worker pool generating ~`800px` HiDPI sRGB local grid thumbnails (`thumbs/`), high-res Lightbox previews (HEIC/RAW), and pure-Go ThumbHash placeholders; keep `!darwin` buildable behind the `internal/media` interfaces.
  - [ ] Enforce configurable thumbnail cache size cap / LRU cleanup and manual purge.
- **Desktop UI — Browse & Inspect (`frontend/`)**
  - [ ] Wails `AssetOptions.Middleware` streaming local grid thumbs and Lightbox originals/previews via `http.ServeContent` (Range + ETag + path-jail check).
  - [ ] Complete `panda.config.ts` `sizes` and `zIndex` tokens; build sidebar (`All Photos`, `Folders`, offline root badge, missing asset indicator).
  - [ ] Pure-TS aspect-preserving justified virtual grid with density slider, format badges (`RAW` / `JPEG` / `HEIC`), and smooth ThumbHash transitions.
  - [ ] Lightbox / Loupe view with arrow navigation, logical non-destructive orientation override, and initial EXIF readout.

**Done when**: You can point Folio at a real folder of mixed JPEG/HEIC/CR3/RAF/ARW photos (including an external SSD), unplug/replug the drive, overwrite or move a photo, and scroll thousands of photos smoothly at 60fps Retina sharpness with accurate sRGB color.

---

## Slice 2: Curation, Search & Collections

**Goal**: Turn the browser into a fast photography curation workspace for organizing collections and preparing publishable sets.

### Deliverables
- **Fast Curation & Batch Editing**
  - [ ] Keyboard triage in grid & Lightbox: `1–5` ratings, `P` Pick / `X` Reject / `U` Unflag, `B` quick-add to active target collection, non-destructive `90°` rotate (`orientation_override`).
  - [ ] Multi-select grid selection and batch actions (rate, tag, add/remove collection, relocate/purge `missing` entries).
  - [ ] Inspector panel for `Title`, `Caption`, `Alt-text`, `Tags`, and sanitized EXIF summary.
- **Search & Filtering**
  - [ ] SQLite FTS5 search with Go-side query sanitization across filename, `title`, `caption`, `alt`, and `tags`.
  - [ ] Multi-facet filter bar: folder/root, collection, file format (`RAW` / `JPEG` / `HEIC` / etc.), rating threshold, Pick/Reject state, tag, capture year.
- **Virtual Collections & Command Registry**
  - [ ] Schema migration (`002_collections.sql` if split from `001`) + CRUD for `collections` (`slug`, `share_token`, `description`, `cover_asset_id`).
  - [ ] Drag-and-drop manual item ordering inside a collection.
  - [ ] Visibility modes (`private`, `unlisted`, `public`), `share_token` rotation, and per-collection DTO opt-in toggles (shooting metadata, GPS coordinates, device serials — all off by default).
  - [ ] Command registry integration (`Cmd+K` palette, shortcuts, context menus).

**Done when**: You can import a trip folder, filter/cull the top 20 shots with keyboard shortcuts, write captions/alt-text, arrange their order in a collection, and toggle visibility and metadata disclosure settings.

---

## Slice 3: Public Derivatives & `folio-server` Headless API

**Goal**: Pre-generate stripped WebP variants for published collections and serve them reliably to external sites, portfolios, blogs, or custom clients.

### Deliverables
- **Derivative Pipeline (`internal/publish`)**
  - [ ] Background derivative generator triggered when assets enter `unlisted` / `public` collections (and on in-place edits or `orientation_override` changes of published assets).
  - [ ] Fixed sRGB metadata-stripped WebP tiers (`sm: 800px`, `md: 1600px`, `lg: 2560px`) stored under `~/.folio/derivatives/` via `gen2brain/webp`.
  - [ ] Derivative garbage collection when an asset leaves all published collections or an `rev` is superseded (strictly preserving derivatives for `offline` roots).
- **`folio-server` Public Endpoints (`cmd/folio-server`)**
  - [ ] Read-only SQLite open (`mode=ro`, `query_only=1`, `busy_timeout=5000`, pooled connections); integration test verifying open succeeds while `folio` is closed and while `folio` writes concurrently.
  - [ ] `GET /v1/collections`, `GET /v1/collections/{tokenOrSlug}`, and `GET /v1/assets/{token}/{uuid}/{rev}/{variant}.webp` matching [docs/spec/public-api.md](spec/public-api.md), including SQLite verification of `(token, uuid, rev)` before serving WebP files.
  - [ ] Configurable CORS origin allowlist, `Cache-Control: public, max-age=31536000, immutable`, `ETag`, and `If-None-Match` (`304`).
- **OS Service Management & Packaging**
  - [ ] Integrate `github.com/kardianos/service` (`UserService: true` LaunchAgent on macOS, `systemd --user` on Linux, Windows service) with log redirection to `~/Library/Logs/Folio/` and automatic executable-path repair if `.app` moves.
  - [ ] Package `folio-server` inside `build/darwin/Taskfile.yml` `.app` bundle and sign both binaries cleanly.
  - [ ] Desktop settings & diagnostics panel: configure listen address, CORS origins, inspect service health, copy public collection URLs / `curl` commands, and preview sanitized JSON output.

**Done when (v1 Daily-Driver Release)**: External clients (sites, portfolios, blogs, or scripts) fetch collections and responsive `srcset` WebP images from `folio-server` over a Tunnel/CDN, keep working when the desktop app closes or external photo drives are unplugged, and reflect edited captions or re-exported photos cleanly.

---

## Post-v1 (Deferred)

- Full cross-platform pure-Go/WASM media pipeline parity (Route 2 `bep/imagemeta` + `kovidgoyal/imaging` + RAW preview extractors, or Route 3 `wazero` `rawler` / `exiftool-go`) for non-macOS hosts.
- System tray residency and periodic background rescanning.
- Video support via external `ffmpeg` (thumbnails, metadata stripping, public video streaming).
- Smart / rule-based collections (e.g., auto-sync by rating + tag).
- Static bundle export mode for zero-runtime SSG deployments.
- Optional XMP sidecar interop (only if a concrete workflow requires it).
