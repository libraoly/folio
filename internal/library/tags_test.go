package library_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"folio/internal/library"
	"folio/internal/store"
)

func TestTagsCRUDCJKSyncAndBatchUndo(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "folio-app")

	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(&fakeMediaBackend{}))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	writeDummyPhoto(t, filepath.Join(rootDir, "a.png"))
	writeDummyPhoto(t, filepath.Join(rootDir, "b.png"))
	writeDummyPhoto(t, filepath.Join(rootDir, "c.png"))

	root, err := sess.AddRoot(ctx, rootDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(&fakeMediaBackend{}), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	assets, err := sess.QueryAssets(ctx, store.AssetFilter{RootID: root.ID})
	if err != nil {
		t.Fatalf("QueryAssets: %v", err)
	}
	if len(assets) != 3 {
		t.Fatalf("expected 3 assets, got %d", len(assets))
	}
	idA, idB, idC := assets[0].ID, assets[1].ID, assets[2].ID

	// CreateTag normalizes whitespace and reuses case-insensitive duplicates.
	tagTokyo, err := sess.CreateTag(ctx, "  Tokyo   Night ")
	if err != nil {
		t.Fatalf("CreateTag Tokyo: %v", err)
	}
	if tagTokyo.Name != "Tokyo Night" {
		t.Fatalf("expected normalized 'Tokyo Night', got %q", tagTokyo.Name)
	}
	tagTokyoDup, err := sess.CreateTag(ctx, "tokyo night")
	if err != nil {
		t.Fatalf("CreateTag dup: %v", err)
	}
	if tagTokyoDup.ID != tagTokyo.ID {
		t.Fatalf("expected case-insensitive reuse ID %d, got %d", tagTokyo.ID, tagTokyoDup.ID)
	}

	if _, err := sess.CreateTag(ctx, "   "); !errors.Is(err, library.ErrInvalidTagName) {
		t.Fatalf("expected ErrInvalidTagName on empty tag, got %v", err)
	}

	// BatchUpdateAssetTags adds CJK + English tags, populates tags_text, and tracks exact deltas.
	res1, err := sess.BatchUpdateAssetTags(ctx, library.BatchTagUpdate{
		AssetIDs: []int64{idA, idB},
		AddNames: []string{"京都", "tokyo night", "胶片"},
	})
	if err != nil {
		t.Fatalf("BatchUpdateAssetTags add: %v", err)
	}
	if len(res1.Added) != 3 {
		t.Fatalf("expected 3 added tag deltas, got %+v", res1.Added)
	}

	detailA, err := sess.GetAssetDetail(ctx, idA)
	if err != nil {
		t.Fatalf("GetAssetDetail A: %v", err)
	}
	if detailA.Asset.TagsText != "Tokyo Night 京都 胶片" {
		t.Fatalf("unexpected tags_text on A: %q", detailA.Asset.TagsText)
	}
	if len(detailA.Tags) != 3 {
		t.Fatalf("expected 3 tags on A, got %+v", detailA.Tags)
	}

	// FTS5 trigram index should be synchronized inside the same transaction.
	var ftsCount int
	if err := sess.ReadStore.DB().QueryRowContext(ctx, `SELECT COUNT(*) FROM fts_assets WHERE fts_assets MATCH '"Tokyo Night"'`).Scan(&ftsCount); err != nil {
		t.Fatalf("FTS query: %v", err)
	}
	if ftsCount != 2 {
		t.Fatalf("expected 2 FTS matches for Tokyo Night, got %d", ftsCount)
	}

	// Add Kyoto only to C as well, then inspect GetSelectionTags for mixed counts.
	resC, err := sess.BatchUpdateAssetTags(ctx, library.BatchTagUpdate{
		AssetIDs: []int64{idC},
		AddNames: []string{"京都"},
	})
	if err != nil {
		t.Fatalf("BatchUpdateAssetTags C: %v", err)
	}
	var kyotoTagID int64
	for _, tg := range resC.Tags {
		if tg.Name == "京都" {
			kyotoTagID = tg.ID
			break
		}
	}
	if kyotoTagID == 0 {
		t.Fatal("expected Kyoto tag in list")
	}

	selTags, err := sess.GetSelectionTags(ctx, []int64{idA, idB, idC})
	if err != nil {
		t.Fatalf("GetSelectionTags: %v", err)
	}
	if len(selTags) != 3 || selTags[0].Name != "京都" || selTags[0].Count != 3 {
		t.Fatalf("unexpected selection tags: %+v", selTags)
	}

	// Batch add + remove with exact deltas and RestoreAssetTags undo.
	res2, err := sess.BatchUpdateAssetTags(ctx, library.BatchTagUpdate{
		AssetIDs:     []int64{idB, idC},
		AddNames:     []string{"胶片"},
		RemoveTagIDs: []int64{kyotoTagID},
	})
	if err != nil {
		t.Fatalf("BatchUpdateAssetTags mixed: %v", err)
	}
	// 胶片 was already on B, so only C should be in Added; 京都 was on B & C, so both in Removed.
	if len(res2.Added) != 1 || len(res2.Added[0].AssetIDs) != 1 || res2.Added[0].AssetIDs[0] != idC {
		t.Fatalf("expected 胶片 added only to C (%d), got %+v", idC, res2.Added)
	}
	if len(res2.Removed) != 1 || len(res2.Removed[0].AssetIDs) != 2 {
		t.Fatalf("expected 京都 removed from B & C, got %+v", res2.Removed)
	}

	// Undo via RestoreAssetTags.
	var ops []library.TagRestoreOp
	for _, d := range res2.Added {
		ops = append(ops, library.TagRestoreOp{TagID: d.TagID, Name: d.Name, RemoveAssetIDs: d.AssetIDs})
	}
	for _, d := range res2.Removed {
		ops = append(ops, library.TagRestoreOp{TagID: d.TagID, Name: d.Name, AddAssetIDs: d.AssetIDs})
	}
	if _, err := sess.RestoreAssetTags(ctx, ops); err != nil {
		t.Fatalf("RestoreAssetTags: %v", err)
	}

	listKyoto, err := sess.QueryAssets(ctx, store.AssetFilter{TagIDs: []int64{kyotoTagID}})
	if err != nil {
		t.Fatalf("QueryAssets Kyoto: %v", err)
	}
	if len(listKyoto) != 3 {
		t.Fatalf("expected 3 assets tagged 京都 after undo, got %d", len(listKyoto))
	}

	// RenameTag updates tags_text and rejects duplicate names.
	if _, err := sess.RenameTag(ctx, kyotoTagID, "tokyo night"); !errors.Is(err, library.ErrTagExists) {
		t.Fatalf("expected ErrTagExists on duplicate rename, got %v", err)
	}
	renamed, err := sess.RenameTag(ctx, kyotoTagID, "Kyoto")
	if err != nil {
		t.Fatalf("RenameTag: %v", err)
	}
	if renamed.Name != "Kyoto" {
		t.Fatalf("expected renamed 'Kyoto', got %q", renamed.Name)
	}
	detailC, err := sess.GetAssetDetail(ctx, idC)
	if err != nil {
		t.Fatalf("GetAssetDetail C: %v", err)
	}
	if detailC.Asset.TagsText != "Kyoto" {
		t.Fatalf("expected C tags_text='Kyoto', got %q", detailC.Asset.TagsText)
	}

	// DeleteTag removes tag and synchronizes tags_text.
	if err := sess.DeleteTag(ctx, kyotoTagID); err != nil {
		t.Fatalf("DeleteTag: %v", err)
	}
	detailCAfterDelete, err := sess.GetAssetDetail(ctx, idC)
	if err != nil {
		t.Fatalf("GetAssetDetail C after delete: %v", err)
	}
	if detailCAfterDelete.Asset.TagsText != "" || len(detailCAfterDelete.Tags) != 0 {
		t.Fatalf("expected cleared tags on C after delete, got %q %+v", detailCAfterDelete.Asset.TagsText, detailCAfterDelete.Tags)
	}
}
