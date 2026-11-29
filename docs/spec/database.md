# Database Contract (`SQLite` + `sqlc` + `FTS5`)

This specification defines the SQLite connection rules, canonical schema contract for `001_init.sql`, indexing strategy, and migration invariants.

---

## 1. Driver & Connection Contracts

- **Driver**: `modernc.org/sqlite` (registered driver name: `"sqlite"`, pure Go, `CGO_ENABLED=0`, FTS5 built in).
- **Database file**: `<dataDir>/library.db` (default `~/.folio/library.db`). Must reside on a local filesystem (never SMB/NFS/cloud-synced directories).
- **Connection-level PRAGMAs**: Pass all pragmas in the DSN URI so every pooled connection receives them automatically.

### Writer (`cmd/folio` — sole writer)
- DSN:
  `file:<dataDir>/library.db?_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)`
- Pool settings: `db.SetMaxOpenConns(1)` to serialize writes cleanly inside the desktop process.
- Write transactions: always open with `BEGIN IMMEDIATE` so write-lock acquisition fails fast rather than deadlocking on read-to-write lock upgrades.

### Reader (`cmd/folio-server` — strictly read-only)
- DSN:
  `file:<dataDir>/library.db?mode=ro&_pragma=busy_timeout(5000)&_pragma=query_only(1)&_pragma=foreign_keys(1)`
- Never pass `immutable=1` while `cmd/folio` may open and write concurrently.
- Pool settings: `db.SetMaxOpenConns(4)`, `db.SetMaxIdleConns(4)` to keep `-shm` read marks stable and avoid open/close churn.
- **OS permission requirement**: Under WAL mode, `mode=ro` readers still write read-marks to `-shm` and must be able to create `-shm` if `cmd/folio` closed cleanly and removed sidecar files. The OS user running `folio-server` must therefore have write permission on `<dataDir>` (satisfied automatically when both processes run under the same user).

---

## 2. Canonical Schema (`001_init.sql` Contract)

> Sequential integer `id` columns are internal SQLite keys only. Public DTOs must only expose `assets.uuid`, `assets.rev`, `collections.slug`, and `collections.share_token`.

### `roots`
Watched source folders (local or removable external drives).

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY` |
| `abs_path` | `TEXT` | `NOT NULL UNIQUE` (canonical cleaned path) |
| `label` | `TEXT` | `NOT NULL` (display name) |
| `status` | `TEXT` | `NOT NULL DEFAULT 'online'` (`'online' \| 'offline'`) |
| `last_scan_at` | `INTEGER` | Nullable Unix epoch nanoseconds |
| `created_at` | `INTEGER` | `NOT NULL` Unix epoch nanoseconds |

### `assets`
One row per indexed physical file (`1:1`). RAW and same-name JPEG files are separate rows.

| Column | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY` |
| `uuid` | `TEXT` | `NOT NULL UNIQUE` (immutable public identity, UUIDv4/v7) |
| `rev` | `INTEGER` | `NOT NULL DEFAULT 1` (incremented on in-place content change or published `orientation_override` change) |
| `root_id` | `INTEGER` | `NOT NULL REFERENCES roots(id) ON DELETE CASCADE` |
| `rel_path` | `TEXT` | `NOT NULL` (POSIX `/` relative to `roots.abs_path`) |
| `filename` | `TEXT` | `NOT NULL` (basename stored explicitly for FTS5 external content sync) |
| `status` | `TEXT` | `NOT NULL DEFAULT 'online'` (`'online' \| 'missing'`) |
| `missing_since` | `INTEGER` | Nullable Unix epoch nanoseconds |
| `format` | `TEXT` | `NOT NULL` (`'jpeg' \| 'heic' \| 'png' \| 'webp' \| 'raw'`) |
| `mime` | `TEXT` | `NOT NULL` |
| `size_bytes` | `INTEGER` | `NOT NULL` |
| `mtime_ns` | `INTEGER` | `NOT NULL` |
| `xxhash` | `TEXT` | `NOT NULL` (hex xxHash64 of head 64KB + tail 64KB + size) |
| `width` | `INTEGER` | `NOT NULL` (effective display width after initial EXIF orientation) |
| `height` | `INTEGER` | `NOT NULL` (effective display height after initial EXIF orientation) |
| `orientation` | `INTEGER` | `NOT NULL DEFAULT 1` (`1..8` EXIF orientation) |
| `orientation_override` | `INTEGER` | Nullable `1..8` (non-destructive user override) |
| `thumbhash` | `TEXT` | `NOT NULL DEFAULT ''` (standard base64 ThumbHash) |
| `title` | `TEXT` | `NOT NULL DEFAULT ''` |
| `caption` | `TEXT` | `NOT NULL DEFAULT ''` |
| `alt` | `TEXT` | `NOT NULL DEFAULT ''` |
| `tags_text` | `TEXT` | `NOT NULL DEFAULT ''` (space-delimited normalized tag names for FTS5) |
| `rating` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5)` |
| `pick_status` | `TEXT` | `NOT NULL DEFAULT 'none'` (`'none' \| 'pick' \| 'reject'`) |
| `captured_at` | `INTEGER` | Nullable Unix epoch nanoseconds (EXIF `DateTimeOriginal` fallback `mtime_ns`) |
| `created_at` | `INTEGER` | `NOT NULL` |
| `updated_at` | `INTEGER` | `NOT NULL` |

- Unique constraint: `UNIQUE(root_id, rel_path)`
- Indexes:
  - `idx_assets_xxhash_status ON assets(xxhash, status)` (move detection strictly checks `status = 'missing'`)
  - `idx_assets_root_status ON assets(root_id, status)`
  - `idx_assets_captured ON assets(captured_at DESC, id DESC)`
  - `idx_assets_format ON assets(format)`

### `asset_exif`
Separated metadata table aligned to opt-in public DTO tiers.

| Column | Type | Tier / Notes |
| :--- | :--- | :--- |
| `asset_id` | `INTEGER` | `PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE` |
| `make` | `TEXT` | Shooting tier (`include_exif`) |
| `model` | `TEXT` | Shooting tier (`include_exif`) |
| `lens_model` | `TEXT` | Shooting tier (`include_exif`) |
| `focal_length_mm` | `REAL` | Shooting tier (`include_exif`) |
| `focal_length_35mm` | `INTEGER` | Shooting tier (`include_exif`) |
| `aperture` | `REAL` | Shooting tier (`include_exif`, f-number) |
| `shutter_speed` | `TEXT` | Shooting tier (`include_exif`, e.g. `"1/250"`) |
| `iso` | `INTEGER` | Shooting tier (`include_exif`) |
| `exposure_bias` | `REAL` | Shooting tier (`include_exif`) |
| `color_space` | `TEXT` | Internal / diagnostic (e.g. `"Display P3"`, `"sRGB"`) |
| `gps_lat` | `REAL` | Location tier (`include_gps`) |
| `gps_lon` | `REAL` | Location tier (`include_gps`) |
| `gps_alt` | `REAL` | Location tier (`include_gps`) |
| `camera_serial` | `TEXT` | Serial tier (`include_serial`) |
| `lens_serial` | `TEXT` | Serial tier (`include_serial`) |

### `tags` & `asset_tags`
Normalized tag taxonomy (plus synchronized `assets.tags_text` for FTS5).

- `tags(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE)`
- `asset_tags(asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE, tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY (asset_id, tag_id))`
- Index: `idx_asset_tags_tag ON asset_tags(tag_id, asset_id)`

### `collections` & `collection_items`
Sole publishing boundary (`private`, `unlisted`, `public`).

| Column (`collections`) | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `id` | `INTEGER` | `PRIMARY KEY` |
| `slug` | `TEXT` | `UNIQUE` (URL-safe slug; nullable while `private`/`unlisted`, required when `public`) |
| `share_token` | `TEXT` | `NOT NULL UNIQUE` (random URL-safe secret token, rotatable) |
| `title` | `TEXT` | `NOT NULL` |
| `description` | `TEXT` | `NOT NULL DEFAULT ''` |
| `visibility` | `TEXT` | `NOT NULL DEFAULT 'private'` (`'private' \| 'unlisted' \| 'public'`) |
| `cover_asset_id` | `INTEGER` | `REFERENCES assets(id) ON DELETE SET NULL` |
| `include_exif` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (include_exif IN (0, 1))` |
| `include_gps` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (include_gps IN (0, 1))` |
| `include_serial` | `INTEGER` | `NOT NULL DEFAULT 0 CHECK (include_serial IN (0, 1))` |
| `created_at` | `INTEGER` | `NOT NULL` |
| `updated_at` | `INTEGER` | `NOT NULL` |

- `collection_items`:
  - `collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE`
  - `asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE`
  - `position INTEGER NOT NULL`
  - `added_at INTEGER NOT NULL`
  - `PRIMARY KEY (collection_id, asset_id)`
  - Indexes: `idx_collection_items_order ON collection_items(collection_id, position)`, `idx_collection_items_asset ON collection_items(asset_id)`

### `fts_assets` (External Content FTS5)
- Definition:
  ```sql
  CREATE VIRTUAL TABLE fts_assets USING fts5(
      filename,
      title,
      caption,
      alt,
      tags_text,
      content='assets',
      content_rowid='id',
      tokenize='unicode61'
  );
  ```
- Synchronized strictly via SQLite `AFTER INSERT`, `AFTER DELETE`, and `AFTER UPDATE OF filename, title, caption, alt, tags_text` triggers on `assets`.
- User input passed to `MATCH ?` must be sanitized/quoted in Go before binding so characters like `-`, `*`, `"`, or `OR` never trigger FTS5 syntax errors.

---

## 3. Migration Rules

- Tracked via `PRAGMA user_version` (`1` after `001_init.sql`).
- Embedded SQL files live in `internal/store/migrations/` (`001_init.sql`, `002_*.sql`, ...), each executed inside a `BEGIN IMMEDIATE` transaction that also updates `PRAGMA user_version`.
- **Never edit a committed migration file**. Schema evolution is strictly forward-only.
- Because SQLite virtual tables do not support `ALTER TABLE ADD COLUMN`, modifying indexed FTS5 columns requires dropping `fts_assets` and its triggers, recreating them, and running `INSERT INTO fts_assets(fts_assets) VALUES('rebuild');`.
