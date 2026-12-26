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

func TestBatchTriageUndoPurgeAndRelocateMissing(t *testing.T) {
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
	rootDir := filepath.Join(t.TempDir(), "Shoot")
	recoveredDir := filepath.Join(rootDir, "recovered")
	if err := os.MkdirAll(recoveredDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	outsideDir := filepath.Join(t.TempDir(), "Outside")
	if err := os.MkdirAll(outsideDir, 0o750); err != nil {
		t.Fatalf("MkdirAll outside: %v", err)
	}

	writeDummyPhoto(t, filepath.Join(rootDir, "keep.png"))
	writeDummyPhoto(t, filepath.Join(rootDir, "lost1.png"))
	writeDummyPhoto(t, filepath.Join(rootDir, "lost2.png"))
	writeDummyPhoto(t, filepath.Join(rootDir, "gone.png"))
	writeDummyPhoto(t, filepath.Join(outsideDir, "stray.png"))

	root, err := sess.AddRoot(ctx, rootDir, "Shoot")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(&fakeMediaBackend{}), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan initial: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	assets, err := sess.QueryAssets(ctx, store.AssetFilter{RootID: root.ID})
	if err != nil {
		t.Fatalf("QueryAssets: %v", err)
	}
	byName := make(map[string]int64, len(assets))
	for _, a := range assets {
		byName[a.Filename] = a.ID
	}

	// Batch triage + heterogeneous Undo.
	rating4 := int64(4)
	pick := "pick"
	updated, err := sess.BatchUpdateTriage(ctx, []int64{byName["keep.png"], byName["lost1.png"]}, library.BatchTriagePatch{
		Rating:     &rating4,
		PickStatus: &pick,
	})
	if err != nil {
		t.Fatalf("BatchUpdateTriage: %v", err)
	}
	if updated != 2 {
		t.Fatalf("expected 2 updated rows, got %d", updated)
	}
	if err := sess.RestoreAssetsTriage(ctx, []library.AssetTriageEntry{
		{AssetID: byName["keep.png"], Rating: 2, PickStatus: "none"},
		{AssetID: byName["lost1.png"], Rating: 0, PickStatus: "reject"},
	}); err != nil {
		t.Fatalf("RestoreAssetsTriage: %v", err)
	}
	dKeep, err := sess.GetAssetDetail(ctx, byName["keep.png"])
	if err != nil {
		t.Fatalf("GetAssetDetail keep: %v", err)
	}
	if dKeep.Asset.Rating != 2 || dKeep.Asset.PickStatus != "none" {
		t.Fatalf("unexpected restored triage on keep.png: %+v", dKeep.Asset)
	}

	// Move & re-write lost1/lost2 into recovered/, delete gone.png, and rescan so all 3 become missing.
	if err := os.Remove(filepath.Join(rootDir, "lost1.png")); err != nil {
		t.Fatalf("Remove lost1: %v", err)
	}
	if err := os.Remove(filepath.Join(rootDir, "lost2.png")); err != nil {
		t.Fatalf("Remove lost2: %v", err)
	}
	if err := os.Remove(filepath.Join(rootDir, "gone.png")); err != nil {
		t.Fatalf("Remove gone: %v", err)
	}

	if _, err := sess.Scan(ctx, library.NewMediaProber(&fakeMediaBackend{}), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan missing: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle missing: %v", err)
	}

	// Write altered files in recovered/ so xxhash differs (requiring explicit relocate).
	if err := os.WriteFile(filepath.Join(recoveredDir, "lost1_renamed.png"), []byte("re-exported-lost1-altered"), 0o600); err != nil {
		t.Fatalf("WriteFile altered lost1: %v", err)
	}
	if err := os.WriteFile(filepath.Join(recoveredDir, "lost2.png"), []byte("re-exported-lost2-altered"), 0o600); err != nil {
		t.Fatalf("WriteFile altered lost2: %v", err)
	}

	// Reject relocating outside indexed roots.
	if _, err := sess.RelocateMissingAssetToPath(ctx, byName["lost1.png"], filepath.Join(outsideDir, "stray.png")); !errors.Is(err, library.ErrOutsideIndexedRoots) {
		t.Fatalf("expected ErrOutsideIndexedRoots, got %v", err)
	}

	// Single relocate to explicit path inside root.
	relocatedSingle, err := sess.RelocateMissingAssetToPath(ctx, byName["lost1.png"], filepath.Join(recoveredDir, "lost1_renamed.png"))
	if err != nil {
		t.Fatalf("RelocateMissingAssetToPath: %v", err)
	}
	if relocatedSingle.Status != "online" || relocatedSingle.RelPath != "recovered/lost1_renamed.png" {
		t.Fatalf("unexpected single relocated asset: %+v", relocatedSingle)
	}

	// Batch relocate finds lost2.png by filename and leaves gone.png unmatched.
	batchRes, err := sess.BatchRelocateMissingAssets(ctx, []int64{byName["lost2.png"], byName["gone.png"]}, recoveredDir)
	if err != nil {
		t.Fatalf("BatchRelocateMissingAssets: %v", err)
	}
	if len(batchRes.Relocated) != 1 || batchRes.Relocated[0].ID != byName["lost2.png"] {
		t.Fatalf("unexpected batch relocated: %+v", batchRes.Relocated)
	}
	if len(batchRes.UnmatchedIDs) != 1 || batchRes.UnmatchedIDs[0] != byName["gone.png"] {
		t.Fatalf("unexpected batch unmatched: %+v", batchRes.UnmatchedIDs)
	}

	// PurgeMissingAssets deletes only missing rows and refuses to touch online rows.
	purgeRes, err := sess.PurgeMissingAssets(ctx, []int64{byName["keep.png"], byName["gone.png"]})
	if err != nil {
		t.Fatalf("PurgeMissingAssets: %v", err)
	}
	if len(purgeRes.PurgedIDs) != 1 || purgeRes.PurgedIDs[0] != byName["gone.png"] {
		t.Fatalf("expected only gone.png purged, got %+v", purgeRes.PurgedIDs)
	}
	if _, err := sess.GetAssetDetail(ctx, byName["keep.png"]); err != nil {
		t.Fatalf("expected online keep.png to remain intact: %v", err)
	}
	if _, err := sess.GetAssetDetail(ctx, byName["gone.png"]); !errors.Is(err, library.ErrAssetNotFound) {
		t.Fatalf("expected gone.png deleted, got %v", err)
	}
}
