package store_test

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

func TestOpenWriterMigrateUnicodePathAndPragmas(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "我的 摄影库 #1", "library.db")

	s, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenWriter: %v", err)
	}
	defer func() {
		if err := s.Close(); err != nil {
			t.Errorf("Close: %v", err)
		}
	}()

	var journalMode string
	if err := s.DB().QueryRowContext(ctx, "PRAGMA journal_mode").Scan(&journalMode); err != nil {
		t.Fatalf("PRAGMA journal_mode: %v", err)
	}
	if journalMode != "wal" {
		t.Fatalf("expected journal_mode=wal, got %q", journalMode)
	}

	var foreignKeys int
	if err := s.DB().QueryRowContext(ctx, "PRAGMA foreign_keys").Scan(&foreignKeys); err != nil {
		t.Fatalf("PRAGMA foreign_keys: %v", err)
	}
	if foreignKeys != 1 {
		t.Fatalf("expected foreign_keys=1, got %d", foreignKeys)
	}

	var cacheSize int
	if err := s.DB().QueryRowContext(ctx, "PRAGMA cache_size").Scan(&cacheSize); err != nil {
		t.Fatalf("PRAGMA cache_size: %v", err)
	}
	if cacheSize != -32000 {
		t.Fatalf("expected writer cache_size=-32000, got %d", cacheSize)
	}

	var tempStore int
	if err := s.DB().QueryRowContext(ctx, "PRAGMA temp_store").Scan(&tempStore); err != nil {
		t.Fatalf("PRAGMA temp_store: %v", err)
	}
	if tempStore != 2 {
		t.Fatalf("expected temp_store=2 (MEMORY), got %d", tempStore)
	}

	var userVersion int
	if err := s.DB().QueryRowContext(ctx, "PRAGMA user_version").Scan(&userVersion); err != nil {
		t.Fatalf("PRAGMA user_version: %v", err)
	}
	if userVersion != 3 {
		t.Fatalf("expected user_version=3, got %d", userVersion)
	}

	if err := s.Close(); err != nil {
		t.Fatalf("Close before reopen: %v", err)
	}

	reopened, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		t.Fatalf("reopen OpenWriter: %v", err)
	}
	defer func() {
		if err := reopened.Close(); err != nil {
			t.Errorf("reopened Close: %v", err)
		}
	}()
	s = nil
}

func TestFTS5TrigramTriggersCascadeAndReader(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "library.db")

	w, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenWriter: %v", err)
	}
	defer func() {
		if err := w.Close(); err != nil {
			t.Errorf("writer Close: %v", err)
		}
	}()

	var assetID int64
	err = w.WithWriteTx(ctx, func(ctx context.Context, q *sqlcgen.Queries) error {
		root, err := q.CreateRoot(ctx, sqlcgen.CreateRootParams{
			AbsPath:   "/tmp/photos",
			Label:     "photos",
			CreatedAt: 100,
		})
		if err != nil {
			return err
		}

		asset, err := q.InsertAsset(ctx, sqlcgen.InsertAssetParams{
			Uuid:        "01950000-0000-7000-8000-000000000001",
			RootID:      root.ID,
			RelPath:     "kyoto/DSC0001.PNG",
			Filename:    "DSC0001.PNG",
			Format:      "png",
			Mime:        "image/png",
			SizeBytes:   2048,
			MtimeNs:     1000,
			Xxhash:      "0123456789abcdef",
			Width:       4000,
			Height:      3000,
			Orientation: 1,
			Thumbhash:   "thumb",
			CapturedAt:  sql.NullInt64{Int64: 1000, Valid: true},
			CreatedAt:   100,
			UpdatedAt:   100,
		})
		if err != nil {
			return err
		}
		assetID = asset.ID

		return q.UpsertAssetExif(ctx, sqlcgen.UpsertAssetExifParams{
			AssetID: asset.ID,
			Make:    sql.NullString{String: "Leica", Valid: true},
			Model:   sql.NullString{String: "M11", Valid: true},
		})
	})
	if err != nil {
		t.Fatalf("WithWriteTx insert: %v", err)
	}

	if _, err := w.DB().ExecContext(ctx,
		`UPDATE assets SET title = ?, tags_text = ? WHERE id = ?`,
		"京都冬日街拍", "leica monochrome", assetID,
	); err != nil {
		t.Fatalf("update title/tags: %v", err)
	}

	r, err := store.OpenReader(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenReader: %v", err)
	}
	defer func() {
		if err := r.Close(); err != nil {
			t.Errorf("reader Close: %v", err)
		}
	}()

	var matchedID int64
	if err := r.DB().QueryRowContext(ctx,
		`SELECT rowid FROM fts_assets WHERE fts_assets MATCH '"冬日街"'`,
	).Scan(&matchedID); err != nil {
		t.Fatalf("fts trigram CJK query: %v", err)
	}
	if matchedID != assetID {
		t.Fatalf("expected rowid %d, got %d", assetID, matchedID)
	}

	if _, err := r.DB().ExecContext(ctx, `DELETE FROM assets WHERE id = ?`, assetID); err == nil {
		t.Fatal("expected read-only connection to reject DELETE")
	}

	if _, err := w.DB().ExecContext(ctx, `DELETE FROM roots`); err != nil {
		t.Fatalf("delete root cascade: %v", err)
	}

	var count int
	if err := w.DB().QueryRowContext(ctx, `SELECT COUNT(*) FROM asset_exif`).Scan(&count); err != nil {
		t.Fatalf("count asset_exif: %v", err)
	}
	if count != 0 {
		t.Fatalf("expected cascade delete on asset_exif, got %d rows", count)
	}

	var ftsCount int
	if err := w.DB().QueryRowContext(ctx,
		`SELECT COUNT(*) FROM fts_assets WHERE fts_assets MATCH '"冬日街"'`,
	).Scan(&ftsCount); err != nil {
		t.Fatalf("count fts after cascade: %v", err)
	}
	if ftsCount != 0 {
		t.Fatalf("expected fts entry removed on delete, got %d", ftsCount)
	}
}

func TestMigration002IndexPlansAndReaderPragmas(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "plans.db")

	w, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenWriter: %v", err)
	}
	defer func() { _ = w.Close() }()

	r, err := store.OpenReader(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenReader: %v", err)
	}
	defer func() { _ = r.Close() }()

	var readerCache, readerTemp int
	if err := r.DB().QueryRowContext(ctx, "PRAGMA cache_size").Scan(&readerCache); err != nil {
		t.Fatalf("reader PRAGMA cache_size: %v", err)
	}
	if readerCache != -16000 {
		t.Fatalf("expected reader cache_size=-16000, got %d", readerCache)
	}
	if err := r.DB().QueryRowContext(ctx, "PRAGMA temp_store").Scan(&readerTemp); err != nil {
		t.Fatalf("reader PRAGMA temp_store: %v", err)
	}
	if readerTemp != 2 {
		t.Fatalf("expected reader temp_store=2 (MEMORY), got %d", readerTemp)
	}

	assertPlan := func(name, query string, requireSubstr string) {
		t.Helper()
		rows, err := r.DB().QueryContext(ctx, "EXPLAIN QUERY PLAN "+query)
		if err != nil {
			t.Fatalf("%s explain: %v", name, err)
		}
		defer func() { _ = rows.Close() }()
		var details []string
		for rows.Next() {
			var id, parent, notused int
			var detail string
			if err := rows.Scan(&id, &parent, &notused, &detail); err != nil {
				t.Fatalf("%s scan: %v", name, err)
			}
			details = append(details, detail)
		}
		joined := strings.Join(details, " | ")
		if strings.Contains(joined, "TEMP B-TREE") {
			t.Fatalf("%s triggered temp B-tree: %s", name, joined)
		}
		if requireSubstr != "" && !strings.Contains(joined, requireSubstr) {
			t.Fatalf("%s expected plan containing %q, got %s", name, requireSubstr, joined)
		}
	}

	assertPlan("ListGridAssetsByRoot",
		`SELECT id, uuid, rev, root_id, rel_path, filename, status, format, width, height, thumbhash, rating, pick_status, captured_at FROM assets WHERE root_id = 1 ORDER BY captured_at DESC, id DESC`,
		"idx_assets_root_captured")
	assertPlan("ListRecentOnlineAssets",
		`SELECT a.id, a.uuid, a.rev, a.root_id, a.rel_path, a.thumbhash, r.abs_path FROM assets a JOIN roots r ON r.id = a.root_id WHERE a.root_id = 1 AND a.status = 'online' AND r.status = 'online' ORDER BY a.captured_at DESC, a.id DESC LIMIT 200`,
		"idx_assets_root_status_captured")
	assertPlan("ListMissingThumbhashFirst",
		`SELECT a.id, a.uuid, a.rev, a.root_id, a.rel_path, a.captured_at, r.abs_path FROM assets a JOIN roots r ON r.id = a.root_id WHERE a.root_id = 1 AND a.status = 'online' AND r.status = 'online' AND a.thumbhash = '' AND a.thumbhash_failed_rev <> a.rev AND a.captured_at IS NOT NULL ORDER BY a.captured_at DESC, a.id DESC LIMIT 256`,
		"idx_assets_missing_thumbhash")
	assertPlan("ListMissingThumbhashNull",
		`SELECT a.id, a.uuid, a.rev, a.root_id, a.rel_path, a.captured_at, r.abs_path FROM assets a JOIN roots r ON r.id = a.root_id WHERE a.root_id = 1 AND a.status = 'online' AND r.status = 'online' AND a.thumbhash = '' AND a.thumbhash_failed_rev <> a.rev AND a.captured_at IS NULL AND a.id < 50 ORDER BY a.captured_at DESC, a.id DESC LIMIT 256`,
		"idx_assets_missing_thumbhash")
	assertPlan("GetThumbSourceByUUID",
		`SELECT a.id, a.uuid, a.rev, a.root_id, a.rel_path, a.status, a.thumbhash, r.abs_path, r.status FROM assets a JOIN roots r ON r.id = a.root_id WHERE a.uuid = 'x'`,
		"sqlite_autoindex_assets_1")
}

func TestMigration001To002PreservesData(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "upgrade_v1.db")

	initSQL, err := os.ReadFile(filepath.Join("..", "..", "..", "internal", "store", "migrations", "001_init.sql"))
	if err != nil {
		t.Fatalf("read 001_init.sql: %v", err)
	}

	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("open raw sqlite: %v", err)
	}
	if _, err := rawDB.ExecContext(ctx, string(initSQL)); err != nil {
		_ = rawDB.Close()
		t.Fatalf("exec 001_init.sql: %v", err)
	}
	if _, err := rawDB.ExecContext(ctx, `
		INSERT INTO roots (id, abs_path, label, status, created_at) VALUES (1, '/tmp/v1', 'v1', 'online', 100);
		INSERT INTO assets (uuid, rev, root_id, rel_path, filename, status, format, mime, size_bytes, mtime_ns, xxhash, width, height, orientation, thumbhash, captured_at, created_at, updated_at)
		VALUES ('01950000-0000-7000-8000-000000000099', 1, 1, 'a.jpg', 'a.jpg', 'online', 'jpeg', 'image/jpeg', 123, 100, 'abcd', 100, 100, 1, '', 100, 100, 100);
		PRAGMA user_version = 1;
	`); err != nil {
		_ = rawDB.Close()
		t.Fatalf("seed v1 data: %v", err)
	}
	if err := rawDB.Close(); err != nil {
		t.Fatalf("close raw sqlite: %v", err)
	}

	w, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenWriter upgrade: %v", err)
	}
	defer func() { _ = w.Close() }()

	var userVersion int
	if err := w.DB().QueryRowContext(ctx, "PRAGMA user_version").Scan(&userVersion); err != nil {
		t.Fatalf("read user_version: %v", err)
	}
	if userVersion != 3 {
		t.Fatalf("expected user_version=3, got %d", userVersion)
	}

	asset, err := w.Queries().GetAssetByUUID(ctx, "01950000-0000-7000-8000-000000000099")
	if err != nil || asset.Filename != "a.jpg" {
		t.Fatalf("expected preserved v1 asset row, got %+v err=%v", asset, err)
	}
	if asset.ThumbhashFailedRev != 0 {
		t.Fatalf("expected thumbhash_failed_rev=0 after migration 003, got %d", asset.ThumbhashFailedRev)
	}

	rows, err := w.DB().QueryContext(ctx, `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'assets'`)
	if err != nil {
		t.Fatalf("list asset indexes: %v", err)
	}
	defer func() { _ = rows.Close() }()
	indexes := make(map[string]bool)
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatalf("scan index name: %v", err)
		}
		indexes[name] = true
	}
	if indexes["idx_assets_root_status"] {
		t.Fatal("expected redundant idx_assets_root_status to be dropped in 002")
	}
	for _, wantIdx := range []string{"idx_assets_root_captured", "idx_assets_root_status_captured", "idx_assets_missing_thumbhash"} {
		if !indexes[wantIdx] {
			t.Fatalf("expected index %s to exist after migration 002", wantIdx)
		}
	}
}

func TestMigration002To003PreservesData(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "upgrade_v2.db")

	initSQL, err := os.ReadFile(filepath.Join("..", "..", "..", "internal", "store", "migrations", "001_init.sql"))
	if err != nil {
		t.Fatalf("read 001_init.sql: %v", err)
	}
	m2SQL, err := os.ReadFile(filepath.Join("..", "..", "..", "internal", "store", "migrations", "002_assets_query_indexes.sql"))
	if err != nil {
		t.Fatalf("read 002_assets_query_indexes.sql: %v", err)
	}

	rawDB, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("open raw sqlite: %v", err)
	}
	if _, err := rawDB.ExecContext(ctx, string(initSQL)+"\n"+string(m2SQL)); err != nil {
		_ = rawDB.Close()
		t.Fatalf("exec 001+002: %v", err)
	}
	if _, err := rawDB.ExecContext(ctx, `
		INSERT INTO roots (id, abs_path, label, status, created_at) VALUES (1, '/tmp/v2', 'v2', 'online', 100);
		INSERT INTO assets (uuid, rev, root_id, rel_path, filename, status, format, mime, size_bytes, mtime_ns, xxhash, width, height, orientation, thumbhash, captured_at, created_at, updated_at)
		VALUES ('01950000-0000-7000-8000-000000000088', 2, 1, 'b.jpg', 'b.jpg', 'online', 'jpeg', 'image/jpeg', 123, 100, 'efgh', 100, 100, 1, '', 100, 100, 100);
		PRAGMA user_version = 2;
	`); err != nil {
		_ = rawDB.Close()
		t.Fatalf("seed v2 data: %v", err)
	}
	if err := rawDB.Close(); err != nil {
		t.Fatalf("close raw sqlite: %v", err)
	}

	w, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenWriter upgrade 002->003: %v", err)
	}
	defer func() { _ = w.Close() }()

	var userVersion int
	if err := w.DB().QueryRowContext(ctx, "PRAGMA user_version").Scan(&userVersion); err != nil {
		t.Fatalf("read user_version: %v", err)
	}
	if userVersion != 3 {
		t.Fatalf("expected user_version=3, got %d", userVersion)
	}

	asset, err := w.Queries().GetAssetByUUID(ctx, "01950000-0000-7000-8000-000000000088")
	if err != nil || asset.Filename != "b.jpg" {
		t.Fatalf("expected preserved v2 asset row, got %+v err=%v", asset, err)
	}
	if asset.ThumbhashFailedRev != 0 {
		t.Fatalf("expected thumbhash_failed_rev=0, got %d", asset.ThumbhashFailedRev)
	}

	prog, err := w.Queries().CountThumbhashProgress(ctx)
	if err != nil {
		t.Fatalf("CountThumbhashProgress: %v", err)
	}
	if prog.Total != 1 || prog.Remaining != 1 {
		t.Fatalf("expected total=1 remaining=1, got %+v", prog)
	}
}
