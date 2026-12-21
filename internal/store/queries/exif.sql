-- name: UpsertAssetExif :exec
INSERT INTO asset_exif (
    asset_id,
    make,
    model,
    lens_model,
    focal_length_mm,
    focal_length_35mm,
    aperture,
    shutter_speed,
    iso,
    exposure_bias,
    captured_at,
    color_space,
    gps_lat,
    gps_lon,
    gps_alt,
    camera_serial,
    lens_serial
) VALUES (
    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
)
ON CONFLICT(asset_id) DO UPDATE SET
    make = excluded.make,
    model = excluded.model,
    lens_model = excluded.lens_model,
    focal_length_mm = excluded.focal_length_mm,
    focal_length_35mm = excluded.focal_length_35mm,
    aperture = excluded.aperture,
    shutter_speed = excluded.shutter_speed,
    iso = excluded.iso,
    exposure_bias = excluded.exposure_bias,
    captured_at = excluded.captured_at,
    color_space = excluded.color_space,
    gps_lat = excluded.gps_lat,
    gps_lon = excluded.gps_lon,
    gps_alt = excluded.gps_alt,
    camera_serial = excluded.camera_serial,
    lens_serial = excluded.lens_serial;

-- name: GetAssetExif :one
SELECT * FROM asset_exif
WHERE asset_id = ?;

-- name: GetAssetExifOverride :one
SELECT * FROM asset_exif_overrides
WHERE asset_id = ?;

-- name: UpsertAssetExifOverride :one
INSERT INTO asset_exif_overrides (
    asset_id,
    make,
    model,
    lens_model,
    focal_length_mm,
    focal_length_35mm,
    aperture,
    shutter_speed,
    iso,
    exposure_bias,
    captured_at,
    cleared_fields,
    updated_at
) VALUES (
    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
)
ON CONFLICT(asset_id) DO UPDATE SET
    make = excluded.make,
    model = excluded.model,
    lens_model = excluded.lens_model,
    focal_length_mm = excluded.focal_length_mm,
    focal_length_35mm = excluded.focal_length_35mm,
    aperture = excluded.aperture,
    shutter_speed = excluded.shutter_speed,
    iso = excluded.iso,
    exposure_bias = excluded.exposure_bias,
    captured_at = excluded.captured_at,
    cleared_fields = excluded.cleared_fields,
    updated_at = excluded.updated_at
RETURNING *;

-- name: DeleteAssetExifOverride :exec
DELETE FROM asset_exif_overrides
WHERE asset_id = ?;
