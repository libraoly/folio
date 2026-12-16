CREATE INDEX idx_assets_root_captured
    ON assets(root_id, captured_at DESC, id DESC);

CREATE INDEX idx_assets_root_status_captured
    ON assets(root_id, status, captured_at DESC, id DESC);

DROP INDEX idx_assets_root_status;

CREATE INDEX idx_assets_missing_thumbhash
    ON assets(root_id, status, thumbhash, captured_at DESC, id DESC)
    WHERE status = 'online' AND thumbhash = '';
