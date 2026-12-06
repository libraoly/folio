# Storage, Scanning, Media & Export Contract

This specification is the single source of truth for the multi-library directory layout, scanner state machine, `internal/media` platform boundaries, local preview caching, and pure-Go export, watermark, and EXIF frame rendering.

---

## 1. Multi-Library Directory Layout

Folio supports multiple independent libraries (similar to Lightroom Catalogs or Eagle libraries). Each library stores its own SQLite database and image caches, while global application state tracks registered libraries.

### Global App Directory (`~/.folio`)
- **Default path**: `filepath.Join(os.UserHomeDir(), ".folio")`.
- **Overrides**: `--data-dir <path>` CLI flag takes precedence over the `FOLIO_DATA_DIR` environment variable.

```text
~/.folio/
  config.json             # global settings, registered/recent libraries list, active library path
  libraries/
    default/              # auto-created default library on first launch
```

### Library Directory (`<libraryDir>`)
Users may create or open libraries under `~/.folio/libraries/` or at any chosen local directory path.

```text
<libraryDir>/
  library.json            # library metadata (uuid, display name, format version)
  library.db              # SQLite database (+ library.db-wal, library.db-shm)
  thumbs/                 # local HiDPI grid thumbnails and cached Lightbox sRGB previews
  derivatives/            # [Deferred S7+] public metadata-stripped sRGB WebP files
```

### Switching Libraries & Filesystem Policy
- **Switching**: Background jobs (scan, thumbnail generation, export) operate at the application level alongside library sessions rather than being tied to the active UI view. Switching the UI to another library opens the target `<libraryDir>` without cancelling in-flight jobs on the previous library; each library session owns its own SQLite pool and workers, stays open until its background jobs finish, and closes when idle or on application shutdown.
- **Local filesystem advisory**: On startup or library open, check whether `~/.folio` or `<libraryDir>` resides on SMB, NFS, or cloud-synced storage (such as iCloud Drive). Display a non-blocking warning in UI and logs without refusing startup.
- **macOS Time Machine exclusion**: When creating `thumbs/` (and future default `derivatives/`), `folio` applies a non-root macOS Time Machine exclusion (`tmutil addexclusion` without `-p`, or `com.apple.metadata:com_apple_backup_excludeItem` xattr via `golang.org/x/sys/unix.Setxattr`). Database backup policy belongs to the user (see [docs/product.md](../product.md)).
- **Thumbnail cache eviction**: Enforce a configurable disk cap on `<libraryDir>/thumbs/` (LRU eviction by access/mtime) plus a manual cache-clear action. Missing thumbnails regenerate on demand from original files.

---

## 2. Scanner & Identity State Machine

### Core Rules
- **Non-destructive guarantee**: Never modify, move, rename, or delete original files.
- **Separate RAW & JPEG assets**: `DSC0001.ARW` and `DSC0001.JPG` are indexed as two independent rows (`1:1` per physical file).
- **Canonical ignore list** (single source of truth): skip `.DS_Store`, `._*` (AppleDouble), `.Trashes`, `.Spotlight-V100`, `.fseventsd`, `@eaDir`, `Thumbs.db`, `.git`, and all symlinks by default.
- **Identity fingerprint (`xxhash`)**: `xxHash64` computed over head 64KB + tail 64KB + 8-byte little-endian file size (for files ≤ 128KB, hash full file + size).

### Root & Recovery Guards
- **No nested or overlapping roots**: Reject adding a root path that is identical to, an ancestor of, or a descendant of an existing root in the same library.
- **Relocate root**: Provide an explicit action to update `roots.abs_path` when an external drive remounts at a different path (for example `/Volumes/Photos` → `/Volumes/Photos 1`), preserving all assets and curation metadata. Enforce the same non-overlapping root guard against all other roots in the library before applying the change.
- **Rebind missing asset**: Provide an explicit action to rebind a `missing` asset to a new file path when a file was both moved and re-exported between scans (which changes `xxhash`).
- **Remove root confirmation**: Removing a root cascades to delete its `assets`, tags links, and collection entries. The UI must present a clear confirmation prompt stating that library metadata for that folder will be deleted (while original files on disk remain untouched).

### Two-Phase Scan Transitions (Lightroom Model)
1. **Root availability check (all roots in scope)**:
   - For each scanned root, if `roots.abs_path` does not exist or fails `stat` (external drive unplugged or permission revoked), mark `roots.status = 'offline'`, skip its missing sweep, and keep all indexed records and caches intact.
   - Otherwise mark `roots.status = 'online'`.
2. **Walk all `online` roots (collect and hash outside write lock)**:
   - Visit all non-ignored supported image files under every `online` root in scope, tracking visited `(root_id, rel_path)` entries and collecting unseen `(root_id, rel_path)` candidates (computing `xxhash` outside the SQLite write transaction).
   - For an existing `(root_id, rel_path)` with matching `size_bytes` and `mtime_ns`: ensure `status = 'online'` and `missing_since = NULL`.
   - For an existing `(root_id, rel_path)` with changed `size_bytes` or `mtime_ns`, recompute `xxhash`:
     - `xxhash` unchanged: restore `status = 'online'`, clear `missing_since = NULL`, and update `mtime_ns` (no `rev` bump).
     - `xxhash` changed (in-place edit / re-export): restore `status = 'online'`, clear `missing_since = NULL`, update `size_bytes`, `mtime_ns`, `xxhash`, `width`, `height`, `orientation`, `thumbhash`, and extracted `asset_exif` (preserving `uuid`, curation metadata, tags, collections, and `asset_exif_overrides`); recompute effective `assets.captured_at`; increment `rev`; invalidate cached local thumbnail and preview.
3. **Missing sweep across all cleanly walked `online` roots (must run before Step 4)**:
   - Inside a `BEGIN IMMEDIATE` transaction, for every `online` root whose walk in Step 2 completed without I/O errors, mark every `online` DB asset under that `root_id` not visited during Step 2 as `status = 'missing'`, `missing_since = now`. Never auto-delete missing records.
4. **New path resolution across all collected candidates (same transaction, strictly after Step 3)**:
   - Because Step 3 finishes across all scanned `online` roots first, cross-root moves are matched reliably regardless of root scan order.
   - For each new `(root_id, rel_path)` candidate collected in Step 2, query `assets` where `xxhash = ? AND status = 'missing'`.
   - If matching `missing` rows exist, select deterministically by `same root_id DESC, same filename DESC, missing_since DESC, id ASC` and relink: update `(root_id, rel_path, filename, mtime_ns)`, restore `status = 'online'`, clear `missing_since = NULL`, preserving `uuid`, `rev`, metadata, tags, and collections.
   - If `xxhash` only matches already-`online` rows or matches none, insert a new asset with a fresh `uuid`.

---

## 3. Media Pipeline (`internal/media`, `CGO_ENABLED=0`)

Core application logic (scanning, SQLite, tags, collections, export orchestration, watermark and EXIF frame layout/compositing) is pure Go and platform-agnostic. Only image reading, metadata extraction, and image encoding sit behind `internal/media` interfaces.

### Interface Boundaries
- **`MetadataReader`**: extracts normalized EXIF and XMP fields (`make`, `model`, `lens_model`, focal length, aperture, shutter speed, ISO, exposure bias, `DateTimeOriginal`, GPS, serials, orientation, color space) across JPEG, PNG (`eXIf` and `iTXt` XMP chunks), HEIC, WebP, TIFF, and RAW containers.
- **`ImageDecoder`**: decodes and optionally downscales a source file into an sRGB `image.Image` with source EXIF orientation applied and source color profiles (Display P3 `nclx`/ICC, AdobeRGB, ProPhoto RGB, 16-bit PNG, HDR Gain Map HEIC) mapped to sRGB.
- **`ImageEncoder`**:
  - `SupportedFormats() []Format` declares which output formats the current platform backend can encode.
  - `Encode(img image.Image, opts EncodeOptions) ([]byte, error)` encodes an sRGB `image.Image` with all file metadata stripped.

### `darwin` Native Implementation (`//go:build darwin`, first milestone backend)
- Uses `ebitengine/purego` calling macOS `ImageIO` (`CGImageSource` / `CGImageDestination`) and `CoreGraphics` (`CGBitmapContextCreate` with `kCGColorSpaceSRGB`).
- **Supported decode inputs**: `PNG` (including 16-bit wide-gamut LR/PS exports), `JPEG`, `WebP`, `HEIC` (including 10-bit and Apple HDR Gain Map), `TIFF`, and macOS-supported camera `RAW` (`CR3`, `RAF`, `ARW`, `NEF`, `DNG`, `CR2`).
- **Decode pipeline**:
  1. Open source via `CGImageSourceCreateWithURL` (`kCGImageSourceShouldCache = false`).
  2. Read EXIF and XMP properties via `CGImageSourceCopyPropertiesAtIndex`.
  3. Decode/downsample via `CGImageSourceCreateThumbnailAtIndex` (`kCGImageSourceCreateThumbnailFromImageAlways = true`, `kCGImageSourceCreateThumbnailWithTransform = true`) for thumbnails/previews, or full-resolution decode for export.
  4. Render into `CGBitmapContextCreate` with `kCGColorSpaceSRGB` to guarantee accurate sRGB gamut conversion; convert premultiplied alpha to straight alpha when the source has transparency, or use `kCGImageAlphaNoneSkipLast` for opaque images.
- **Supported encode outputs**: `jpeg`, `png`, and `heic` natively via `CGImageDestination`; `webp` via cross-platform `gen2brain/webp` (introduced in S5).

### Non-macOS Buildability (`!darwin`)
- Compiles cleanly behind the same `internal/media` interfaces without cgo. Baseline pure-Go encoding supports `jpeg`, `png`, and (from S5) `webp`. Full non-macOS decoding parity (RAW/HEIC/ICC) is documented as future work in [docs/technology.md](../technology.md) and [docs/ideas.md](../ideas.md).

### Local Thumbnail & Lightbox Preview Cache (`thumbs/`)
- **On-disk format (S1–S4 zero-WASM)**: Store local cached thumbnails and Lightbox previews as native **JPEG** (or native **PNG** when the source image contains an alpha channel). This keeps S1–S4 free of `gen2brain/webp` (`wazero` WASM) overhead; `gen2brain/webp` enters only in S5 for WebP export.
- **Grid thumbnails**: ~`800px` long edge, sRGB, generated by a bounded worker pool on ingest or in-place update.
- **Lightbox previews**: All Lightbox images are served strictly from `<libraryDir>/thumbs/`. In-threshold sRGB JPEG/WebP files are copied into `thumbs/` without re-encoding; large or wide-gamut PNG (such as 30–100MB 16-bit LR/PS exports), HEIC, RAW, TIFF, or oversized/non-sRGB images generate cached ~`2560px` sRGB previews in `thumbs/`. Missing entries regenerate (or re-copy) on demand from the original file after cache eviction or purge. Wails `AssetOptions.Middleware` serves `thumbs/` via `http.ServeContent` (`Range`, `ETag`) with path-jail validation restricted solely to `<libraryDir>/thumbs/` of open libraries.
- **Placeholders**: Pure-Go ThumbHash computed during ingest and stored base64-encoded in SQLite.

---

## 4. Export, Watermark & EXIF Frame Pipeline (S5–S6)

Export orchestration, resizing, filename templating, watermark compositing, and EXIF border frame rendering run in pure Go across all platforms. Originals are never modified.

### Multi-Format Export (S5)
- **Targets**: Export a single asset, a multi-selection, or an entire collection to a user-chosen destination directory.
- **Options**: Output format (from `ImageEncoder.SupportedFormats()`: `jpeg`, `png`, `heic` on macOS, `webp`), optional max long-edge dimension (never upscale above source dimensions), encoder quality (where applicable), and filename template.
- **Metadata policy**: Exported files strip **all** file metadata (EXIF, XMP, GPS, device serials) by default across all four formats so output behavior and privacy guarantees are identical across JPEG, PNG, HEIC, and WebP.

### Watermarks & EXIF Photo Frames (S6)
- **Text & PNG logo watermarks**: Sized as a percentage of the image short edge (keeping proportions consistent across portrait/landscape and varying export sizes), positioned on a 9-grid anchor with configurable margin and opacity.
- **EXIF shooting-parameter frames**: Built-in border frame layouts rendering effective shooting metadata resolved strictly through `asset_exif_overrides.cleared_fields` → `asset_exif_overrides` → `asset_exif` (camera make/model, lens, focal length, aperture, shutter speed, ISO, capture date). Frames must not read `assets.captured_at` directly (which falls back to file `mtime_ns`), so an un-annotated PNG does not print its file export timestamp. Any field that is missing or explicitly cleared in `cleared_fields` is omitted without leaving blank labels or broken separators.
- **Preview parity**: The export dialog renders a live preview matching the final full-resolution composited output.

---

## 5. Deferred: Public Derivatives (`S7+`)

> **Status: Deferred** — Retained for future `folio-server` work (see [docs/spec/public-api.md](public-api.md) and [docs/ideas.md](../ideas.md)).

- Stored under `<libraryDir>/derivatives/<uuid[:2]>/<uuid>/<rev>/{sm,md,lg}.webp` (`sm: 800px`, `md: 1600px`, `lg: 2560px`, sRGB, metadata stripped, never upscaled).
- Generated only for assets in published collections; garbage-collected only when `(uuid, rev)` is no longer referenced by any published collection, preserving derivatives for `offline` roots and `missing` assets.
