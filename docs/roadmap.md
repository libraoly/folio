# Roadmap

Folio grows in thin, independently usable vertical slices. Every slice ends in a runnable desktop application before the next layer begins. Deferred ideas outside S1–S6 live in [docs/ideas.md](ideas.md).

Each slice's Deliverables define its scope; every deliverable must be implemented. "Done when" is the acceptance check run after the deliverables are complete. It does not replace or narrow the deliverables, and passing it with deliverables still open does not complete the slice. Every "Done when" also includes interaction acceptance: cancelling a running task, quitting and reopening the app mid-task, and keeping scroll position and selection while data updates must behave correctly for whatever the slice adds.

## Current Status

| Field | State |
| :--- | :--- |
| **Active Stage** | **S6 + Calm Craft v2 Complete (Desktop Complete → S7+ Public Publishing Deferred)** |
| **Next Immediate Work** | Desktop curation, optical inspection, and export slices complete; S7+ (`folio-server`) or S8+ (WebGL/Canvas high-speed grid) ready when prioritized |
| **Last Updated** | 2026-12-26 |

---

## Milestone 0: Scaffold (Completed)

- [x] Wails v3 + SolidJS + Panda CSS (`strictTokens: true`, neutral palette) desktop shell in `cmd/folio` and `frontend/`
- [x] Minimal read-only HTTP server scaffold in `cmd/folio-server` with `/healthz` and graceful shutdown
- [x] Cross-platform Taskfiles (`Taskfile.yml`, `build/`) and boundary check (`wails3 task check`)

---

## S1: Add Folders & Browse

**Goal**: Open or switch independent libraries, index local or external photo folders safely into SQLite, and browse them in a crisp HiDPI justified virtual grid.

### Deliverables
- **Engineering Baseline**
  - [x] Install and configure `sqlc` (`sqlc.yaml` + `tools/go.mod`), `golangci-lint` v2 (`.golangci.yml` + `tools/go.mod`), and frontend Vite+ (`vitest`, `oxlint`, `oxfmt`) + SolidJS 2.0 + TypeScript 7.0.
  - [x] Expand `Taskfile.yml` `check` target to run frontend checks/tests, `CGO_ENABLED=0 go vet -tags purego ./...`, `golangci-lint`, `CGO_ENABLED=0 go test -tags purego ./...`, and `folio-server` boundary checks.
- **Multi-Library Storage & Schema (`internal/store`, `internal/library`)**
  - [x] Implement `~/.folio/config.json` library registry, auto-created default library (`~/.folio/libraries/default/`), library create/open/switch lifecycle, non-blocking local-FS advisory warning, and macOS Time Machine exclusion on `<libraryDir>/thumbs/`.
  - [x] Implement `PRAGMA user_version` forward migration runner and embedded `001_init.sql` matching [docs/spec/database.md](spec/database.md).
  - [x] Implement root folder management (reject nested/overlapping roots, relocate root, rebind missing asset, confirmation before root removal) and the two-phase `xxhash` scanner state machine (`online` / `missing` / `offline` root).
- **Media Pipeline & Local Thumbnails (`internal/media`)**
  - [x] **S1 Spike**: Test fixture corpus (16-bit Display P3 / AdobeRGB PNGs, JPEG, HEIC, Orientation `1–8`, TIFF, premultiplied alpha, EXIF/GPS/serials) against `darwin` `purego` `ImageIO`/`CoreGraphics` sRGB decode + native JPEG/PNG/HEIC encode; record throughput and peak RSS in [docs/technology.md](technology.md) (real camera `CR3`/`RAF`/`ARW`/`NEF`/`DNG` samples remain for local spot-check).
  - [x] Three-tier `MediaScheduler` bounded worker pool handling on-demand `~800px` native JPEG (or PNG for alpha) grid thumbnails, 200-asset background prewarm, and idle full-library `<=100px` ThumbHash backfill with incremental UI updates (`folio:thumbhashes-updated`), shutdown pending-hash flush, and `thumbhash_failed_rev` skip tracking (`003_thumbhash_failed_rev.sql`); keep `!darwin` buildable behind `internal/media` interfaces; enforce `thumbs/` LRU disk cap and manual purge.
- **Desktop UI — Browse (`frontend/`)**
  - [x] Wails `AssetOptions.Middleware` streaming cached thumbnails via `http.ServeContent` (`Range`, `ETag`, path-jail check).
  - [x] Complete `panda.config.ts` `sizes` and `zIndex` tokens; build sidebar (`All Photos`, `Folders`, library switcher, offline root badge, missing asset indicator) and unified top-bar Activity control (`folio:scan-batch`, `folio:prewarm-changed`, `folio:thumbhash-progress`).
  - [x] Pure-TS aspect-preserving justified virtual grid with density slider, format badges (`PNG` / `JPEG` / `HEIC` / `RAW`), and ThumbHash transitions.

**Done when**: You can create or switch libraries, add a real folder of LR/PS-exported PNGs alongside JPEG/HEIC/RAW photos (including on an external SSD), unplug/replug the drive, move or re-export a photo, and scroll thousands of photos smoothly at 60fps with accurate sRGB color.

**Known limitations**: Very fast scrolling and scrollbar dragging can still expose blank grid regions despite ThumbHash placeholders (addressed in S8+). Unplugging and replugging an external drive has not yet been recorded as verified on real hardware.

---

## S2: Lightbox & Metadata Editing

**Goal**: Inspect photos in detail at high resolution, view and supplement EXIF shooting parameters, and edit core photo metadata.

### Deliverables
- **High-Res Lightbox Previews (`internal/media`, `internal/library`, `internal/desktop`, `frontend/`)**
  - [x] Generate and cache ~`2560px` sRGB Lightbox previews in `thumbs/` (JPEG Q90, PNG for alpha, and direct-copy fast path for upright `<=2560px` & `<=8 MiB` sRGB JPEG/WebP) via `MediaScheduler` priority preemption; stream via `AssetOptions.Middleware` (`/thumbs/<lib>/<uuid>/<rev>/preview`).
  - [x] Lightbox viewer with zero-blank progressive `800px`→`2560px` loading (unmounting `800px` fallback on load and aborting stale requests on rapid navigation), virtualized `68px` `Filmstrip`, `16`-entry neighbor predecode cache, WAAPI FLIP open/close transitions, `Fit`↔`100%` zoom & pointer pan (`Z`/double-click), persistent `Tab` `0ms` chrome toggle across navigation, and keyboard navigation (`ArrowLeft`/`ArrowRight`/`Esc`).
- **Metadata & EXIF Overrides (`internal/store`, `internal/library`, `internal/desktop`, `frontend/`)**
  - [x] User-triggered Browse Inspector (`280px` desktop dock / `<1024px` overlay drawer, closed by default and decoupled from selection) and collapsed-by-default Lightbox Inspector (`I` / toolbar toggle) with `50ms` debounced detail fetch, `Title`/`Caption`/`Alt` draft isolation and flush on selection change, `1–5` star ratings, and `Pick`/`Reject`/`Unflag` (`P`/`X`/`U` `0ms` optimistic triage with rollback in Grid and Lightbox).
  - [x] Display extracted EXIF/XMP parameters (`asset_exif`) and support inline single-row editing, `Hide in frame` toggles, and `Restore` in `asset_exif_overrides` (including `captured_at` sync to `assets.captured_at`), keeping `File Modified` separated from `Captured`.

**Done when**: You can open any 16-bit PNG or RAW photo in Lightbox without lag or color shift, inspect and fill in missing camera/lens/date parameters without touching the file, and rate or annotate photos quickly.

---

## S3a: Multi-Select, Flat Tags & Batch Actions

**Goal**: Select many photos at once and tag, rate, or flag them in one action, with every action reachable from one command registry.

### Deliverables
- **Selection Model (`frontend/`)**
  - [x] Replace the single `selectedAssetId` with a selection set plus anchor (click, `Shift`-range, `Cmd`-toggle, `Cmd+A`), shared by grid keyboard navigation, S2 `P`/`X`/`U` triage, and batch actions.
- **Flat Tags & Batch Editing**
  - [x] CRUD for `tags` and `asset_tags` keeping `assets.tags_text` synchronized inside transactions.
  - [x] Batch actions on the selection (add/remove tags, rate, flag, relocate/purge `missing` entries).
- **Command Registry (`frontend/`)**
  - [x] Unified command registry driving keyboard shortcuts (replacing direct bindings in `frontend/src/app/shortcuts.ts`), grid and sidebar context menus, and batch actions, so each action is defined once.

**Done when**: You can multi-select photos with mouse and keyboard, batch-tag them with Chinese and English tags, rate or flag them, and trigger the same action from a shortcut or a context menu with identical results. Batch operations on large selections keep the grid responsive, and the selection and scroll position survive thumbnail and metadata updates.

---

## S3b: CJK Search & Multi-Facet Filtering

**Goal**: Locate any photo immediately using CJK/Latin substring search and multi-facet filters.

### Deliverables
- **Search & Multi-Facet Filtering**
  - [x] SQLite FTS5 `trigram` search across `filename`, `title`, `caption`, `alt`, and `tags_text` with Go-side query sanitization and automatic `< 3` rune parameterized `LIKE` fallback for 1–2 character Chinese terms.
  - [x] Filter bar: root folder, format, rating threshold, pick/reject status, tag, and capture year.

**Done when**: You can locate any subset immediately via short Chinese substrings and combined facet filters. Changing a query or filter keeps the grid stable: no jump to the top unless the result set requires it, the selection is kept for assets still in the result, and clearing the filter restores the previous scroll position.

---

## S4: Share Curation & Collections

**Goal**: Curate ordered collections of photos ready for batch export (and future web publishing), and reach any command from Cmd+K.

### Deliverables
- **Collections (`internal/store`, `frontend/`)**
  - [x] CRUD for `collections` and `collection_items` (sidebar list, title, description, cover asset selection).
  - [x] Quick-add shortcut (`B`) to add selected photos to the active target collection.
  - [x] Reordering spike before implementation: decide whether ordering happens in the justified layout or in a uniform-grid/list ordering mode, and select a SolidJS 2.0-compatible drag library (ask before adding the dependency; record the decision in [docs/technology.md](technology.md)).
  - [x] Drag-and-drop manual item ordering inside a collection.
- **Command Palette**
  - [x] Context-aware `Cmd+K` palette over the S3a command registry (`0ms` open snapshot freeze, dual-bucket `localStorage` Frecency + Query Affinity ranking with `palette.resetRanking`, state-aware demotion, danger-action guards, 8-per-group empty-search `Navigation` truncation, merged `Set Rating…` sub-view with `0`–`5` direct keys and inline `rate N`, `⌘↵`/`Tab` entity actions, `>`/`@`/`#`/`/` prefix scopes, zero-result collection/tag creation, and `⇧⌘P` pinning).

**Done when**: You can group selected photos into named collections, arrange their display order, set covers, and switch between collections and folders from the sidebar or `Cmd+K`. Dragging tracks the pointer without lag, neighbours make room smoothly, and cancelling a drag with Esc restores the original order.

---

## S5: Multi-Format Export

**Goal**: Export single photos, multi-selections, or entire collections cleanly to JPEG, PNG, HEIC, or WebP with consistent sRGB color and stripped file metadata.

### Deliverables
- **Pure-Go Export Pipeline (`internal/export`, `internal/media`)**
  - [x] Add `ImageEncoder` capability declaration (`SupportedFormats()`), macOS `ImageIO` JPEG/PNG/HEIC encoder, and introduce `gen2brain/webp` (`wazero` WASM in bounded worker pool) for cross-platform WebP encoding (ask before adding dependency; benchmark and record in [docs/technology.md](technology.md)).
  - [x] Export orchestrator supporting single asset, multi-selection, and entire collection targets; configurable max long-edge resize (never upscale), quality, and filename template; strip all file metadata across all four formats by default.
  - [x] Run export as a background job type on the existing `MediaScheduler` and scan-queue task model (progress events, cancellation, top-bar progress) at a priority that never starves visible-grid thumbnails; no separate worker pool.
- **Desktop Export UI (`frontend/`)**
  - [x] Export dialog exposing supported formats, sizing, quality, destination picker, filename pattern, and progress/cancellation feedback.

**Done when**: You can export a collection of 16-bit PNGs to JPEG, PNG, HEIC, or WebP in one batch with accurate sRGB color, zero leaked EXIF/GPS/serial metadata, and untouched originals. Cancelling mid-export stops work promptly and leaves no partial files, quitting mid-export does not corrupt the library, and the grid stays responsive while an export runs.

---

## S6: Watermarks & EXIF Photo Frames

**Goal**: Composite text/PNG logo watermarks and shooting-parameter border frames onto exported images with accurate live preview.

### Deliverables
- **Pure-Go Compositing Engine (`internal/export`)**
  - [x] Evaluate and add a `CGO_ENABLED=0` pure-Go OpenType/TrueType font and drawing library (ask before adding dependency; record choice in [docs/technology.md](technology.md)).
  - [x] Text watermark and PNG logo watermark: percentage-of-short-edge sizing, 9-grid anchor positioning, margin, and opacity.
  - [x] Built-in EXIF border frame templates rendering effective shooting metadata (`asset_exif_overrides` → `asset_exif`), cleanly omitting missing or user-cleared fields.
- **Live Preview (`frontend/`)**
  - [x] Live watermark and EXIF frame preview inside the export dialog rendered by the same Go compositor at preview size and streamed through `AssetOptions.Middleware`, so preview and full-resolution output share one layout implementation (no separate frontend Canvas layout).

**Done when**: You can preview and batch-export photos with text watermarks, PNG logos, or shooting-parameter frames (including PNGs whose missing EXIF was manually filled in S2) with consistent layout across portrait, landscape, and resized exports. Rapid option changes update the preview without stale frames or UI stalls.

---

## S6.5: Calm Personal Gallery & Optical Craft

**Goal**: Elevate Folio's spatial feel, supporting surfaces, and zero-chrome optical inspection into a quiet personal gallery without heavy workstation modes or template clutter.

### Deliverables
- **Full-Surface Craft & Consistency (`frontend/theme/`, `frontend/src/`)**
  - [x] Neutral `bg.sidebar` outer shell and softly inset rounded `bg.canvas` frame (`0px` in fullscreen/compact), `navRow` without side accent bars, single tile selection outlines, sentence-case section headers, `fonts.sans` tooltips, and neutral `⌘K` row highlights.
  - [x] Quiet TopBar (Rescan/Theme/Settings moved to sidebar bottom utility strip; resting Export demoted), clean EmptyLibraryState stage, grouped inset Settings cards across all 6 tabs (including General miniature appearance previews, Export live signature preview, and collapsible About diagnostics), borderless Inspector text fields + single-line EXIF summary + collapsible file details, borderless Lightbox top bar with centered floating Filmstrip, and press-to-compare Export preview.
- **Contextual Optical Inspection & Native Haptics (`internal/desktop/native`, `frontend/src/`)**
  - [x] Curatorial sidebar order (`All Photos`, `Picks`, `Missing`, `Collections` with `16px` cover thumbnails, collapsible `Folders`/`Tags`), collapsed sidebar left-edge Auto-Peek below macOS traffic lights.
  - [x] Zero-chrome optical inspection: spring-loaded `Space` release-on-hold Lightbox & `⌥+Click` Peek, hold-`L` circular optical Loupe over cached `2560px` previews, and contextual `Compare (C)` / `clip-path` Curtain (`W`) for 2–4 selected photos in `BatchActionBar`.
  - [x] Pure-Go `ebitengine/purego` `NSHapticFeedbackManager` detents (`SettingsService.TriggerHaptic`) gated by user preference and `prefers-reduced-motion`.
- **Collection Gallery Wall (`frontend/src/features/collections/`)**
  - [x] Inline-editable collection title & description, plus quiet `Grid` ↔ `Gallery Wall` presentation toggle reusing cached `800px` thumbnails and CSS EXIF mat/frame styling synced to Export presets.

---

## Deferred (S8+): WebGL / Canvas High-Speed Grid Rendering

Retained for desktop rendering optimization when browsing very large libraries. Not ordered after S7+: deferred slices start when they become the main pain point, and S8+ may start first.

- Pair or replace the DOM virtual grid during high-speed scrolling and scrollbar dragging with a viewport-locked WebGL or 2D Canvas rendering layer fed by `computeJustifiedLayout` coordinates, cached decoded thumbnails, and ThumbHash textures/placeholders so asynchronous compositor scrolling never exposes blank canvas regions.
- Keep resting and low-speed DOM interactions (selection outlines, keyboard focus, context menus, and badges) synchronized cleanly on handoff without layout shift.

---

## Deferred (S7+): Public Publishing & `folio-server`

Retained for post-desktop milestones (see [docs/spec/public-api.md](spec/public-api.md) and [docs/ideas.md](ideas.md)):

- Forward SQLite migration (`003_*.sql`) adding `collections` publishing columns (`slug`, `share_token`, `visibility`, `include_exif`, `include_gps`, `include_serial`).
- Background sRGB WebP derivative pipeline (`internal/publish`) or atomic static snapshot publisher targeting a chosen library directory.
- Read-only `cmd/folio-server` HTTP endpoints, CORS allowlist, immutable cache headers, and optional `kardianos/service` user-service lifecycle.
