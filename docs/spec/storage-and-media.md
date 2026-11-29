# Storage, Scanning & Media Pipeline Contract

This specification defines the `~/.folio` directory layout, Lightroom-style scanner state machine, `internal/media` boundaries, and derivative lifecycle rules.

---

## 1. Data Directory (`~/.folio`)

- **Default path**: `filepath.Join(os.UserHomeDir(), ".folio")`.
- **Overrides**: `--data-dir <path>` CLI flag takes precedence over `FOLIO_DATA_DIR` environment variable.
- **Local filesystem check**: On startup, detect and reject/warn if `<dataDir>` sits on SMB, NFS, or cloud-synced storage (SQLite WAL requires local `mmap`/`fcntl` locks).

### Directory Layout
```text
~/.folio/
  config.json         # server listen addr, CORS origins, thumbnail cache cap, settings
  library.db          # SQLite database (+ library.db-wal, library.db-shm)
  thumbs/             # desktop HiDPI grid thumbnails & cached high-res previews (excluded from Time Machine)
  derivatives/        # public metadata-stripped sRGB WebP files (excluded from Time Machine by default)
    <uuid[:2]>/<uuid>/<rev>/{sm,md,lg}.webp
```

### macOS Time Machine & Cache Policy
- **Time Machine exclusion**: When creating `thumbs/` (and `derivatives/` unless user opts into backing up derivatives), `folio` applies a non-root macOS Time Machine exclusion (`tmutil addexclusion` without `-p`, or `com.apple.metadata:com_apple_backup_excludeItem` xattr via `golang.org/x/sys/unix.Setxattr`).
- **Thumbnail eviction**: Because `~/.folio/thumbs/` is not auto-purged by macOS under disk pressure, `folio` enforces a configurable disk cap (LRU eviction by last access/mtime) plus a manual cache-clear action. Missing thumbnails regenerate asynchronously on demand from original files.
- **Derivatives sharing across collections**: Storing derivatives under `<uuid[:2]>/<uuid>/<rev>/` prevents duplicating WebP files when one asset belongs to multiple published collections; SQLite still verifies `(token, uuid, rev)` on every `folio-server` request.

---

## 2. Scanner & Identity State Machine

### Core Rules
- **Non-destructive guarantee**: Never modify, move, rename, or delete original files.
- **Separate RAW & JPEG assets**: `DSC0001.ARW` and `DSC0001.JPG` are indexed as two independent `assets` rows (`1:1` per physical file).
- **Default ignore list**: Skip `.DS_Store`, `._*` (AppleDouble), `.Trashes`, `.Spotlight-V100`, `.fseventsd`, `@eaDir`, `Thumbs.db`, `.git`, and all symlinks (prevents directory traversal loops).
- **Identity fingerprint (`xxhash`)**: `xxHash64` computed over head 64KB + tail 64KB + 8-byte little-endian file size (for files ≤ 128KB, hash full file + size).

### Scan Transitions (Lightroom Model)
1. **Root availability check**:
   - If `roots.abs_path` does not exist or fails `stat` (external drive unplugged / permission revoked), mark `roots.status = 'offline'`, **abort missing sweep**, and keep all `assets`, metadata, and `derivatives/` intact.
   - Otherwise mark `roots.status = 'online'`.
2. **Walk `online` root**:
   - `(root_id, rel_path)` exists in DB with matching `size_bytes` and `mtime_ns` → ensure `status = 'online'`, clear `missing_since`, done.
   - `(root_id, rel_path)` exists in DB with changed `size_bytes` or `mtime_ns` → recompute `xxhash`:
     - `xxhash` unchanged → update `mtime_ns` only (no `rev` bump).
     - `xxhash` changed → **In-place edit / re-export**: update `size_bytes`, `mtime_ns`, `xxhash`, EXIF, dimensions, `thumbhash`; preserve `uuid` and curation metadata; increment `rev`; regenerate local thumb and any active public derivatives.
3. **Missing sweep** (only for `online` root after full walk completes without I/O errors):
   - Any DB asset under `root_id` with `status = 'online'` not visited during this walk → set `status = 'missing'`, `missing_since = now`. Never auto-delete from DB or delete published derivatives.
4. **New path resolution** (`(root_id, rel_path)` not in DB):
   - Compute `xxhash` and query `assets` where `xxhash = ? AND status = 'missing'`.
   - If a matching `missing` asset exists (prefer same `root_id`, then same `filename` if multiple): **Move / Rename** → update `(root_id, rel_path, filename, mtime_ns)`, restore `status = 'online'`, `missing_since = NULL`, preserving `uuid`, `rev`, curation metadata, and derivatives.
   - If `xxhash` only matches already-`online` assets (or matches none): insert a **new asset** with a fresh `uuid` (never hijack an existing `online` path).

---

## 3. Media Pipeline (`internal/media`, `CGO_ENABLED=0`)

### Interface Boundaries
Keep decoding/metadata isolated behind platform-neutral Go interfaces so `darwin` uses native acceleration while `!darwin` stays buildable:
- `MetadataReader`: extracts normalized EXIF fields (`make`, `model`, `lens`, focal length, aperture, shutter, ISO, GPS, serials, capture time, orientation, color space).
- `ImageDecoder`: decodes and downscales source media into an sRGB `image.Image` respecting EXIF orientation + `orientation_override`.
- `WebPEncoder`: encodes sRGB `image.Image` to metadata-stripped WebP bytes (`gen2brain/webp` via `wazero`).

### `darwin` Native Implementation (`ebitengine/purego` → `ImageIO` + `CoreGraphics`)
- Supported inputs: `JPEG`, `PNG`, `WebP`, `HEIC` (including 10-bit & Apple HDR Gain Map), camera `RAW` (`CR3`, `RAF`, `ARW`, `NEF`, `DNG`, `CR2`, etc. supported by macOS `ImageIO`).
- Pipeline:
  1. Load file via `CGImageSourceCreateWithURL` / `CGImageSourceCreateWithData` (`kCGImageSourceShouldCache = false`).
  2. Extract properties via `CGImageSourceCopyPropertiesAtIndex`.
  3. Generate downsampled `CGImage` via `CGImageSourceCreateThumbnailAtIndex` with `kCGImageSourceCreateThumbnailFromImageAlways = true`, `kCGImageSourceCreateThumbnailWithTransform = true`, and target long-edge max pixel size.
  4. Draw into `CGBitmapContextCreate` backed by `CGColorSpaceCreateWithName(kCGColorSpaceSRGB)` to guarantee Display P3 (`nclx` + ICC) and AdobeRGB gamut mapping into sRGB.
  5. Apply non-destructive `orientation_override` (if set) before encoding.
  6. Pass sRGB pixel buffer to `gen2brain/webp` (`wazero` bounded worker pool with `sync.Pool` byte buffers) — converting premultiplied RGBA to straight alpha when source has alpha, or using `kCGImageAlphaNoneSkipLast` for opaque photographs.

### Derivative Tiers & Garbage Collection
- **Local grid thumbnails (`thumbs/`)**: ~`800px` long edge, sRGB, generated on ingest/edit.
- **Lightbox high-res preview**: JPEG/PNG/WebP stream originals via Wails `AssetOptions.Middleware` (`http.ServeContent`); HEIC/RAW stream cached sRGB high-res previews (~`2560px` long edge) from `thumbs/`.
- **Public derivatives (`derivatives/`)**: generated **only** for assets belonging to at least one `unlisted` or `public` collection, in fixed long-edge WebP tiers:
  - `sm`: `800px`
  - `md`: `1600px`
  - `lg`: `2560px`
  - Never upscale above the source's natural long-edge resolution (cap target size to source dimensions while keeping tier key `sm`/`md`/`lg` or omitting tiers larger than source if configured—record exact upscaling policy during Slice 3).
- **Garbage Collection**:
  - Delete `derivatives/<uuid[:2]>/<uuid>/<rev>/` only when `(uuid, rev)` is no longer referenced by any asset in a `public` or `unlisted` collection (including superseded `< oldRev`).
  - **Never** delete derivatives for `offline` roots or `missing` assets that remain inside a published collection.
