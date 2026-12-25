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

-- name: GetExportPreviewSourceByUUID :one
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
    a.title,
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
    e.color_space,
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
FROM assets a
JOIN roots r ON r.id = a.root_id
LEFT JOIN asset_exif e ON e.asset_id = a.id
LEFT JOIN asset_exif_overrides o ON o.asset_id = a.id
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
    CAST((SELECT COUNT(*) FROM assets a JOIN roots r ON r.id = a.root_id WHERE a.status = 'online' AND r.status = 'online') AS INTEGER) AS total,
    CAST((SELECT COUNT(*) FROM assets a JOIN roots r ON r.id = a.root_id WHERE a.status = 'online' AND r.status = 'online' AND a.thumbhash = '' AND a.thumbhash_failed_rev <> a.rev) AS INTEGER) AS remaining;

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
    AND (a.captured_at, a.id) < (?, ?)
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
    AND (a.captured_at, a.id) < (?, ?)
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
