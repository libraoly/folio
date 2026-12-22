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

-- name: ListGridAssetsByTag :many
SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.filename,
    a.status,
    a.format,
    a.width,
    a.height,
    a.thumbhash,
    a.rating,
    a.pick_status,
    a.captured_at
FROM assets a
JOIN asset_tags at ON at.asset_id = a.id
WHERE at.tag_id = ?
ORDER BY a.captured_at DESC, a.id DESC;

-- name: ListAssetsByRoot :many
SELECT * FROM assets
WHERE root_id = ?
ORDER BY captured_at DESC, id DESC;

-- name: ListAssets :many
SELECT * FROM assets
ORDER BY captured_at DESC, id DESC;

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

-- name: GetAssetByUUID :one
SELECT * FROM assets
WHERE uuid = ?;

-- name: GetAssetByRootRelPath :one
SELECT * FROM assets
WHERE root_id = ? AND rel_path = ?;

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
