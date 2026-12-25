-- name: ListScanAssetsByRoot :many
SELECT
    id,
    rel_path,
    status,
    size_bytes,
    mtime_ns,
    xxhash
FROM assets
WHERE root_id = ?;

-- name: ListOnlineAssetsByRoot :many
SELECT id, rel_path FROM assets
WHERE root_id = ? AND status = 'online';

-- name: InsertAsset :one
INSERT INTO assets (
    uuid,
    rev,
    root_id,
    rel_path,
    filename,
    status,
    format,
    mime,
    size_bytes,
    mtime_ns,
    xxhash,
    width,
    height,
    orientation,
    thumbhash,
    captured_at,
    created_at,
    updated_at
) VALUES (
    ?, 1, ?, ?, ?, 'online', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
)
RETURNING *;

-- name: TouchAssetOnline :one
UPDATE assets
SET status = 'online',
    missing_since = NULL,
    mtime_ns = ?,
    updated_at = ?
WHERE id = ?
RETURNING *;

-- name: UpdateAssetContent :one
UPDATE assets
SET rev = rev + 1,
    status = 'online',
    missing_since = NULL,
    format = ?,
    mime = ?,
    size_bytes = ?,
    mtime_ns = ?,
    xxhash = ?,
    width = ?,
    height = ?,
    orientation = ?,
    thumbhash = ?,
    captured_at = ?,
    updated_at = ?
WHERE id = ?
RETURNING *;

-- name: MarkAssetMissing :exec
UPDATE assets
SET status = 'missing',
    missing_since = ?,
    updated_at = ?
WHERE id = ? AND status = 'online';

-- name: FindMissingAssetsByHash :many
SELECT
    id,
    root_id,
    filename,
    missing_since
FROM assets
WHERE xxhash = ? AND status = 'missing'
ORDER BY missing_since DESC, id ASC;

-- name: ListMissingAssetHashes :many
SELECT DISTINCT xxhash FROM assets
WHERE status = 'missing';

-- name: RelinkAsset :one
UPDATE assets
SET root_id = ?,
    rel_path = ?,
    filename = ?,
    mtime_ns = ?,
    status = 'online',
    missing_since = NULL,
    updated_at = ?
WHERE id = ?
RETURNING *;

-- name: RebindMissingAsset :exec
UPDATE assets
SET rev = rev + 1,
    root_id = ?,
    rel_path = ?,
    filename = ?,
    format = ?,
    mime = ?,
    size_bytes = ?,
    mtime_ns = ?,
    xxhash = ?,
    width = ?,
    height = ?,
    orientation = ?,
    thumbhash = ?,
    captured_at = ?,
    status = 'online',
    missing_since = NULL,
    updated_at = ?
WHERE id = ? AND status = 'missing';

-- name: ListAssetUUIDsByRoot :many
SELECT uuid FROM assets
WHERE root_id = ?;
