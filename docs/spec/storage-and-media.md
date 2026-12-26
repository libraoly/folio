# Storage, Scanning, Media & Export Contract

This specification is the single source of truth for the multi-library directory layout, scanner state machine, `internal/media` platform boundaries, local preview caching, and pure-Go export, watermark, and EXIF frame rendering.

---

## 1. Multi-Library Directory Layout

Folio supports multiple independent libraries (similar to Lightroom Catalogs or Eagle libraries). Each library stores its own SQLite database and image caches, while global application state tracks registered libraries.

### Global App Directory (`~/.folio`)
- **Default path**: `filepath.Join(os.UserHomeDir(), ".folio")`.
- **Overrides**: `--data-dir <path>` CLI flag takes precedence over the `FOLIO_DATA_DIR` environment variable.
- **Local dev isolation**: Taskfile `run` targets (including `wails3 dev` and `wails3 task run`) default `FOLIO_DATA_DIR` to `<project>/.folio` (git-ignored) so development runs stay isolated from `~/.folio`.

```text
~/.folio/
  config.json             # global settings (appearance, language, watermark_identity, export_presets), window geometry, registered/recent libraries, active library path
  logs/
    folio.log             # application log (rotated on startup and at runtime to folio.1.log when > 5 MiB)
  libraries/
    default/              # auto-created default library on first launch
```

### Library Directory (`<libraryDir>`)
Users may create or open libraries under `~/.folio/libraries/` or at any chosen local directory path.

```text
<libraryDir>/
  library.json            # library metadata & per-library settings (uuid, name, format_version, thumb_cap_bytes, default_export_dir)
  library.db              # SQLite database (+ library.db-wal, library.db-shm)
  thumbs/                 # local HiDPI grid thumbnails and cached Lightbox sRGB previews
  derivatives/            # [Deferred S7+] public metadata-stripped sRGB WebP files
```

### Settings Scope & Ownership
Each setting lives in a single ownership scope without global-default/library-override inheritance:
- **Global (`~/.folio/config.json` `settings`)**: `appearance` (`system` | `light` | `dark`), `watermark_identity` (`text`, `font`, `logo_path`), and `export_presets` (named reusable export configurations without destination directory).
- **Per-library (`<libraryDir>/library.json`)**: `name`, `thumb_cap_bytes` (`-1` for unlimited, `0` legacy fallback to 2 GiB), and `default_export_dir` (falls back to OS `Downloads` when empty). Readable before SQLite opens and portable with the library directory without database migrations.
- **Implicit UI state (`localStorage`)**: grid density (`targetRowHeight`), corner badge visibility (`J`), sidebar collapse (`⌘\`), quick-add target collection (`B`), command palette ranking, and last-used per-library export form values.

### Switching Libraries & Filesystem Policy
- **Switching & startup resume**: Background jobs (catalog scan, media/thumbnail scheduler, export) operate at the application level alongside library sessions rather than being tied to the active UI view. On desktop startup, unfinished scan resume, auto-prewarm resume, and idle ThumbHash backfill defer by `1.5s` so the window opens and initial grid queries finish without contention. Switching the UI to another library opens the target `<libraryDir>` without cancelling in-flight or follow-on background jobs on the previous library; each library session owns its own SQLite pool, decoupled catalog scan queue, and unified media/thumbnail scheduler, stays open until queued scans, post-scan prewarm, ThumbHash backfill, cap eviction, and async cleanup finish, and closes when idle or on application shutdown. Retiring sessions continue serving already-cached thumbnails over HTTP while skipping new on-demand decodes for backgrounded views. Switching back to a still-retiring library reuses its open session, resumes any unfinished background work, and wakes media workers; opening a library resumes unfinished scans (`last_scan_at IS NULL` or partial scan watermarks), uninitialized newest-200 auto-prewarm (`thumbhash = ''` with no cached grid thumbnail, avoiding refilling manually purged caches), and idle ThumbHash backfill. Application shutdown cancels in-flight jobs before closing sessions.
- **Finder drag-and-drop import**: Dropping folders or image files onto the desktop window emits `folio:files-dropped` and routes through `RootService.AddRootsFromPaths`, resolving dropped files to their parent folder, deduplicating paths, skipping overlapping roots, and scanning newly added folders.
- **Window geometry persistence**: `config.json` records `window` (`width`, `height`, `x`, `y`, `has_pos`, `maximized`) via debounced resize/move saves (`400ms`) and synchronous `WindowClosing` flush, restoring clamped bounds before window creation.
- **Local filesystem advisory**: On startup or library open, check whether `~/.folio` or `<libraryDir>` resides on SMB, NFS, or cloud-synced storage (such as iCloud Drive). Display a non-blocking warning in UI and logs without refusing startup.
- **macOS Time Machine exclusion**: When creating `thumbs/` (and future default `derivatives/`), `folio` applies a non-root macOS Time Machine exclusion (`tmutil addexclusion` without `-p`, or `com.apple.metadata:com_apple_backup_excludeItem` xattr via `golang.org/x/sys/unix.Setxattr`). Database backup policy belongs to the user (see [docs/product.md](../product.md)).
- **Thumbnail cache eviction**: Enforce a configurable disk cap on `<libraryDir>/thumbs/` (context-aware asynchronous LRU eviction triggered by write-byte thresholds, plus a manual cache-clear action). Missing thumbnails regenerate on demand from original files.

---

## 2. Scanner & Identity State Machine

### Core Rules
- **Non-destructive guarantee**: Never modify, move, rename, or delete original files.
- **Separate RAW & JPEG assets**: `DSC0001.ARW` and `DSC0001.JPG` are indexed as two independent rows (`1:1` per physical file).
- **Canonical ignore list** (single source of truth): skip `.DS_Store`, `._*` (AppleDouble), `.Trashes`, `.Spotlight-V100`, `.fseventsd`, `@eaDir`, `Thumbs.db`, `.git`, and all symlinks by default.
- **Identity fingerprint (`xxhash`)**: `xxHash64` computed over head 64KB + tail 64KB + 8-byte little-endian file size (for files ≤ 128KB, hash full file + size).

### Root & Recovery Guards
- **No nested or overlapping roots**: Reject adding a root path that is identical to, an ancestor of, or a descendant of an existing root in the same library.
- **Relocate root**: Provide an explicit action to update `roots.abs_path` when an external drive remounts at a different path (for example `/Volumes/Photos` → `/Volumes/Photos 1`), preserving all assets and curation metadata. Enforce the same non-overlapping root guard against all other roots in the library before applying the change. Relocating a root dynamically excludes and cancels any active scan work for that root and bumps its `MediaScheduler` generation (discarding stale-path in-flight decodes without deleting valid cached thumbnails) before updating its path and queuing a fresh scan.
- **Rebind missing asset**: Provide an explicit action to rebind a `missing` asset to a new file path when a file was both moved and re-exported between scans (which changes `xxhash`).
- **Remove root confirmation**: Removing a root dynamically excludes that root from any in-flight scan (cancelling only that root's probe context without restarting unaffected roots during a full-library scan), invalidates its `MediaScheduler` generation (dropping queued jobs and cancelling in-flight decode contexts immediately), deletes its `roots`/`assets`/tag/collection rows in SQLite, and returns immediately while asynchronously removing orphaned cached thumbnails once any non-interruptible in-flight FFI decode drains (discarding stale decode outputs). The UI must present a clear confirmation prompt stating that library metadata for that folder will be deleted (while original files on disk remain untouched), and indicate when active scanning or thumbnail generation for that folder will be canceled.

### Streaming Two-Phase Scan Transitions (Lightroom Model)
1. **Root availability check (all roots in scope)**:
   - For each non-excluded scanned root, if `roots.abs_path` does not exist or fails `stat` (external drive unplugged or permission revoked), mark `roots.status = 'offline'`, skip its missing sweep, and keep all indexed records and caches intact.
   - Otherwise mark `roots.status = 'online'`.
2. **Discovery walk & early missing sweep (before hashing/probing)**:
   - Walk all non-excluded `online` roots in scope (`stat` only), tracking visited `(root_id, rel_path)` entries, collecting unchanged `(size_bytes, mtime_ns)` rows to touch back `online`, and collecting new or modified `(root_id, rel_path)` files into a work list.
   - Immediately commit a short `BEGIN IMMEDIATE` transaction restoring unchanged `online` rows and running the **missing sweep** across every cleanly walked, non-excluded `online` root: mark every `online` DB asset under that `root_id` not visited during the walk as `status = 'missing'`, `missing_since = now`. Never auto-delete missing records. Running the missing sweep right after discovery preserves reliable cross-root move relinking regardless of scan order while providing the exact total work count upfront.
3. **Sorted concurrent hash/probe & streaming micro-batch commits**:
   - Sort the pending work list by `mtime_ns DESC, root_id ASC, rel_path ASC` (newest files first, matching the default grid sort order so incremental results appear cleanly without shifting the top of the viewport).
   - Compute `xxhash` and extract metadata concurrently outside the SQLite write lock, respecting per-root exclusion and cancellation.
   - Commit prepared batches incrementally (every 50 items or 200ms) inside short `BEGIN IMMEDIATE` transactions serialized against root mutations, emitting incremental `ScanBatch` events to the UI:
     - Existing `(root_id, rel_path)` with unchanged `xxhash`: restore `status = 'online'`, clear `missing_since = NULL`, and update `mtime_ns` (no `rev` bump).
     - Existing `(root_id, rel_path)` with changed `xxhash` (in-place edit / re-export): restore `status = 'online'`, clear `missing_since = NULL`, update `size_bytes`, `mtime_ns`, `xxhash`, `width`, `height`, `orientation`, and extracted `asset_exif` (preserving `uuid`, curation metadata, tags, collections, and `asset_exif_overrides`), clear `thumbhash` for asynchronous regeneration by `MediaScheduler`, recompute effective `assets.captured_at`, increment `rev`, and immediately invalidate cached local thumbnail and preview.
     - New `(root_id, rel_path)` candidate: query `assets` where `xxhash = ? AND status = 'missing'`. If matching `missing` rows exist, select deterministically by `same root_id DESC, same filename DESC, missing_since DESC, id ASC` and relink: update `(root_id, rel_path, filename, mtime_ns)`, restore `status = 'online'`, clear `missing_since = NULL`, preserving `uuid`, `rev`, metadata, tags, and collections. Otherwise insert a new asset with a fresh `uuid`.
   - Record `last_scan_at` for cleanly walked non-excluded roots after all batches finish.

---

## 3. Media Pipeline (`internal/media`, `CGO_ENABLED=0`)

Core application logic (scanning, SQLite, tags, collections, export orchestration, watermark and EXIF frame layout/compositing) is pure Go and platform-agnostic. Only image reading, metadata extraction, and image encoding sit behind `internal/media` interfaces.

### Interface Boundaries
- **`MetadataReader`**: extracts normalized EXIF and XMP fields (`make`, `model`, `lens_model`, focal length, aperture, shutter speed, ISO, exposure bias, `DateTimeOriginal`, GPS, serials, orientation, color space) across JPEG, PNG (`eXIf` and `iTXt` XMP chunks), HEIC, WebP, TIFF, and RAW containers.
- **`ImageDecoder`**: decodes and optionally downscales a source file into an sRGB `image.Image` with source EXIF orientation applied and source color profiles (Display P3 `nclx`/ICC, AdobeRGB, ProPhoto RGB, 16-bit PNG, HDR Gain Map HEIC) mapped to sRGB. `DecodeOptions.PreferEmbeddedThumb` allows callers generating `<=100px` placeholders to accept embedded container thumbnails when present.
- **`ImageEncoder`**:
  - `SupportedFormats() []Format` declares which output formats the current platform backend can encode.
  - `Encode(img image.Image, opts EncodeOptions) ([]byte, error)` encodes an sRGB `image.Image` with all file metadata stripped.

### `darwin` Native Implementation (`//go:build darwin`, first milestone backend)
- Uses `ebitengine/purego` calling macOS `ImageIO` (`CGImageSource` / `CGImageDestination`) and `CoreGraphics` (`CGBitmapContextCreate` with `kCGColorSpaceSRGB`).
- **Supported decode inputs**: `PNG` (including 16-bit wide-gamut LR/PS exports), `JPEG`, `WebP`, `HEIC` (including 10-bit and Apple HDR Gain Map), `TIFF`, and macOS-supported camera `RAW` (`CR3`, `RAF`, `ARW`, `NEF`, `DNG`, `CR2`).
- **Decode pipeline**:
  1. Open source via `CGImageSourceCreateWithURL` (`kCGImageSourceShouldCache = false`).
  2. Read EXIF and XMP properties via `CGImageSourceCopyPropertiesAtIndex`.
  3. Decode/downsample via `CGImageSourceCreateThumbnailAtIndex` with `kCGImageSourceCreateThumbnailWithTransform = true` (`kCGImageSourceCreateThumbnailFromImageAlways = true` for thumbnails and previews, or `kCGImageSourceCreateThumbnailFromImageIfAbsent = true` when `PreferEmbeddedThumb` is set for lightweight placeholder backfill), or full-resolution decode for export.
  4. Render into `CGBitmapContextCreate` with `kCGColorSpaceSRGB` to guarantee accurate sRGB gamut conversion; convert premultiplied alpha to straight alpha when the source has transparency, or use `kCGImageAlphaNoneSkipLast` for opaque images.
- **Supported encode outputs**: `jpeg`, `png`, and `heic` natively via `CGImageDestination`; `webp` via cross-platform `gen2brain/webp` (introduced in S5).

### Non-macOS Buildability (`!darwin`)
- Compiles cleanly behind the same `internal/media` interfaces without cgo. Baseline pure-Go encoding supports `jpeg`, `png`, and (from S5) `webp`. Full non-macOS decoding parity (RAW/HEIC/ICC) is documented as future work in [docs/technology.md](../technology.md) and [docs/ideas.md](../ideas.md).

### Local Thumbnail & Lightbox Preview Cache (`thumbs/`)
- **On-disk format (S1–S4 zero-WASM)**: Store local cached thumbnails and Lightbox previews as native **JPEG** (or native **PNG** when the source image contains an alpha channel). This keeps S1–S4 free of `gen2brain/webp` (`wazero` WASM) overhead; `gen2brain/webp` enters only in S5 for WebP export.
- **Unified `MediaScheduler` & grid thumbnails**: A single per-session bounded worker pool (`MediaScheduler`) reserves high-priority worker headroom (`maxBgWorkers < maxWorkers`) and owns all thumbnail, preview, and placeholder decoding across three priority tiers:
  1. **High priority (`prioHigh`)**: on-demand HTTP requests (automatically promoting matching queued low-priority jobs, demoting canceled promoted prewarm jobs back to `prioLow`, dropping unstarted pure on-demand canceled requests, and superseding matching idle ThumbHash jobs). Pops newest bursts first (burst-LIFO within a short arrival window) so active-viewport requests preempt older scrolled-past requests while keeping top-to-bottom order inside the current viewport. In the grid UI, in-viewport cold loads run ahead of off-screen overscan and predecode, and unmounted or superseded cold image loads are aborted. Generates `~800px` sRGB grid thumbnails in `thumbs/`, unlocks waiting HTTP callers immediately after disk write, and persists the authoritative ThumbHash asynchronously through the shared batch writer (flushed on batch size >= 16, a 400ms wall-clock timer, or worker exit).
  2. **Low priority (`prioLow`)**: background prewarming of `~800px` sRGB grid thumbnails and authoritative ThumbHashes. After a scan completes, `MediaScheduler` automatically prewarms the newest 200 online assets per scanned root, stopping early when disk cache usage reaches 90% of the configured cap; on reopen, any asset in the newest-200 budget with `thumbhash = ''` and no cached grid thumbnail resumes prewarming. Full-folder prewarming (`PrewarmRootThumbs`) streams keyset-paginated batches into the scheduler queue without materializing full-root asset slices, sets `Manual = true` on `ThumbPrewarmState` / `PrewarmProgressDTO` so the UI treats user-triggered prewarming as a foreground task while automatic prewarming stays quiet, and allows users to cancel active prewarming (`CancelPrewarm`) at any time.
  3. **Idle priority (`prioIdle`)**: full-library ThumbHash backfill for remaining `online` assets where `thumbhash = ''` and `thumbhash_failed_rev <> rev`, capped to at most 2 idle workers within `maxBgWorkers` so high-priority requests never wait on idle FFI work. Scheduled in keyset-paginated batches after scans (across all remaining assets regardless of the 200-asset prewarm budget or 90% disk cache cap) and resumed automatically when opening a library. Decodes lightweight `<=100px` sRGB images (preferring embedded thumbnails via `PreferEmbeddedThumb`), writes nothing to `thumbs/`, and updates SQLite conditionally (`WHERE thumbhash = ''`) so authoritative grid ThumbHashes are never overwritten. Permanent decode failures (non-cancellation errors when the source file exists on disk) record `thumbhash_failed_rev = rev` so backfill skips them until a content change increments `rev`, whereas transient errors (missing files, offline volumes, or cancellations) are left unmarked to retry. On session shutdown, pending buffered ThumbHashes and failure markers are flushed to SQLite within a short timeout before closing the database without emitting UI events.
  Concurrent requests are deduplicated by `(uuid, rev, variant)` (singleflight) and isolated per `(root_id, generation)` and root-mutation sequence.
- **Lightbox previews**: All Lightbox images are served strictly from `<libraryDir>/thumbs/`. In-threshold sRGB JPEG/WebP files are copied into `thumbs/` without re-encoding; large or wide-gamut PNG (such as 30–100MB 16-bit LR/PS exports), HEIC, RAW, TIFF, or oversized/non-sRGB images generate cached ~`2560px` sRGB previews in `thumbs/`. Missing entries regenerate (or re-copy) on demand from the original file after cache eviction or purge. Wails `AssetOptions.Middleware` serves `thumbs/` via `http.ServeContent` (`Range`, `ETag`) using a cached per-session `os.Root` restricted solely to `<libraryDir>/thumbs/` of open libraries.
- **Placeholders**: Pure-Go base64 ThumbHash stored in SQLite (`assets.thumbhash`), populated asynchronously alongside `~800px` grid thumbnails or via idle-priority `<=100px` backfill, and pushed incrementally to the frontend via batched `folio:thumbhashes-updated` events. Library-wide backfill progress (`completed` = online assets with a ThumbHash or `thumbhash_failed_rev = rev`, `total` = online assets) is exposed via `AppState.thumbhash` and throttled `folio:thumbhash-progress` events and rendered alongside automatic thumbnail prewarming as quiet ambient tasks in the unified top-bar Activity control.

---

## 4. Export, Watermark & EXIF Frame Pipeline (S5–S6)

Export orchestration, resizing, filename templating, watermark compositing, and EXIF border frame rendering run in pure Go across all platforms. Originals are never modified.

### Multi-Format Export (S5)
- **Targets**: Export a single asset, a multi-selection, or an entire collection to a user-chosen destination directory (defaulting to the user's `Downloads` folder when available).
- **Options**: Output format (from `ImageEncoder.SupportedFormats()`: `jpeg`, `png`, `heic` on macOS, `webp`; the Export UI hides `png` when every target asset is JPEG), percentage scale (`10–100%`, never upscaling above source dimensions), encoder quality (where applicable), filename template, and collision handling (defaulting to `ask` with a preflight collision confirmation dialog before starting the background job).
- **Metadata policy**: Exported files strip **all** file metadata (EXIF, XMP, GPS, device serials) by default across all four formats so output behavior and privacy guarantees are identical across JPEG, PNG, HEIC, and WebP.

### Watermarks & EXIF Photo Frames (S6)
- **Text & PNG logo watermarks**: When no frame template is active (`none`), text or PNG logo watermarks composite onto the photo scaled to the image short edge, positioned on a 9-grid anchor with configurable color/shadow, margin, and opacity. Text watermarks support built-in styles (`sans`, `mono`, `italic`) and OS-discovered system vector fonts scanned lazily via `sfnt`.
- **Unified EXIF & signature frames**: When a frame template (`classic`, `gallery`, `darkroom`, `instant`) is active, any configured watermark renders inside the frame border in the template's designated layout slot instead of overlapping the photo or EXIF metadata, automatically matching text ink to the frame tone and supporting watermark-only framed output when EXIF fields are missing or disabled. Effective shooting metadata is resolved strictly through `asset_exif_overrides.cleared_fields` → `asset_exif_overrides` → `asset_exif` (camera make/model, lens, focal length, aperture, shutter speed, ISO, capture date). Frames must not read `assets.captured_at` directly (which falls back to file `mtime_ns`), so an un-annotated PNG does not print its file export timestamp. Any field that is missing or explicitly cleared in `cleared_fields` is omitted without leaving blank labels or broken separators.
- **Preview parity**: The export dialog renders a live preview produced by the same Go compositor as the final output, at preview size, served through `AssetOptions.Middleware`. Export preview decoded bases and watermark logos stay bounded in memory (`baseCap = 2`, `outCap = 6`, `logoCap = 2` with `30s` idle bitmap eviction and lazy logo re-decoding). Layout is implemented once in Go; the frontend only displays the result.

---

## 5. Deferred: Public Derivatives (`S7+`)

> **Status: Deferred** — Retained for future `folio-server` work (see [docs/spec/public-api.md](public-api.md) and [docs/ideas.md](../ideas.md)).

- Stored under `<libraryDir>/derivatives/<uuid[:2]>/<uuid>/<rev>/{sm,md,lg}.webp` (`sm: 800px`, `md: 1600px`, `lg: 2560px`, sRGB, metadata stripped, never upscaled).
- Generated only for assets in published collections; garbage-collected only when `(uuid, rev)` is no longer referenced by any published collection, preserving derivatives for `offline` roots and `missing` assets.
