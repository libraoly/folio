-- name: ListRoots :many
SELECT * FROM roots
ORDER BY id ASC;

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
