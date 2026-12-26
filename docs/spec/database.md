# Database Contract (`SQLite` + `sqlc` + `FTS5`)

This specification is the single source of truth for per-library SQLite connections, the canonical `001_init.sql` schema, full-text search indexing, and forward-only migrations.

---

## 1. Driver & Connection Contracts

- **Driver**: `modernc.org/sqlite` (driver name `"sqlite"`, `CGO_ENABLED=0`, FTS5 built in).
- **Database file**: `<libraryDir>/library.db` — one independent SQLite database per library (see [docs/spec/storage-and-media.md](storage-and-media.md)).
- **Connection-level PRAGMAs**: Pass all pragmas in the DSN URI so every pooled connection inherits them automatically.

### Writer (`cmd/folio` — sole writer)
- DSN:
  `file:<libraryDir>/library.db?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=journal_size_limit(67108864)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)&_pragma=cache_size(-8000)&_pragma=temp_store(MEMORY)`
- Pool settings: `db.SetMaxOpenConns(1)` (`SetMaxIdleConns(1)`) to serialize writes inside the desktop process, running `PRAGMA optimize=0x10002` only when migrations advance `user_version` and `PRAGMA optimize` inside a bounded close sequence.
- Write transactions: open with `BEGIN IMMEDIATE` so write-lock acquisition fails fast instead of deadlocking on read-to-write upgrades.
- Read-only companion pool: each desktop session also opens a read-only WAL pool via `store.OpenReader` (`SetMaxOpenConns(4)`, `SetMaxIdleConns(1)`, `SetConnMaxIdleTime(30s)`) for grid asset listing, catalog snapshots, and thumbnail source resolution so read queries do not queue behind scanner or ThumbHash write transactions.
- Library lifecycle: each open library session owns its writer and reader pools (`db.Close()` on session close). Switching the active UI library leaves the previous library's pools open while its in-flight background jobs (scan, thumbnail, export) complete, then closes them once idle or on application shutdown.

### Reader (`store.OpenReader` & deferred `cmd/folio-server`, strictly read-only)
- DSN:
  `file:<libraryDir>/library.db?mode=ro&_pragma=busy_timeout(5000)&_pragma=query_only(1)&_pragma=foreign_keys(1)&_pragma=cache_size(-4000)&_pragma=temp_store(MEMORY)`
- Never pass `immutable=1` while `cmd/folio` may write concurrently.
- Pool settings: `db.SetMaxOpenConns(4)`, `db.SetMaxIdleConns(1)`, `db.SetConnMaxIdleTime(30s)` to bound per-session page-cache retention while keeping `-shm` read marks stable.
- OS permission requirement: under WAL mode, `mode=ro` readers write read marks to `-shm` and may need to create `-shm` when no writer is open, so the OS user running the reader process must have write permission on `<libraryDir>`.

---

## 2. Canonical Schema (`001_init.sql`)

> Sequential integer `id` columns are internal SQLite keys only. Any future public DTOs must only expose `assets.uuid`, `assets.rev`, and collection public identifiers.

### `roots`
Watched source folders belonging to the current library (local or removable drives).

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY` |
| `abs_path` | `TEXT` | `NOT NULL UNIQUE` (canonical cleaned path; nested/overlapping roots rejected at application layer) |
| `label` | `TEXT` | `NOT NULL` (display name) |
| `status` | `TEXT` | `NOT NULL DEFAULT 'online'` (`'online' \| 'offline'`) |
| `last_scan_at` | `INTEGER` | Nullable Unix epoch nanoseconds |
| `created_at` | `INTEGER` | `NOT NULL` Unix epoch nanoseconds |

### `assets`
One row per indexed physical file (`1:1`). RAW and same-name JPEG files are separate rows.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY` |
| `uuid` | `TEXT` | `NOT NULL UNIQUE` (immutable identity, UUIDv4/v7) |
| `rev` | `INTEGER` | `NOT NULL DEFAULT 1` (incremented on in-place content change) |
| `root_id` | `INTEGER` | `NOT NULL REFERENCES roots(id) ON DELETE CASCADE` |
| `rel_path` | `TEXT` | `NOT NULL` (POSIX `/` relative to `roots.abs_path`) |
| `filename` | `TEXT` | `NOT NULL` (basename stored explicitly for FTS5 external content sync) |
| `status` | `TEXT` | `NOT NULL DEFAULT 'online'` (`'online' \| 'missing'`) |
| `missing_since` | `INTEGER` | Nullable Unix epoch nanoseconds |
| `format` | `TEXT` | `NOT NULL` (lowercase format tag: `'png'`, `'jpeg'`, `'heic'`, `'webp'`, `'tiff'`, `'raw'`, extensible for additional still-image formats) |
| `mime` | `TEXT` | `NOT NULL` |
| `size_bytes` | `INTEGER` | `NOT NULL` |
| `mtime_ns` | `INTEGER` | `NOT NULL` |
| `xxhash` | `TEXT` | `NOT NULL` (hex xxHash64 of head 64KB + tail 64KB + 8-byte little-endian size) |
| `width` | `INTEGER` | `NOT NULL` (effective display width after EXIF orientation) |
| `height` | `INTEGER` | `NOT NULL` (effective display height after EXIF orientation) |
| `orientation` | `INTEGER` | `NOT NULL DEFAULT 1` (`1..8` source EXIF orientation) |
| `thumbhash` | `TEXT` | `NOT NULL DEFAULT ''` (standard base64 ThumbHash) |
| `thumbhash_failed_rev` | `INTEGER` | `NOT NULL DEFAULT 0` (added in `003`; set to `rev` after a permanent idle ThumbHash decode failure so backfill skips the asset until `rev` increments on content change) |
| `title` | `TEXT` | `NOT NULL DEFAULT ''` |
| `caption` | `TEXT` | `NOT NULL DEFAULT ''` |
| `alt` | `TEXT` | `NOT NULL DEFAULT ''` |
| `tags_text` | `TEXT` | `NOT NULL DEFAULT ''` (space-delimited normalized tag names for FTS5) |
| `rating` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5)` |
| `pick_status` | `TEXT` | `NOT NULL DEFAULT 'none'` (`'none' \| 'pick' \| 'reject'`) |
| `captured_at` | `INTEGER` | Nullable Unix epoch nanoseconds (effective timestamp: `NULL` if `"captured_at"` is in `asset_exif_overrides.cleared_fields`, else `asset_exif_overrides.captured_at` if non-NULL, else `asset_exif.captured_at` if non-NULL, else `mtime_ns`; updated on scan and override edits) |
| `created_at` | `INTEGER` | `NOT NULL` |
| `updated_at` | `INTEGER` | `NOT NULL` |

- Unique constraint: `UNIQUE(root_id, rel_path)`
- Indexes (`001_init.sql` + `002_assets_query_indexes.sql`):
  - `idx_assets_xxhash_status ON assets(xxhash, status)` (move detection checks `status = 'missing'`)
  - `idx_assets_captured ON assets(captured_at DESC, id DESC)`
  - `idx_assets_format ON assets(format)`
  - `idx_assets_root_captured ON assets(root_id, captured_at DESC, id DESC)` (added in `002`)
  - `idx_assets_root_status_captured ON assets(root_id, status, captured_at DESC, id DESC)` (added in `002`; replaces `idx_assets_root_status`, which was dropped in `002`)
  - `idx_assets_missing_thumbhash ON assets(captured_at DESC, id DESC) WHERE status = 'online' AND thumbhash = ''` (partial index added in `002`)

### `asset_exif`
Read-only metadata snapshot extracted from file EXIF and XMP chunks (including PNG `eXIf` and `iTXt` XMP). Refreshed on in-place content rescans.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `asset_id` | `INTEGER` | `PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE` |
| `make` | `TEXT` | Camera manufacturer |
| `model` | `TEXT` | Camera model |
| `lens_model` | `TEXT` | Lens name |
| `focal_length_mm` | `REAL` | Physical focal length in mm |
| `focal_length_35mm` | `INTEGER` | 35mm-equivalent focal length |
| `aperture` | `REAL` | F-number |
| `shutter_speed` | `TEXT` | Formatted exposure time (e.g. `"1/250"`) |
| `iso` | `INTEGER` | ISO sensitivity |
| `exposure_bias` | `REAL` | Exposure compensation in EV |
| `captured_at` | `INTEGER` | Nullable Unix epoch nanoseconds from extracted `DateTimeOriginal` |
| `color_space` | `TEXT` | Diagnostic (e.g. `"Display P3"`, `"AdobeRGB"`, `"sRGB"`) |
| `gps_lat` | `REAL` | Latitude |
| `gps_lon` | `REAL` | Longitude |
| `gps_alt` | `REAL` | Altitude in meters |
| `camera_serial` | `TEXT` | Body serial number |
| `lens_serial` | `TEXT` | Lens serial number |

### `asset_exif_overrides`
Manual shooting-parameter overrides stored in SQLite only (never written back to original files and never overwritten by rescans). Covers the 9 shooting parameters and `captured_at`; excludes GPS and serial fields.

| Column | Type | Notes |
| :--- | :--- | :--- |
| `asset_id` | `INTEGER` | `PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE` |
| `make` | `TEXT` | Nullable override |
| `model` | `TEXT` | Nullable override |
| `lens_model` | `TEXT` | Nullable override |
| `focal_length_mm` | `REAL` | Nullable override |
| `focal_length_35mm` | `INTEGER` | Nullable override |
| `aperture` | `REAL` | Nullable override |
| `shutter_speed` | `TEXT` | Nullable override |
| `iso` | `INTEGER` | Nullable override |
| `exposure_bias` | `REAL` | Nullable override |
| `captured_at` | `INTEGER` | Nullable Unix epoch nanoseconds override |
| `cleared_fields` | `TEXT` | `NOT NULL DEFAULT ''` (comma-delimited sorted column names explicitly hidden by the user, e.g. `"exposure_bias,lens_model"`) |
| `updated_at` | `INTEGER` | `NOT NULL` |

**Resolution order per field** (used by the inspector panel and S6 EXIF frames):
1. If the field name appears in `cleared_fields`, resolve as empty/hidden.
2. Otherwise, if the override column is non-NULL, use the override value.
3. Otherwise, fall back to `asset_exif`.

Whenever `asset_exif_overrides.captured_at` or `cleared_fields` changes `captured_at`, recompute and update `assets.captured_at` inside the same transaction so capture-year filtering and sorting stay consistent.

### `tags` & `asset_tags`
Flat normalized tags (synchronized into `assets.tags_text` for FTS5).

- `tags(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)`
- `asset_tags(asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE, tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY (asset_id, tag_id))`
- Index: `idx_asset_tags_tag ON asset_tags(tag_id, asset_id)`

### `collections` & `collection_items`
Desktop collections for organizing curated groups and batch exports (included in `001_init.sql`).

| Column (`collections`) | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY` |
| `title` | `TEXT` | `NOT NULL` |
| `description` | `TEXT` | `NOT NULL DEFAULT ''` |
| `cover_asset_id` | `INTEGER` | `REFERENCES assets(id) ON DELETE SET NULL` |
| `created_at` | `INTEGER` | `NOT NULL` |
| `updated_at` | `INTEGER` | `NOT NULL` |

- `collection_items`:
  - `collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE`
  - `asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE`
  - `position INTEGER NOT NULL`
  - `added_at INTEGER NOT NULL`
  - `PRIMARY KEY (collection_id, asset_id)`
  - Indexes: `idx_collection_items_order ON collection_items(collection_id, position)`, `idx_collection_items_asset ON collection_items(asset_id)`
- Publishing-only columns (`slug`, `share_token`, `visibility`, `include_exif`, `include_gps`, `include_serial`) are omitted from `001_init.sql` and will be added via a forward migration (`003_*.sql`) when S7+ (`folio-server`) is implemented.

---

## 3. Full-Text Search (`fts_assets`)

```sql
CREATE VIRTUAL TABLE fts_assets USING fts5(
    filename,
    title,
    caption,
    alt,
    tags_text,
    content='assets',
    content_rowid='id',
    tokenize='trigram'
);
```

- **Tokenizer**: SQLite's built-in `trigram` tokenizer provides CJK and Latin substring search without cgo or external tokenizers.
- **Synchronization**: Maintained atomically via `AFTER INSERT`, `AFTER DELETE`, and `AFTER UPDATE OF filename, title, caption, alt, tags_text` triggers on `assets`.
- **Query handling**:
  - The Go query builder splits user input into whitespace-separated terms and escapes/quotes each term before binding to `MATCH ?` so characters such as `-`, `*`, `"`, or `OR` never cause FTS5 syntax errors.
  - Because FTS5 `trigram` only matches terms with at least 3 Unicode runes, any term shorter than 3 runes (for example two Chinese characters such as `"京都"` or `"胶片"`) falls back automatically to a parameterized `LIKE '%term%' ESCAPE '\'` predicate across `filename`, `title`, `caption`, `alt`, and `tags_text`.

---

## 4. Migration Rules

- Tracked via `PRAGMA user_version` (`1` after `001_init.sql`, `2` after `002_assets_query_indexes.sql`, `3` after `003_thumbhash_failed_rev.sql`).
- Embedded SQL files live in `internal/store/migrations/` (`001_init.sql`, `002_*.sql`, ...), each executed inside a `BEGIN IMMEDIATE` transaction that updates `PRAGMA user_version`.
- Never edit a committed migration file. Schema evolution is forward-only.
- Because SQLite virtual tables do not support `ALTER TABLE ADD COLUMN`, changing indexed FTS5 columns requires dropping `fts_assets` and its triggers, recreating them, and running `INSERT INTO fts_assets(fts_assets) VALUES('rebuild');`.
