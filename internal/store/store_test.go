package store_test

import (
	"context"
	"database/sql"
	"path/filepath"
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

	var userVersion int
	if err := s.DB().QueryRowContext(ctx, "PRAGMA user_version").Scan(&userVersion); err != nil {
		t.Fatalf("PRAGMA user_version: %v", err)
	}
	if userVersion != 1 {
		t.Fatalf("expected user_version=1, got %d", userVersion)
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
