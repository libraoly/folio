-- name: ListCollectionsWithMeta :many
WITH base AS (
    SELECT
        c.id,
        c.title,
        c.description,
        c.cover_asset_id,
        c.created_at,
        c.updated_at,
        CAST((SELECT COUNT(*) FROM collection_items ci WHERE ci.collection_id = c.id) AS INTEGER) AS item_count,
        COALESCE(
            c.cover_asset_id,
            (
                SELECT ci.asset_id
                FROM collection_items ci
                WHERE ci.collection_id = c.id
                ORDER BY ci.position ASC, ci.added_at ASC, ci.asset_id ASC
                LIMIT 1
            )
        ) AS target_cover_id
    FROM collections c
)
SELECT
    b.id,
    b.title,
    b.description,
    b.cover_asset_id,
    b.created_at,
    b.updated_at,
    b.item_count,
    ca.id AS effective_cover_asset_id,
    COALESCE(ca.uuid, '') AS cover_uuid,
    CAST(COALESCE(ca.rev, 0) AS INTEGER) AS cover_rev,
    COALESCE(ca.thumbhash, '') AS cover_thumbhash
FROM base b
LEFT JOIN assets ca ON ca.id = b.target_cover_id
ORDER BY b.created_at ASC, b.id ASC;

-- name: GetCollectionByID :one
SELECT * FROM collections
WHERE id = ?;

-- name: CreateCollection :one
INSERT INTO collections (title, description, cover_asset_id, created_at, updated_at)
VALUES (?, ?, ?, ?, ?)
RETURNING *;

-- name: UpdateCollectionMeta :one
UPDATE collections
SET title = ?,
    description = ?,
    updated_at = ?
WHERE id = ?
RETURNING *;

-- name: UpdateCollectionCover :one
UPDATE collections
SET cover_asset_id = ?,
    updated_at = ?
WHERE id = ?
RETURNING *;

-- name: TouchCollectionUpdatedAt :exec
UPDATE collections
SET updated_at = ?
WHERE id = ?;

-- name: DeleteCollection :exec
DELETE FROM collections
WHERE id = ?;

-- name: ListCollectionItemIDs :many
SELECT asset_id FROM collection_items
WHERE collection_id = ?
ORDER BY position ASC, added_at ASC, asset_id ASC;

-- name: GetCollectionMaxPosition :one
SELECT CAST(COALESCE(MAX(position), -1) AS INTEGER) FROM collection_items
WHERE collection_id = ?;

-- name: HasCollectionItem :one
SELECT COUNT(*) FROM collection_items
WHERE collection_id = ? AND asset_id = ?;

-- name: ListCollectionsForAsset :many
SELECT c.id, c.title
FROM collections c
JOIN collection_items ci ON ci.collection_id = c.id
WHERE ci.asset_id = ?
ORDER BY c.created_at ASC, c.id ASC;

-- name: ListCollectionExportAssets :many
SELECT
    a.id,
    a.uuid,
    a.root_id,
    a.rel_path,
    a.filename,
    a.status,
    a.title,
    a.width,
    a.height,
    a.captured_at,
    r.abs_path AS root_abs_path,
    r.status AS root_status,
    e.make AS exif_make,
    e.model AS exif_model,
    e.lens_model AS exif_lens_model,
    e.focal_length_mm AS exif_focal_length_mm,
    e.focal_length_35mm AS exif_focal_length_35mm,
    e.aperture AS exif_aperture,
    e.shutter_speed AS exif_shutter_speed,
    e.iso AS exif_iso,
    e.exposure_bias AS exif_exposure_bias,
    e.captured_at AS exif_captured_at,
    o.make AS ov_make,
    o.model AS ov_model,
    o.lens_model AS ov_lens_model,
    o.focal_length_mm AS ov_focal_length_mm,
    o.focal_length_35mm AS ov_focal_length_35mm,
    o.aperture AS ov_aperture,
    o.shutter_speed AS ov_shutter_speed,
    o.iso AS ov_iso,
    o.exposure_bias AS ov_exposure_bias,
    o.captured_at AS ov_captured_at,
    o.cleared_fields AS ov_cleared_fields
FROM collection_items ci
JOIN assets a ON a.id = ci.asset_id
JOIN roots r ON r.id = a.root_id
LEFT JOIN asset_exif e ON e.asset_id = a.id
LEFT JOIN asset_exif_overrides o ON o.asset_id = a.id
WHERE ci.collection_id = ?
ORDER BY ci.position ASC, ci.added_at ASC, a.id ASC;

-- name: ListOnlineCollectionAssets :many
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
FROM collection_items ci
JOIN assets a ON a.id = ci.asset_id
JOIN roots r ON r.id = a.root_id
WHERE ci.collection_id = ? AND a.status = 'online' AND r.status = 'online'
ORDER BY ci.position ASC, ci.added_at ASC, a.id ASC
LIMIT 1;
