CREATE TABLE roots (
    id INTEGER PRIMARY KEY,
    abs_path TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online', 'offline')),
    last_scan_at INTEGER,
    created_at INTEGER NOT NULL
);

CREATE TABLE assets (
    id INTEGER PRIMARY KEY,
    uuid TEXT NOT NULL UNIQUE,
    rev INTEGER NOT NULL DEFAULT 1,
    root_id INTEGER NOT NULL REFERENCES roots(id) ON DELETE CASCADE,
    rel_path TEXT NOT NULL,
    filename TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online', 'missing')),
    missing_since INTEGER,
    format TEXT NOT NULL,
    mime TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    mtime_ns INTEGER NOT NULL,
    xxhash TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    orientation INTEGER NOT NULL DEFAULT 1 CHECK (orientation BETWEEN 1 AND 8),
    thumbhash TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '',
    caption TEXT NOT NULL DEFAULT '',
    alt TEXT NOT NULL DEFAULT '',
    tags_text TEXT NOT NULL DEFAULT '',
    rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
    pick_status TEXT NOT NULL DEFAULT 'none' CHECK (pick_status IN ('none', 'pick', 'reject')),
    captured_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(root_id, rel_path)
);

CREATE INDEX idx_assets_xxhash_status ON assets(xxhash, status);
CREATE INDEX idx_assets_root_status ON assets(root_id, status);
CREATE INDEX idx_assets_captured ON assets(captured_at DESC, id DESC);
CREATE INDEX idx_assets_format ON assets(format);

CREATE TABLE asset_exif (
    asset_id INTEGER PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
    make TEXT,
    model TEXT,
    lens_model TEXT,
    focal_length_mm REAL,
    focal_length_35mm INTEGER,
    aperture REAL,
    shutter_speed TEXT,
    iso INTEGER,
    exposure_bias REAL,
    captured_at INTEGER,
    color_space TEXT,
    gps_lat REAL,
    gps_lon REAL,
    gps_alt REAL,
    camera_serial TEXT,
    lens_serial TEXT
);

CREATE TABLE asset_exif_overrides (
    asset_id INTEGER PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
    make TEXT,
    model TEXT,
    lens_model TEXT,
    focal_length_mm REAL,
    focal_length_35mm INTEGER,
    aperture REAL,
    shutter_speed TEXT,
    iso INTEGER,
    exposure_bias REAL,
    captured_at INTEGER,
    cleared_fields TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL
);

CREATE TABLE tags (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
);

CREATE TABLE asset_tags (
    asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (asset_id, tag_id)
);

CREATE INDEX idx_asset_tags_tag ON asset_tags(tag_id, asset_id);

CREATE TABLE collections (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    cover_asset_id INTEGER REFERENCES assets(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE collection_items (
    collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
    asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (collection_id, asset_id)
);

CREATE INDEX idx_collection_items_order ON collection_items(collection_id, position);
CREATE INDEX idx_collection_items_asset ON collection_items(asset_id);

CREATE VIRTUAL TABLE fts_assets USING fts5(
    filename,
    title,
    caption,
    alt,
    tags_text,
    content='assets',
    content_rowid='id',
    tokenize='trigram'
);

CREATE TRIGGER assets_fts_ai AFTER INSERT ON assets BEGIN
    INSERT INTO fts_assets(rowid, filename, title, caption, alt, tags_text)
    VALUES (new.id, new.filename, new.title, new.caption, new.alt, new.tags_text);
END;

CREATE TRIGGER assets_fts_ad AFTER DELETE ON assets BEGIN
    INSERT INTO fts_assets(fts_assets, rowid, filename, title, caption, alt, tags_text)
    VALUES ('delete', old.id, old.filename, old.title, old.caption, old.alt, old.tags_text);
END;

CREATE TRIGGER assets_fts_au AFTER UPDATE OF filename, title, caption, alt, tags_text ON assets BEGIN
    INSERT INTO fts_assets(fts_assets, rowid, filename, title, caption, alt, tags_text)
    VALUES ('delete', old.id, old.filename, old.title, old.caption, old.alt, old.tags_text);
    INSERT INTO fts_assets(rowid, filename, title, caption, alt, tags_text)
    VALUES (new.id, new.filename, new.title, new.caption, new.alt, new.tags_text);
END;
