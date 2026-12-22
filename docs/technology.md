# Technology Choices & Trade-offs

This document records Folio's technical stack choices, constraints, slice verification targets, and documented alternatives.

## Hard Constraints

- `CGO_ENABLED=0` for every Go binary (`folio` and `folio-server`), using the Wails `purego` tag on desktop builds.
- Single-binary desktop shell (`cmd/folio`) embedding `frontend/dist/`.
- `cmd/folio-server` isolated from Wails, frontend, scanning, media, export, and DB write code (enforced by `wails3 task check`).

## Desktop Shell & Frontend

| Layer | Choice | Rationale | Alternatives Rejected |
| :--- | :--- | :--- | :--- |
| Desktop Runtime | Wails v3 (`purego` tag) | Native OS webview, small binary, pure-Go macOS bindings via `ebitengine/purego`, `AssetOptions.Middleware` + `http.ServeContent` for range-capable local preview streaming. | Electron (heavy RAM/bundle), Tauri (adds Rust toolchain alongside Go backend). |
| UI Framework | SolidJS 2.0 (`solid-js`, `@solidjs/web`, `@solidjs/vite-plugin` with Rust/Oxc compiler) | Fine-grained reactivity with first-class async graph and Oxc compilation suits dense virtual grids, keyboard curation, and selection updates without virtual-DOM diff overhead or Babel transforms. | React (heavier re-render tuning on dense grids); SolidJS 1.x + Babel. |
| Styling | Panda CSS (`@pandacss/dev` + `@pandacss/vite`, `strictTokens: true`) | Build-time CSS with compile-time token enforcement for the neutral palette and layout/layer tokens in `frontend/panda.config.ts`. | Tailwind / ad-hoc CSS (harder to enforce strict tokens). |
| UI Primitives & Icons | `@kobalte/core` 2.1 + `@lucide/solid` | Accessible headless primitives (dialogs, popovers, selects, sliders, toasts) with native SolidJS 2.0 support, paired with tree-shaken SVG icons and styled via Panda tokens. | `@ark-ui/solid` (Solid 2.0 support still in `next` pre-release); custom ARIA widgets from scratch. |
| Frontend Toolchain | VoidZero Vite+ (`vite-plus` `vp`: Vite 8 Rolldown, Vitest 5, Oxlint, Oxfmt) + TypeScript 7.0 | Single `vite.config.ts` orchestrating Rolldown bundling, happy-dom unit tests, Rust linting/formatting, and Go-native TypeScript 7 typechecking (`tsc`). | Separate ESLint + Prettier + Babel + TS 5 toolchain. |
| Grid Virtualization | Pure-TS justified row layout + virtual window | Preserves portrait/landscape aspect ratios from SQLite `width`/`height` before decoding; pure-TS math and ThumbHash helpers (`thumbhash`) are unit-tested with Vitest. | Square CSS grid (crops photo framing). |

## Storage & Search

| Layer | Choice | Rationale | Notes |
| :--- | :--- | :--- | :--- |
| Multi-Library Layout | `~/.folio/config.json` + per-library `<libraryDir>/` | Keeps global library registry separate from self-contained library directories (`library.db`, `thumbs/`, `library.json`) without adding `library_id` to every table. | Warns without blocking if opened on SMB/NFS/cloud-synced storage; see [docs/spec/storage-and-media.md](spec/storage-and-media.md). |
| Database | `modernc.org/sqlite` (driver `"sqlite"`) | Pure-Go SQLite (`CGO_ENABLED=0`) with WAL mode and built-in FTS5 (including `trigram`). | `mattn/go-sqlite3` (requires cgo). See [docs/spec/database.md](spec/database.md) for DSN pragmas and pool rules. |
| Queries | `sqlc` (`tools/go.mod`) + parameterized filter builder | Type-safe generated CRUD plus a small parameterized SQL builder for optional multi-facet filters; CLI tools (`sqlc`, `golangci-lint` v2) are isolated in `tools/go.mod` via Go `tool` directives. | ORM (reflection overhead, opaque SQL). |
| Full-Text Search | FTS5 external content (`tokenize='trigram'`) + `< 3` rune `LIKE` fallback | Built-in `trigram` supports CJK and Latin substring search with zero cgo; Go-side `< 3` rune fallback ensures 1–2 character Chinese terms match reliably. | `unicode61` (does not segment CJK text); cgo ICU/jieba tokenizers (violate `CGO_ENABLED=0`). |
| Migrations | `PRAGMA user_version` + embedded `.sql` files | ~30 lines of Go using `embed.FS`, zero extra dependencies, forward-only upgrades preserving `uuid` and curation metadata. | Rebuilding DB on schema change (loses curation work). |

## Media, Preview & Export Pipeline (`CGO_ENABLED=0`)

| Concern | Choice | Rationale | Verification Target |
| :--- | :--- | :--- | :--- |
| Decode, EXIF/XMP, Color & Native Encode (`darwin`) | `ebitengine/purego` → `ImageIO` (`CGImageSource` / `CGImageDestination`) + `CoreGraphics` (`CGBitmapContext` sRGB) | `ebitengine/purego` is already in `go.mod` with `CGO_ENABLED=0`. `ImageIO` decodes 16-bit wide-gamut PNG (Display P3, AdobeRGB, ProPhoto RGB), JPEG, WebP, 10-bit/HDR Gain Map HEIC, TIFF, and camera RAW (`CR3`, `RAF`, `ARW`, `NEF`, `DNG`), reads EXIF + XMP (including PNG `eXIf`/`iTXt`), converts to sRGB via `CoreGraphics`, and encodes JPEG, PNG, and HEIC natively. | **S1 Spike verified (`2026-12-13`, Apple M1 `darwin/arm64`, 4000×3000 → 800px thumb + ThumbHash)**: 16-bit Display P3 PNG `100.2 ms/op` (`~10.0 img/s`), JPEG `25.4 ms/op` (`~39.4 img/s`), HEIC `102.6 ms/op` (`~9.7 img/s`), TIFF `37.0 ms/op` (`~27.0 img/s`), `~4.1–4.6 MB/op` Go heap, process peak RSS `414.2 MB` (including 4000×3000 fixture generation). Premultiplied-to-straight alpha and Orientations `1–8` verified; real camera RAW samples remain for local spot-check. |
| Cross-Platform Interface (`!darwin`) | Build-tag isolated `internal/media` (`darwin` vs `!darwin`) | Keeps core packages platform-agnostic and Windows/Linux buildable without blocking S1–S6 on pure-Go RAW/Gain Map parsers. | Verify `GOOS=linux` and `GOOS=windows` cross-compilation passes in checks. |
| Local `thumbs/` Format (S1–S4) | Native JPEG (native PNG when source has alpha) | Avoids WASM overhead in S1–S4, speeds up ingest and ~2560px Lightbox preview generation, and keeps S1 slim. Disk usage stays bounded by the LRU cache cap. | Verify preview quality and cache eviction under realistic 16-bit PNG libraries in S1–S2. |
| WebP Export (`CGO_ENABLED=0`, S5) | `gen2brain/webp` (`wazero` WASM in bounded worker pool) | macOS `ImageIO` decodes WebP but cannot encode it. Introducing `gen2brain/webp` in S5 adds deterministic metadata-stripped sRGB WebP export across all platforms (`sync.Pool` buffer reuse). | **S5 Benchmark**: Measure 2560px+ WebP export throughput and peak RSS; verify zero EXIF/XMP/ICC chunks in output. |
| Watermark & EXIF Frame Compositing (S6) | Pure-Go image compositing and OpenType/TrueType font rendering (exact library selected before S6) | Keeps watermark and EXIF border layout identical across macOS, Linux, and Windows under `CGO_ENABLED=0`, with bundled fonts and SVG/PNG camera logos. | **S6 Evaluation**: Select a `CGO_ENABLED=0`, license-compatible pure-Go font/drawing library (such as `golang.org/x/image/font/opentype`) before S6 implementation; verify live UI preview parity. |
| Placeholders | ThumbHash (`go.n16f.net/thumbhash` + `thumbhash`) | ~25 bytes, pure Go (`CGO_ENABLED=0`, canonical module path of `github.com/galdor/go-thumbhash`), preserves aspect ratio, populated asynchronously with `800px` grid thumbnails and idle `<=100px` full-library backfill, pushed to the UI via batched events, and decoded client-side in <1ms. | Standard base64 encoding in DB and frontend. |
| Scan & Worker Concurrency | `github.com/cespare/xxhash/v2`, `github.com/google/uuid` (UUIDv7), `golang.org/x/sync` | Fast pure-Go `xxHash64` file fingerprinting, time-ordered immutable `assets.uuid` (RFC 9562), and bounded worker pools (`errgroup`/`semaphore`). | Hand-rolled hash/UUID/worker-pool boilerplate. |

## Deferred: Public Server (`folio-server`, S7+)

| Concern | Planned Choice | Rationale |
| :--- | :--- | :--- |
| HTTP Stack | Go stdlib `net/http` (Go 1.22+ routing) | Zero external dependencies, minimal binary, clean graceful shutdown. |
| Service Lifecycle | `github.com/kardianos/service` | Non-root macOS `LaunchAgent` (`UserService: true`), Linux `systemd --user`, or Windows service. |
| Data Source | Live read-only SQLite vs. atomic static snapshot | To be re-evaluated before S7+ (see [docs/ideas.md](ideas.md)). |

---

## Decision Log & Alternatives

### 2026-12-22: S3b Hybrid FTS5 Trigram / LIKE Search, Multi-Facet Query Builder, and Scroll Stability
- **Parameterized dynamic query builder (`internal/store/search.go`)**: Replaced `ListAssets`/`ListAssetsByTag` with one unified `QueryAssets` path over `store.OpenReader`. Splits whitespace/full-width-space terms (`\x00`-stripped, deduplicated, capped at 32) into `>= 3` rune FTS5 `trigram` literal phrases (`"term"` joined with implicit `AND` to neutralize operators and punctuation) and `1–2` rune parameterized `LIKE '%term%' ESCAPE '\'` predicates across `filename`, `title`, `caption`, `alt`, and `tags_text`. Multi-facet filters combine root, format (`IN`), rating threshold (`>=`), pick status (`IN`), multi-tag (`AND` via `EXISTS`/`IN` subqueries), and timezone-local capture-year nanosecond bounds (`idx_assets_captured`), while `ListFacetOptions` computes format and capture-year counts via a single parameterized year-bounds CTE (`<= 100`-year span) with a Go-side fallback for wider ranges.
- **10,000-asset query benchmark (`2026-12-22`, Apple M1 `darwin/arm64`)**: `FTS5_CJK3` `0.366 ms/op`, `LIKE_CJK2` `8.04 ms/op`, `MixedCJKAndFacets` `0.729 ms/op`, and `ListFacetOptions` `3.92 ms/op` (zero schema migrations added).
- **Debounced IME-safe search, Kobalte facet popovers, and pre-filter scroll bookmark**: `SearchInput` isolates CJK IME composition (`120ms` typing debounce, `60ms` post-composition flush, `0ms` on `Enter`/`Esc`), `librarySnapshot.ts` cancels superseded `CancellablePromise` calls cleanly, `FilterBar` renders a `40px` collapsible chrome bar with origin-aware Kobalte popovers, and `gridFlip.ts` preserves `viewKey` across filter refinements while capturing a pre-filter scroll bookmark (surviving even 0-result `<PhotoGrid>` unmounts) and anchoring surviving visible/selected tiles with WAAPI FLIP.

### 2026-12-22: S3a Multi-Select Model, Flat Tags Sync, and Unified Command Registry
- **Selection set projection and CSS-only tile check circles**: Replaced single-ID selection in `workspace.store.ts` with an immutable `SelectionState` (`ids` set, `anchorId`, and `leadId`) projected through `createProjection` in `PhotoGrid` so range or toggle changes update only touched tiles. Added bottom toolbar space on the scroll surface instead of `computeJustifiedLayout` so entering multi-select keeps row geometry and WAAPI FLIP caches intact, and rendered tile check circles with CSS pseudo-elements to keep online tiles free of inline SVGs.
- **Transactional `assets.tags_text` sync and non-persistent Undo toasts**: `internal/library/tags.go` normalizes tag names (case-preserving display, case-insensitive uniqueness), updates `tags` and `asset_tags` inside `BEGIN IMMEDIATE`, and rewrites `assets.tags_text` only for rows whose joined text changed so SQLite FTS5 `trigram` triggers stay aligned without a schema migration. Multi-select batch tag and triage actions push in-memory Undo callbacks into `Toast` with a sequence counter (`persistent={false}`) and never delete original disk files when purging `missing` records.
- **Unified `CommandRegistry` over `tinykeys`**: Replaced `frontend/src/app/shortcuts.ts` with `frontend/src/lib/commandRegistry.ts` and `frontend/src/features/commands/folioCommands.ts` to drive global shortcuts (with IME composition, repeat, and modal/editable target guards), grid and sidebar context menus, and `BatchActionBar` actions from one definition per command.

### 2026-12-21: S2 Lightbox Preview Pipeline, Custom StarRating, and Inspector Editing
- **`2560px` sRGB preview cache & scheduler preemption**: On-demand `preview` generation encodes `2560px` sRGB JPEG Q90 (or PNG when alpha is present) into `<libraryDir>/thumbs/` and uses an atomic direct-copy fast path for upright `<=2560px`, `<=8 MiB` sRGB JPEG/WebP sources, served through `AssetOptions.Middleware` (`/thumbs/<lib>/<uuid>/<rev>/preview`) while preempting background idle work in `MediaScheduler`. Rejected decoding full-resolution RAW/16-bit masters synchronously on every Lightbox open.
- **Custom roving-tabindex `StarRating` over `@kobalte/core/rating`**: Built `frontend/src/ui/StarRating.tsx` directly on the button radiogroup contract instead of wrapping `@kobalte/core/rating`, because `@kobalte/core/rating` sets `tabindex="-1"` across all items when rating is `0` and ignores re-clicks on the active star to clear back to `0`.
- **Progressive Lightbox & SolidJS `UNCOMMITTED_INPUT_OVERWRITTEN` isolation**: Renders ThumbHash -> `800px` fallback -> `2560px` preview (unmounting the `800px` fallback immediately on `2560px` `onLoad` so alpha PNGs never double-composite), aborts in-flight `<For>` preview elements on rapid switches, limits predecode to `16` entries at concurrency `2`, animates open/close via WAAPI FLIP from Grid tile rects, and isolates `Title`/`Caption`/`Alt` in local draft signals flushed on selection switch.

### 2026-12-16: SQLite Dual Pools & Indexes, Batched ThumbHash Persistence, and SolidJS 2.0 Grid Reactivity
- **SQLite read/write separation & migration `002`**: Added migration `002_assets_query_indexes.sql` (`idx_assets_root_captured`, `idx_assets_root_status_captured`, partial `idx_assets_missing_thumbhash`, dropping `idx_assets_root_status`) and a per-session WAL read-only pool (`store.OpenReader`, `MaxOpenConns(4)`) alongside narrow grid/scan/thumb SQL projections instead of sharing the single `MaxOpenConns(1)` writer pool or scanning full `SELECT *` asset rows.
- **`MediaScheduler` async ThumbHash batching & paginated queues**: Unblocked `prioHigh` HTTP callers before SQLite persistence by routing ThumbHash updates through a shared asynchronous batch writer (flushing at batch size >= 16, 400ms timer, or worker exit) and keyset-paginating `prioLow`/`prioIdle` refilling instead of issuing per-thumbnail synchronous `BEGIN IMMEDIATE` commits or queuing full-root ID slices up front.
- **SolidJS 2.0 `thumbhashById` store & `createProjection` selection**: Kept `assets` as an immutable `AssetDTO[]` for zero-proxy layout math while moving incremental ThumbHash updates into a fine-grained `createStore<Record<number, string>>` and tile selection into `createProjection` instead of wrapping the entire asset list in a deep Store proxy or cloning O(N) arrays on every ThumbHash batch.

### 2026-12-15: Kobalte Retained & `tinykeys` Shortcuts
- **UI primitives re-evaluated**: Kept `@kobalte/core` after reconsidering `@ark-ui/solid`; UI primitives in `frontend/src/ui/` wrap Kobalte components (including Toast and Alert) instead of raw HTML controls or custom widgets.
- **Keyboard shortcuts**: Added `tinykeys` 4 (MIT, ~1 kB, zero dependencies) for declarative shortcut tables with cross-platform `$mod` and `event.key`/`event.code` matching. A small guard wrapper filters editable targets, IME composition, and open dialogs, which `tinykeys` does not handle. Rejected hand-written `keydown` matching.

### 2026-12-13: SolidJS 2.0, Kobalte, Vite+, TypeScript 7.0 & Isolated `tools/go.mod`
- **Frontend stack upgrade**: Upgraded from SolidJS 1.9 + Babel (`vite-plugin-solid`) + TS 5.9 to SolidJS 2.0 (`solid-js`, `@solidjs/web`, `@solidjs/vite-plugin` using the Rust/Oxc compiler) and Go-native TypeScript 7.0 (`tsc`).
- **UI primitives**: Adopted `@kobalte/core` 2.1 + `@lucide/solid` instead of `@ark-ui/solid` because `@kobalte/core` already ships stable SolidJS 2.0 support while Ark UI v6 remains in pre-release.
- **Unified frontend tooling**: Adopted VoidZero Vite+ (`vite-plus`, configured via `pnpm-workspace.yaml` `overrides` for pnpm v12) and native `@pandacss/vite` to unify Vite 8 (Rolldown), Vitest 5, Oxlint, and Oxfmt inside `frontend/vite.config.ts`.
- **Go tooling isolation & S1 runtime dependencies**: Isolated `sqlc` and `golangci-lint` v2 in `tools/go.mod` using Go `tool` directives so `cmd/folio` and `cmd/folio-server` dependency graphs stay clean. Approved S1 pure-Go runtime dependencies (`modernc.org/sqlite`, `cespare/xxhash/v2`, `google/uuid`, `galdor/go-thumbhash`, `golang.org/x/sync`) for addition when `internal/store`, `internal/library`, and `internal/media` land.

### 2026-12-07: Desktop-First Pivot, Multi-Library, CJK Search & Export Architecture
- **Workflow shift**: Aligned primary design to managing Lightroom/Photoshop finished outputs (primarily PNG, plus broad format support) with flat tags, collections, multi-format export, and watermarks/EXIF frames; deferred `folio-server` to S7+.
- **Multi-library**: Adopted independent library directories (`<libraryDir>/library.db` + `thumbs/`) indexed by `~/.folio/config.json` instead of a single global DB or `library_id` partitioning.
- **Zero-WASM S1–S4**: Changed local `thumbs/` storage from WebP to native JPEG (PNG for alpha) so `gen2brain/webp` enters only in S5 (WebP export).
- **CJK search**: Switched FTS5 tokenizer from `unicode61` to SQLite's built-in `trigram` with a Go-side `< 3` rune parameterized `LIKE` fallback.
- **Metadata-stripped export**: Standardized S5 multi-format export to strip all file metadata by default across JPEG, PNG, HEIC, and WebP, avoiding a four-format pure-Go EXIF writer in S5; selective EXIF write-back is deferred to [docs/ideas.md](ideas.md).

### 2026-11-29: Selecting Route 1 (`purego` `ImageIO`) over Pure-Go Metadata/RAW Parsers
- **Why changed**: `bep/imagemeta` lacks RAW embedded JPEG preview extraction plus Canon `.CR3` and Fujifilm `.RAF` support; `evanoberholster/imagemeta` also lacks `.RAF` support; hand-rolling ICC v2/v4, HEIC `nclx`/CICP, and HDR Gain Map conversion in pure Go is error-prone.
- **Selected Route 1**: `darwin` uses `ebitengine/purego` → `ImageIO` / `CoreGraphics`; `!darwin` stays buildable behind `internal/media`.
- **Deferred Alternative — Route 2 (Pure-Go Cross-Platform Parity)**: Plug `bep/imagemeta` + `github.com/kovidgoyal/imaging` (MIT, pure-Go ICC v2/v4 + CICP/nclx + Lanczos) + RAW preview extractors (`evanoberholster/imagemeta` + `.RAF` JPEG offset extraction) behind the `!darwin` backend.
- **Deferred Alternative — Route 3 (`wazero` WASM RAW/Metadata Engines)**: Evaluate Rust `rawler` (LGPL-2.1) + `kamadak-exif` compiled to `wasm32-wasip1`, or `yashikota/exiftool-go` (`zeroperl` + `wazero`) as an isolated fallback if sensor-level RAW demosaicing or exotic MakerNote parsing becomes necessary.
