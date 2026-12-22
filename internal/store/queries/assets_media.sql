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
