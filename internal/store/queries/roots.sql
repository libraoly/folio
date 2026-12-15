-- name: ListRoots :many
SELECT * FROM roots
ORDER BY id ASC;

-- name: ListRootsWithCounts :many
SELECT
    r.id,
    r.abs_path,
    r.label,
    r.status,
    r.last_scan_at,
    r.created_at,
    COUNT(CASE WHEN a.status = 'online' THEN 1 END) AS online_count,
    COUNT(CASE WHEN a.status = 'missing' THEN 1 END) AS missing_count
FROM roots r
LEFT JOIN assets a ON a.root_id = r.id
GROUP BY r.id
ORDER BY r.id ASC;

-- name: GetRoot :one
SELECT * FROM roots
WHERE id = ?;

-- name: GetRootByPath :one
SELECT * FROM roots
WHERE abs_path = ?;

-- name: CreateRoot :one
INSERT INTO roots (abs_path, label, status, created_at)
VALUES (?, ?, 'online', ?)
RETURNING *;

-- name: UpdateRootStatus :exec
UPDATE roots
SET status = ?
WHERE id = ?;

-- name: UpdateRootScanTime :exec
UPDATE roots
SET last_scan_at = ?
WHERE id = ?;

-- name: UpdateRootPath :one
UPDATE roots
SET abs_path = ?, status = 'online'
WHERE id = ?
RETURNING *;

-- name: DeleteRoot :exec
DELETE FROM roots
WHERE id = ?;

-- name: ListRootsWithScanWatermark :many
SELECT
    r.id,
    r.status,
    r.last_scan_at,
    CAST(COALESCE(MAX(a.created_at), 0) AS INTEGER) AS max_created_at,
    CAST(COALESCE(MAX(a.missing_since), 0) AS INTEGER) AS max_missing_since
FROM roots r
LEFT JOIN assets a ON a.root_id = r.id
GROUP BY r.id
ORDER BY r.id ASC;
