package library_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"folio/internal/library"
	"folio/internal/store"
)

func openTestCollectionSession(t *testing.T, files ...string) (*library.Session, map[string]int64) {
	t.Helper()
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "folio-app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(&fakeMediaBackend{}))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	t.Cleanup(func() {
		_ = mgr.Close(ctx)
	})

	rootDir := filepath.Join(t.TempDir(), "photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	for _, name := range files {
		writeDummyPhoto(t, filepath.Join(rootDir, name))
	}

	sess := mgr.ActiveSession()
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

	rows, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil {
		t.Fatalf("QueryAssets: %v", err)
	}
	idsByName := make(map[string]int64, len(rows))
	for _, row := range rows {
		idsByName[row.Filename] = row.ID
	}
	return sess, idsByName
}

func TestCollectionsCRUDCoverReorderAndUndo(t *testing.T) {
	ctx := context.Background()
	sess, ids := openTestCollectionSession(t, "a.png", "b.png", "c.png", "d.png")
	aID, bID, cID, dID := ids["a.png"], ids["b.png"], ids["c.png"], ids["d.png"]

	// Validation errors.
	if _, err := sess.CreateCollection(ctx, "   ", "", nil); !errors.Is(err, library.ErrInvalidCollectionTitle) {
		t.Fatalf("expected ErrInvalidCollectionTitle for blank title, got %v", err)
	}
	longTitle := strings.Repeat("京", 121)
	if _, err := sess.CreateCollection(ctx, longTitle, "", nil); !errors.Is(err, library.ErrInvalidCollectionTitle) {
		t.Fatalf("expected ErrInvalidCollectionTitle for 121-rune title, got %v", err)
	}
	longDesc := strings.Repeat("a", 1001)
	if _, err := sess.CreateCollection(ctx, "Valid", longDesc, nil); !errors.Is(err, library.ErrInvalidCollectionDescription) {
		t.Fatalf("expected ErrInvalidCollectionDescription, got %v", err)
	}

	// Create with initial items [c, a] and verify auto-cover resolves to first item (c).
	col, err := sess.CreateCollection(ctx, "  Kyoto   Trip  ", "  Day 1\nDay 2  ", []int64{cID, aID, cID, 999999})
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}
	if col.Title != "Kyoto Trip" || col.Description != "Day 1\nDay 2" || col.ItemCount != 2 {
		t.Fatalf("unexpected created collection: %+v", col)
	}
	if col.CoverAssetID != nil || col.EffectiveCoverAssetID == nil || *col.EffectiveCoverAssetID != cID {
		t.Fatalf("expected auto cover %d, got explicit=%v effective=%v", cID, col.CoverAssetID, col.EffectiveCoverAssetID)
	}

	// Add [a, b, d] -> a already present, b and d appended in order.
	addRes, err := sess.AddAssetsToCollection(ctx, col.ID, []int64{aID, bID, dID})
	if err != nil {
		t.Fatalf("AddAssetsToCollection: %v", err)
	}
	if !slices.Equal(addRes.AddedIDs, []int64{bID, dID}) || addRes.AlreadyCount != 1 || addRes.Collection.ItemCount != 4 {
		t.Fatalf("unexpected AddAssetsToCollection result: %+v", addRes)
	}

	// Query collection verifies manual insertion order [c, a, b, d].
	qRows, err := sess.QueryAssets(ctx, store.AssetFilter{CollectionID: col.ID})
	if err != nil {
		t.Fatalf("QueryAssets collection: %v", err)
	}
	gotOrder := []int64{qRows[0].ID, qRows[1].ID, qRows[2].ID, qRows[3].ID}
	if !slices.Equal(gotOrder, []int64{cID, aID, bID, dID}) {
		t.Fatalf("got order %v, want [%d %d %d %d]", gotOrder, cID, aID, bID, dID)
	}

	// Reorder to [b, d, c] (intentionally omitting a -> appended at tail -> [b, d, c, a]); auto-cover switches to b.
	reordered, err := sess.ReorderCollectionItems(ctx, col.ID, []int64{bID, dID, 99999, cID, bID})
	if err != nil {
		t.Fatalf("ReorderCollectionItems: %v", err)
	}
	if reordered.EffectiveCoverAssetID == nil || *reordered.EffectiveCoverAssetID != bID {
		t.Fatalf("expected auto cover to update to %d, got %v", bID, reordered.EffectiveCoverAssetID)
	}
	qRows, err = sess.QueryAssets(ctx, store.AssetFilter{CollectionID: col.ID})
	if err != nil {
		t.Fatalf("QueryAssets after reorder: %v", err)
	}
	gotOrder = []int64{qRows[0].ID, qRows[1].ID, qRows[2].ID, qRows[3].ID}
	if !slices.Equal(gotOrder, []int64{bID, dID, cID, aID}) {
		t.Fatalf("got order %v, want [%d %d %d %d]", gotOrder, bID, dID, cID, aID)
	}

	// Explicit cover requires membership.
	col2, err := sess.CreateCollection(ctx, "Empty", "", nil)
	if err != nil {
		t.Fatalf("CreateCollection col2: %v", err)
	}
	if _, err := sess.SetCollectionCover(ctx, col2.ID, &aID); !errors.Is(err, library.ErrCoverAssetNotInCollection) {
		t.Fatalf("expected ErrCoverAssetNotInCollection, got %v", err)
	}

	// Set explicit cover to dID on col1.
	withCover, err := sess.SetCollectionCover(ctx, col.ID, &dID)
	if err != nil {
		t.Fatalf("SetCollectionCover: %v", err)
	}
	if withCover.CoverAssetID == nil || *withCover.CoverAssetID != dID || withCover.EffectiveCoverAssetID == nil || *withCover.EffectiveCoverAssetID != dID {
		t.Fatalf("unexpected cover state: %+v", withCover)
	}

	// Remove [dID, aID] -> explicit cover clears and falls back to bID; remaining order is [bID, cID].
	remRes, err := sess.RemoveAssetsFromCollection(ctx, col.ID, []int64{dID, aID})
	if err != nil {
		t.Fatalf("RemoveAssetsFromCollection: %v", err)
	}
	if remRes.PreviousCoverID == nil || *remRes.PreviousCoverID != dID {
		t.Fatalf("expected previousCoverID %d, got %v", dID, remRes.PreviousCoverID)
	}
	if remRes.Collection.CoverAssetID != nil || remRes.Collection.EffectiveCoverAssetID == nil || *remRes.Collection.EffectiveCoverAssetID != bID {
		t.Fatalf("expected auto cover fallback to %d, got %+v", bID, remRes.Collection)
	}
	if remRes.Collection.ItemCount != 2 || len(remRes.Removed) != 2 {
		t.Fatalf("unexpected remove result: %+v", remRes)
	}

	// Restore removed items -> exact order [b, d, c, a] and explicit cover dID restored!
	restored, err := sess.RestoreCollectionItems(ctx, col.ID, remRes.Removed, remRes.PreviousCoverID)
	if err != nil {
		t.Fatalf("RestoreCollectionItems: %v", err)
	}
	if restored.CoverAssetID == nil || *restored.CoverAssetID != dID || restored.ItemCount != 4 {
		t.Fatalf("unexpected restored collection: %+v", restored)
	}
	qRows, err = sess.QueryAssets(ctx, store.AssetFilter{CollectionID: col.ID})
	if err != nil {
		t.Fatalf("QueryAssets after restore: %v", err)
	}
	gotOrder = []int64{qRows[0].ID, qRows[1].ID, qRows[2].ID, qRows[3].ID}
	if !slices.Equal(gotOrder, []int64{bID, dID, cID, aID}) {
		t.Fatalf("after restore got order %v, want [%d %d %d %d]", gotOrder, bID, dID, cID, aID)
	}

	// Update metadata.
	updated, err := sess.UpdateCollection(ctx, col.ID, "Kyoto Final", "Updated desc")
	if err != nil {
		t.Fatalf("UpdateCollection: %v", err)
	}
	if updated.Title != "Kyoto Final" || updated.Description != "Updated desc" {
		t.Fatalf("unexpected updated collection: %+v", updated)
	}

	// Check AssetDetail.Collections and GetSelectionCollections.
	if _, err := sess.AddAssetsToCollection(ctx, col2.ID, []int64{bID}); err != nil {
		t.Fatalf("AddAssetsToCollection col2: %v", err)
	}
	detail, err := sess.GetAssetDetail(ctx, bID)
	if err != nil {
		t.Fatalf("GetAssetDetail: %v", err)
	}
	if len(detail.Collections) != 2 || detail.Collections[0].ID != col.ID || detail.Collections[1].ID != col2.ID {
		t.Fatalf("unexpected detail.Collections: %+v", detail.Collections)
	}

	selCols, err := sess.GetSelectionCollections(ctx, []int64{bID, dID})
	if err != nil {
		t.Fatalf("GetSelectionCollections: %v", err)
	}
	if len(selCols) != 2 || selCols[0].CollectionID != col.ID || selCols[0].Count != 2 || selCols[1].CollectionID != col2.ID || selCols[1].Count != 1 {
		t.Fatalf("unexpected selCols: %+v", selCols)
	}

	// CatalogSnapshot includes Collections.
	snap, err := sess.CatalogSnapshot(ctx)
	if err != nil {
		t.Fatalf("CatalogSnapshot: %v", err)
	}
	if len(snap.Collections) != 2 {
		t.Fatalf("expected 2 collections in snapshot, got %d", len(snap.Collections))
	}

	// DeleteCollection removes collection without deleting assets.
	if err := sess.DeleteCollection(ctx, col2.ID); err != nil {
		t.Fatalf("DeleteCollection: %v", err)
	}
	if err := sess.DeleteCollection(ctx, col2.ID); !errors.Is(err, library.ErrCollectionNotFound) {
		t.Fatalf("expected ErrCollectionNotFound on second delete, got %v", err)
	}
	allAssets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(allAssets) != 4 {
		t.Fatalf("expected all 4 assets intact after DeleteCollection, got len=%d err=%v", len(allAssets), err)
	}
}
