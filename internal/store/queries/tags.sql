-- name: ListTagsWithCounts :many
SELECT
    t.id,
    t.name,
    COUNT(at.asset_id) AS asset_count
FROM tags t
LEFT JOIN asset_tags at ON at.tag_id = t.id
GROUP BY t.id
ORDER BY asset_count DESC, LOWER(t.name) ASC, t.name ASC;

-- name: ListAllTags :many
SELECT id, name FROM tags
ORDER BY LOWER(name) ASC, name ASC;

-- name: GetTagByID :one
SELECT id, name FROM tags
WHERE id = ?;

-- name: CreateTag :one
INSERT INTO tags (name)
VALUES (?)
RETURNING id, name;

-- name: UpdateTagName :one
UPDATE tags
SET name = ?
WHERE id = ?
RETURNING id, name;

-- name: DeleteTag :exec
DELETE FROM tags
WHERE id = ?;

-- name: ListTagsByAssetID :many
SELECT t.id, t.name
FROM tags t
JOIN asset_tags at ON at.tag_id = t.id
WHERE at.asset_id = ?
ORDER BY LOWER(t.name) ASC, t.name ASC;

-- name: ListAssetIDsByTagID :many
SELECT asset_id FROM asset_tags
WHERE tag_id = ?
ORDER BY asset_id ASC;
