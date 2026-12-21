-- name: ListGridAssetsByRoot :many
SELECT
    id,
    uuid,
    rev,
    root_id,
    rel_path,
    filename,
    status,
    format,
    width,
    height,
    thumbhash,
    rating,
    pick_status,
    captured_at
FROM assets
WHERE root_id = ?
ORDER BY captured_at DESC, id DESC;

-- name: ListGridAssets :many
SELECT
    id,
    uuid,
    rev,
    root_id,
    rel_path,
    filename,
    status,
    format,
    width,
    height,
    thumbhash,
    rating,
    pick_status,
    captured_at
FROM assets
ORDER BY captured_at DESC, id DESC;

-- name: ListScanAssetsByRoot :many
SELECT
    id,
    uuid,
    rev,
    rel_path,
    status,
    size_bytes,
    mtime_ns,
    xxhash
FROM assets
WHERE root_id = ?;

-- name: GetThumbSourceByUUID :one
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.status,
    a.format,
    a.size_bytes,
    a.width,
    a.height,
    a.orientation,
    a.thumbhash,
    e.color_space,
    r.abs_path AS root_abs_path,
    r.status AS root_status
FROM assets a
JOIN roots r ON r.id = a.root_id
LEFT JOIN asset_exif e ON e.asset_id = a.id
WHERE a.uuid = ?;

-- name: ListAssetsByRoot :many
SELECT * FROM assets
WHERE root_id = ?
ORDER BY captured_at DESC, id DESC;

-- name: ListAssets :many
SELECT * FROM assets
ORDER BY captured_at DESC, id DESC;

-- name: ListOnlineAssetsByRoot :many
SELECT id, rel_path FROM assets
WHERE root_id = ? AND status = 'online'
ORDER BY id ASC;

-- name: GetAssetByID :one
SELECT * FROM assets
WHERE id = ?;

-- name: GetAssetWithRootByID :one
SELECT
    a.*,
    r.label AS root_label,
    r.abs_path AS root_abs_path,
    r.status AS root_status
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.id = ?;

-- name: UpdateAssetTriage :one
UPDATE assets
SET rating = ?,
    pick_status = ?,
    updated_at = ?
WHERE id = ?
RETURNING *;

-- name: UpdateAssetTextMetadata :one
UPDATE assets
SET title = ?,
    caption = ?,
    alt = ?,
    updated_at = ?
WHERE id = ?
RETURNING *;

-- name: UpdateAssetCapturedAt :one
UPDATE assets
SET captured_at = ?,
    updated_at = ?
WHERE id = ?
RETURNING *;

-- name: GetAssetByUUID :one
SELECT * FROM assets
WHERE uuid = ?;

-- name: GetAssetByRootRelPath :one
SELECT * FROM assets
WHERE root_id = ? AND rel_path = ?;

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
SELECT * FROM assets
WHERE xxhash = ? AND status = 'missing'
ORDER BY missing_since DESC, id ASC;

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

-- name: UpdateAssetThumbhash :exec
UPDATE assets
SET thumbhash = ?,
    updated_at = ?
WHERE id = ?;

-- name: UpdateAssetThumbhashIfEmpty :execrows
UPDATE assets
SET thumbhash = ?,
    updated_at = ?
WHERE id = ? AND thumbhash = '';

-- name: MarkAssetThumbhashFailed :execrows
UPDATE assets
SET thumbhash_failed_rev = ?,
    updated_at = ?
WHERE id = ? AND rev = ? AND thumbhash = '';

-- name: CountThumbhashProgress :one
SELECT
    COUNT(*) AS total,
    CAST(COALESCE(SUM(CASE WHEN a.thumbhash = '' AND a.thumbhash_failed_rev <> a.rev THEN 1 ELSE 0 END), 0) AS INTEGER) AS remaining
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.status = 'online' AND r.status = 'online';

-- name: CountOnlineAssets :one
SELECT COUNT(*) FROM assets
WHERE status = 'online';

-- name: CountMissingAssets :one
SELECT COUNT(*) FROM assets
WHERE status = 'missing';

-- name: CountRootAssetsByStatus :one
SELECT COUNT(*) FROM assets
WHERE root_id = ? AND status = ?;

-- name: ListOnlineAssetsWithRootPathByRoot :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.thumbhash,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online'
ORDER BY a.captured_at DESC, a.id DESC;

-- name: ListRecentOnlineAssetsWithRootPathByRoot :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.thumbhash,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online'
ORDER BY a.captured_at DESC, a.id DESC
LIMIT ?;

-- name: ListOnlineAssetsMissingThumbhashByRoot :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online' AND a.thumbhash = '' AND a.thumbhash_failed_rev <> a.rev
ORDER BY a.captured_at DESC, a.id DESC;

-- name: ListOnlineAssetsWithRootPathByRootPageCapturedFirst :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.thumbhash,
    a.captured_at,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online' AND a.captured_at IS NOT NULL
ORDER BY a.captured_at DESC, a.id DESC
LIMIT ?;

-- name: ListOnlineAssetsWithRootPathByRootPageAfterCaptured :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.thumbhash,
    a.captured_at,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online' AND a.captured_at IS NOT NULL
    AND (a.captured_at < ? OR (a.captured_at = ? AND a.id < ?))
ORDER BY a.captured_at DESC, a.id DESC
LIMIT ?;

-- name: ListOnlineAssetsWithRootPathByRootPageNullFirst :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.thumbhash,
    a.captured_at,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online' AND a.captured_at IS NULL
ORDER BY a.captured_at DESC, a.id DESC
LIMIT ?;

-- name: ListOnlineAssetsWithRootPathByRootPageAfterNull :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.thumbhash,
    a.captured_at,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online' AND a.captured_at IS NULL AND a.id < ?
ORDER BY a.captured_at DESC, a.id DESC
LIMIT ?;

-- name: ListOnlineAssetsMissingThumbhashByRootPageCapturedFirst :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.captured_at,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online' AND a.thumbhash = '' AND a.thumbhash_failed_rev <> a.rev AND a.captured_at IS NOT NULL
ORDER BY a.captured_at DESC, a.id DESC
LIMIT ?;

-- name: ListOnlineAssetsMissingThumbhashByRootPageAfterCaptured :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.captured_at,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online' AND a.thumbhash = '' AND a.thumbhash_failed_rev <> a.rev AND a.captured_at IS NOT NULL
    AND (a.captured_at < ? OR (a.captured_at = ? AND a.id < ?))
ORDER BY a.captured_at DESC, a.id DESC
LIMIT ?;

-- name: ListOnlineAssetsMissingThumbhashByRootPageNullFirst :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.captured_at,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online' AND a.thumbhash = '' AND a.thumbhash_failed_rev <> a.rev AND a.captured_at IS NULL
ORDER BY a.captured_at DESC, a.id DESC
LIMIT ?;

-- name: ListOnlineAssetsMissingThumbhashByRootPageAfterNull :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.captured_at,
    r.abs_path AS root_abs_path
FROM assets a
JOIN roots r ON r.id = a.root_id
WHERE a.root_id = ? AND a.status = 'online' AND r.status = 'online' AND a.thumbhash = '' AND a.thumbhash_failed_rev <> a.rev AND a.captured_at IS NULL AND a.id < ?
ORDER BY a.captured_at DESC, a.id DESC
LIMIT ?;

-- name: ListAssetUUIDsByRoot :many
SELECT uuid FROM assets
WHERE root_id = ?;
