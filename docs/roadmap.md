# Roadmap

Folio grows in thin, independently usable vertical slices. Every slice ends in a runnable desktop application before the next layer begins. Deferred ideas outside S1–S6 live in [docs/ideas.md](ideas.md).

## Current Status

| Field | State |
| :--- | :--- |
| **Active Stage** | **S1 Complete → Ready for S2 (Lightbox & Metadata Editing)** |
| **Next Immediate Work** | S2 Lightbox 2560px previews + Inspector metadata & EXIF overrides |
| **Last Updated** | 2026-12-15 |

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
  - [x] Three-tier `MediaScheduler` bounded worker pool handling on-demand `~800px` native JPEG (or PNG for alpha) grid thumbnails, 200-asset background prewarm, and idle full-library `<=100px` ThumbHash backfill with incremental UI updates (`folio:thumbhashes-updated`); keep `!darwin` buildable behind `internal/media` interfaces; enforce `thumbs/` LRU disk cap and manual purge.
- **Desktop UI — Browse (`frontend/`)**
  - [x] Wails `AssetOptions.Middleware` streaming cached thumbnails via `http.ServeContent` (`Range`, `ETag`, path-jail check).
  - [x] Complete `panda.config.ts` `sizes` and `zIndex` tokens; build sidebar (`All Photos`, `Folders`, library switcher, offline root badge, missing asset indicator).
  - [x] Pure-TS aspect-preserving justified virtual grid with density slider, format badges (`PNG` / `JPEG` / `HEIC` / `RAW`), and ThumbHash transitions.

**Done when**: You can create or switch libraries, add a real folder of LR/PS-exported PNGs alongside JPEG/HEIC/RAW photos (including on an external SSD), unplug/replug the drive, move or re-export a photo, and scroll thousands of photos smoothly at 60fps with accurate sRGB color.

---

## S2: Lightbox & Metadata Editing

**Goal**: Inspect photos in detail at high resolution, view and supplement EXIF shooting parameters, and edit core photo metadata.

### Deliverables
- **High-Res Lightbox Previews (`internal/media`, `frontend/`)**
  - [ ] Generate and cache ~`2560px` sRGB Lightbox previews in `thumbs/` (native JPEG, or PNG when alpha is present) for large PNG, HEIC, RAW, TIFF, and non-sRGB files; stream via `AssetOptions.Middleware`.
  - [ ] Lightbox view with keyboard navigation (arrow keys, Esc) and smooth transition from grid.
- **Metadata & EXIF Overrides (`internal/store`, `frontend/`)**
  - [ ] Inspector panel for `Title`, `Caption`, `Alt`, `1–5` ratings, and `Pick` / `Reject` / `Unflag` (`P`/`X`/`U` keyboard triage in grid and Lightbox).
  - [ ] Display extracted EXIF/XMP shooting parameters (`asset_exif`) and support manual override or explicit field hiding in `asset_exif_overrides` (including `captured_at` sync to `assets.captured_at`), stored in SQLite only.

**Done when**: You can open any 16-bit PNG or RAW photo in Lightbox without lag or color shift, inspect and fill in missing camera/lens/date parameters without touching the file, and rate or annotate photos quickly.

---

## S3: Flat Tags & CJK Search / Filtering

**Goal**: Organize large finished-photo libraries with flat tags and locate any photo immediately using CJK/Latin substring search and multi-facet filters.

### Deliverables
- **Flat Tags & Batch Editing**
  - [ ] CRUD for `tags` and `asset_tags` keeping `assets.tags_text` synchronized inside transactions.
  - [ ] Multi-select in grid and batch actions (add/remove tags, rate, flag, relocate/purge `missing` entries).
- **Search & Multi-Facet Filtering**
  - [ ] SQLite FTS5 `trigram` search across `filename`, `title`, `caption`, `alt`, and `tags_text` with Go-side query sanitization and automatic `< 3` rune parameterized `LIKE` fallback for 1–2 character Chinese terms.
  - [ ] Filter bar: root folder, format, rating threshold, pick/reject status, tag, and capture year.

**Done when**: You can batch-tag a set of photos with Chinese and English tags and locate any subset immediately via short Chinese substrings and combined facet filters.

---

## S4: Share Curation & Collections

**Goal**: Curate ordered collections of photos ready for batch export (and future web publishing).

### Deliverables
- **Collections (`internal/store`, `frontend/`)**
  - [ ] CRUD for `collections` and `collection_items` (sidebar list, title, description, cover asset selection).
  - [ ] Quick-add shortcut (`B`) to add selected photos to the active target collection.
  - [ ] Drag-and-drop manual item ordering inside a collection.
- **Command Registry**
  - [ ] Unified command registry driving `Cmd+K` palette, keyboard shortcuts, and context menus.

**Done when**: You can group selected photos into named collections, arrange their display order, set covers, and switch between collections and folders from the sidebar or `Cmd+K`.

---

## S5: Multi-Format Export

**Goal**: Export single photos, multi-selections, or entire collections cleanly to JPEG, PNG, HEIC, or WebP with consistent sRGB color and stripped file metadata.

### Deliverables
- **Pure-Go Export Pipeline (`internal/export`, `internal/media`)**
  - [ ] Add `ImageEncoder` capability declaration (`SupportedFormats()`), macOS `ImageIO` JPEG/PNG/HEIC encoder, and introduce `gen2brain/webp` (`wazero` WASM in bounded worker pool) for cross-platform WebP encoding (ask before adding dependency; benchmark and record in [docs/technology.md](technology.md)).
  - [ ] Export orchestrator supporting single asset, multi-selection, and entire collection targets; configurable max long-edge resize (never upscale), quality, and filename template; strip all file metadata across all four formats by default.
- **Desktop Export UI (`frontend/`)**
  - [ ] Export dialog exposing supported formats, sizing, quality, destination picker, filename pattern, and progress/cancellation feedback.

**Done when**: You can export a collection of 16-bit PNGs to JPEG, PNG, HEIC, or WebP in one batch with accurate sRGB color, zero leaked EXIF/GPS/serial metadata, and untouched originals.

---

## S6: Watermarks & EXIF Photo Frames

**Goal**: Composite text/PNG logo watermarks and shooting-parameter border frames onto exported images with accurate live preview.

### Deliverables
- **Pure-Go Compositing Engine (`internal/export`)**
  - [ ] Evaluate and add a `CGO_ENABLED=0` pure-Go OpenType/TrueType font and drawing library (ask before adding dependency; record choice in [docs/technology.md](technology.md)).
  - [ ] Text watermark and PNG logo watermark: percentage-of-short-edge sizing, 9-grid anchor positioning, margin, and opacity.
  - [ ] Built-in EXIF border frame templates rendering effective shooting metadata (`asset_exif_overrides` → `asset_exif`), cleanly omitting missing or user-cleared fields.
- **Live Preview (`frontend/`)**
  - [ ] Real-time watermark and EXIF frame preview inside the export dialog matching full-resolution export output.

**Done when**: You can preview and batch-export photos with text watermarks, PNG logos, or shooting-parameter frames (including PNGs whose missing EXIF was manually filled in S2) with consistent layout across portrait, landscape, and resized exports.

---

## Deferred (S7+): Public Publishing & `folio-server`

Retained for post-desktop milestones (see [docs/spec/public-api.md](spec/public-api.md) and [docs/ideas.md](ideas.md)):

- Forward SQLite migration (`002_*.sql`) adding `collections` publishing columns (`slug`, `share_token`, `visibility`, `include_exif`, `include_gps`, `include_serial`).
- Background sRGB WebP derivative pipeline (`internal/publish`) or atomic static snapshot publisher targeting a chosen library directory.
- Read-only `cmd/folio-server` HTTP endpoints, CORS allowlist, immutable cache headers, and optional `kardianos/service` user-service lifecycle.

---

## Deferred (S8+): WebGL / Canvas High-Speed Grid Rendering

Retained for post-publishing desktop rendering optimization when browsing very large libraries:

- Pair or replace the DOM virtual grid during high-speed scrolling and scrollbar dragging with a viewport-locked WebGL or 2D Canvas rendering layer fed by `computeJustifiedLayout` coordinates, cached decoded thumbnails, and ThumbHash textures/placeholders so asynchronous compositor scrolling never exposes blank canvas regions.
- Keep resting and low-speed DOM interactions (selection outlines, keyboard focus, context menus, and badges) synchronized cleanly on handoff without layout shift.
