package e2e_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"folio/internal/desktop"
	"folio/internal/export"
	"folio/internal/library"
	"folio/internal/media"
	"folio/tests/testkit"
)

func TestTagServiceAndBatchAssetOperations(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "folio-app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(media.NewBackend()))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	rt := desktop.NewRuntime(mgr, nil)
	picker := &testkit.StubDirectoryPicker{}
	rt.SetPicker(picker)

	libSvc := desktop.NewLibraryService(rt)
	assetSvc := desktop.NewAssetService(rt)
	tagSvc := desktop.NewTagService(rt)

	rootDir := filepath.Join(t.TempDir(), "Gallery")
	recoveredDir := filepath.Join(rootDir, "recovered")
	if err := os.MkdirAll(recoveredDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "one.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "two.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "three.png"), false)

	sess := mgr.ActiveSession()
	root, err := sess.AddRoot(ctx, rootDir, "Gallery")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	assets, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{RootID: root.ID})
	if err != nil {
		t.Fatalf("QueryAssets: %v", err)
	}
	byName := make(map[string]desktop.AssetDTO, len(assets))
	for _, a := range assets {
		byName[a.Filename] = a
	}

	// Tag CRUD + BatchUpdateAssetTags + QueryAssets by TagID + RestoreAssetTags.
	created, err := tagSvc.CreateTag(ctx, "京都")
	if err != nil {
		t.Fatalf("CreateTag: %v", err)
	}
	batchRes, err := tagSvc.BatchUpdateAssetTags(ctx, desktop.BatchAssetTagsRequestDTO{
		AssetIDs: []int64{byName["one.png"].ID, byName["two.png"].ID},
		AddNames: []string{"京都", "Portrait"},
	})
	if err != nil {
		t.Fatalf("BatchUpdateAssetTags: %v", err)
	}
	if len(batchRes.Tags) != 2 || len(batchRes.SelectionTags) != 2 {
		t.Fatalf("unexpected BatchUpdateAssetTags result: %+v", batchRes)
	}

	byTag, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{TagIDs: []int64{created.ID}})
	if err != nil {
		t.Fatalf("QueryAssets by tag: %v", err)
	}
	if len(byTag) != 2 {
		t.Fatalf("expected 2 assets for Kyoto tag, got %d", len(byTag))
	}

	stateWithTags, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState: %v", err)
	}
	if len(stateWithTags.Tags) != 2 {
		t.Fatalf("expected 2 tags in AppState, got %+v", stateWithTags.Tags)
	}

	detailOne, err := assetSvc.GetAssetDetail(ctx, byName["one.png"].ID)
	if err != nil {
		t.Fatalf("GetAssetDetail: %v", err)
	}
	if len(detailOne.Tags) != 2 {
		t.Fatalf("expected 2 tags in AssetDetailDTO, got %+v", detailOne.Tags)
	}

	if _, err := tagSvc.RenameTag(ctx, created.ID, "Kyoto"); err != nil {
		t.Fatalf("RenameTag: %v", err)
	}

	// Batch triage + undo.
	r5 := int64(5)
	pick := "pick"
	triageRes, err := assetSvc.BatchUpdateTriage(ctx, desktop.BatchTriageRequestDTO{
		AssetIDs:   []int64{byName["one.png"].ID, byName["two.png"].ID},
		Rating:     &r5,
		PickStatus: &pick,
	})
	if err != nil {
		t.Fatalf("BatchUpdateTriage: %v", err)
	}
	if triageRes.Updated != 2 {
		t.Fatalf("expected 2 updated triage rows, got %d", triageRes.Updated)
	}
	if err := assetSvc.RestoreAssetsTriage(ctx, []desktop.AssetTriageRestoreEntryDTO{
		{AssetID: byName["one.png"].ID, Rating: 0, PickStatus: "none"},
		{AssetID: byName["two.png"].ID, Rating: 0, PickStatus: "none"},
	}); err != nil {
		t.Fatalf("RestoreAssetsTriage: %v", err)
	}

	// Missing asset relocate (cancel + single) and purge.
	if err := os.Remove(filepath.Join(rootDir, "two.png")); err != nil {
		t.Fatalf("Remove two.png: %v", err)
	}
	if err := os.Remove(filepath.Join(rootDir, "three.png")); err != nil {
		t.Fatalf("Remove three.png: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan missing: %v", err)
	}

	if res, err := assetSvc.RelocateMissingAssetDialog(ctx, byName["two.png"].ID); err != nil || res != nil {
		t.Fatalf("expected nil, nil on canceled RelocateMissingAssetDialog, got res=%+v err=%v", res, err)
	}

	testkit.WriteTestPNGFile(t, filepath.Join(recoveredDir, "two_new.png"), true)
	picker.ChosenFile = filepath.Join(recoveredDir, "two_new.png")
	relRes, err := assetSvc.RelocateMissingAssetDialog(ctx, byName["two.png"].ID)
	if err != nil || relRes == nil || len(relRes.Relocated) != 1 || relRes.Relocated[0].Status != "online" {
		t.Fatalf("unexpected RelocateMissingAssetDialog result: res=%+v err=%v", relRes, err)
	}

	purgeRes, err := assetSvc.PurgeMissingAssets(ctx, []int64{byName["one.png"].ID, byName["three.png"].ID})
	if err != nil {
		t.Fatalf("PurgeMissingAssets: %v", err)
	}
	if len(purgeRes.PurgedIDs) != 1 || purgeRes.PurgedIDs[0] != byName["three.png"].ID {
		t.Fatalf("expected only three.png purged, got %+v", purgeRes.PurgedIDs)
	}

	if err := tagSvc.DeleteTag(ctx, created.ID); err != nil {
		t.Fatalf("DeleteTag: %v", err)
	}
}

func TestAssetServiceQueryAssetsSearchFacetsAndCancellation(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "folio-app")

	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(media.NewBackend()))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	rt := desktop.NewRuntime(mgr, nil)
	libSvc := desktop.NewLibraryService(rt)
	assetSvc := desktop.NewAssetService(rt)
	tagSvc := desktop.NewTagService(rt)

	rootDir := filepath.Join(t.TempDir(), "SearchRoot")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "京都冬日_01.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "street_02.png"), false)

	sess := mgr.ActiveSession()
	root, err := sess.AddRoot(ctx, rootDir, "SearchRoot")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	listed, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{RootID: root.ID})
	if err != nil || len(listed) != 2 {
		t.Fatalf("QueryAssets initial: len=%d err=%v", len(listed), err)
	}
	byName := make(map[string]desktop.AssetDTO, len(listed))
	for _, a := range listed {
		byName[a.Filename] = a
	}

	title := "鸭川清晨光影"
	caption := "胶片颗粒质感"
	alt := "银盐黑白样片"
	rating := int64(5)
	pick := "pick"
	if _, err := assetSvc.UpdateAssetMetadata(ctx, byName["street_02.png"].ID, desktop.AssetMetadataPatchDTO{
		Title:      &title,
		Caption:    &caption,
		Alt:        &alt,
		Rating:     &rating,
		PickStatus: &pick,
	}); err != nil {
		t.Fatalf("UpdateAssetMetadata: %v", err)
	}

	overrideAt := time.Date(2022, 11, 2, 8, 30, 0, 0, time.Local).UnixMilli()
	if _, err := assetSvc.UpdateAssetExifOverride(ctx, byName["street_02.png"].ID, desktop.ExifOverridePatchDTO{
		Field:        "captured_at",
		CapturedAtMs: &overrideAt,
	}); err != nil {
		t.Fatalf("UpdateAssetExifOverride captured_at: %v", err)
	}

	if _, err := tagSvc.BatchUpdateAssetTags(ctx, desktop.BatchAssetTagsRequestDTO{
		AssetIDs: []int64{byName["street_02.png"].ID},
		AddNames: []string{"街拍"},
	}); err != nil {
		t.Fatalf("BatchUpdateAssetTags: %v", err)
	}

	state, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState: %v", err)
	}
	if len(state.Formats) != 1 || state.Formats[0].Format != "png" || state.Formats[0].Count != 2 {
		t.Fatalf("unexpected AppState.Formats: %+v", state.Formats)
	}
	currentYear := time.Now().In(time.Local).Year()
	if len(state.Years) != 2 || state.Years[0].Year != currentYear || state.Years[1].Year != 2022 {
		t.Fatalf("unexpected AppState.Years: %+v", state.Years)
	}

	// 2-rune CJK LIKE fallback matching filename on Kyoto asset.
	res2Rune, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{Query: "京都"})
	if err != nil || len(res2Rune) != 1 || res2Rune[0].ID != byName["京都冬日_01.png"].ID {
		t.Fatalf("expected Kyoto asset on 2-rune query, got %+v err=%v", res2Rune, err)
	}

	// Combined 3-rune FTS5 + 2-rune tag + multi-facet filter.
	resCombined, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{
		Query:        "银盐黑 街拍",
		RootID:       root.ID,
		Formats:      []string{"png"},
		MinRating:    5,
		PickStatuses: []string{"pick"},
		CaptureYear:  2022,
	})
	if err != nil || len(resCombined) != 1 || resCombined[0].ID != byName["street_02.png"].ID {
		t.Fatalf("expected street_02.png on combined query, got %+v err=%v", resCombined, err)
	}

	// Canceled context must fail cleanly.
	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := assetSvc.QueryAssets(canceledCtx, desktop.AssetFilterDTO{}); err == nil {
		t.Fatal("expected error for canceled QueryAssets context")
	}
}

func TestCollectionServiceLifecycleReorderCoverAndUndo(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "folio-app")

	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(media.NewBackend()))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "01.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "02.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "03.png"), false)

	sess := mgr.ActiveSession()
	root, err := sess.AddRoot(ctx, rootDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	rt := desktop.NewRuntime(mgr, nil)
	libSvc := desktop.NewLibraryService(rt)
	assetSvc := desktop.NewAssetService(rt)
	colSvc := desktop.NewCollectionService(rt)

	assets, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{})
	if err != nil || len(assets) != 3 {
		t.Fatalf("QueryAssets: len=%d err=%v", len(assets), err)
	}
	id1, id2, id3 := assets[0].ID, assets[1].ID, assets[2].ID

	created, err := colSvc.CreateCollection(ctx, desktop.CreateCollectionRequestDTO{
		Title:           "Autumn Picks",
		Description:     "For web print",
		InitialAssetIDs: []int64{id1, id2},
	})
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}
	if created.ItemCount != 2 || created.CoverThumbURL == "" {
		t.Fatalf("unexpected created CollectionDTO: %+v", created)
	}

	addRes, err := colSvc.AddAssetsToCollection(ctx, created.ID, []int64{id2, id3})
	if err != nil {
		t.Fatalf("AddAssetsToCollection: %v", err)
	}
	if len(addRes.AddedIDs) != 1 || addRes.AddedIDs[0] != id3 || addRes.AlreadyCount != 1 {
		t.Fatalf("unexpected AddAssetsToCollection result: %+v", addRes)
	}

	reordered, err := colSvc.ReorderCollectionItems(ctx, created.ID, []int64{id3, id1, id2})
	if err != nil {
		t.Fatalf("ReorderCollectionItems: %v", err)
	}
	if reordered.EffectiveCoverAssetID == nil || *reordered.EffectiveCoverAssetID != id3 {
		t.Fatalf("expected auto cover %d after reorder, got %v", id3, reordered.EffectiveCoverAssetID)
	}

	colAssets, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{CollectionID: created.ID})
	if err != nil || len(colAssets) != 3 {
		t.Fatalf("QueryAssets collection: len=%d err=%v", len(colAssets), err)
	}
	if colAssets[0].ID != id3 || colAssets[1].ID != id1 || colAssets[2].ID != id2 {
		t.Fatalf("unexpected collection query order: [%d %d %d]", colAssets[0].ID, colAssets[1].ID, colAssets[2].ID)
	}

	covered, err := colSvc.SetCollectionCover(ctx, created.ID, &id2)
	if err != nil {
		t.Fatalf("SetCollectionCover: %v", err)
	}
	if covered.CoverAssetID == nil || *covered.CoverAssetID != id2 {
		t.Fatalf("expected cover %d, got %v", id2, covered.CoverAssetID)
	}

	remRes, err := colSvc.RemoveAssetsFromCollection(ctx, created.ID, []int64{id2})
	if err != nil {
		t.Fatalf("RemoveAssetsFromCollection: %v", err)
	}
	if remRes.PreviousCoverID == nil || *remRes.PreviousCoverID != id2 || remRes.Collection.ItemCount != 2 {
		t.Fatalf("unexpected remove result: %+v", remRes)
	}

	restored, err := colSvc.RestoreCollectionItems(ctx, desktop.RestoreCollectionItemsRequestDTO{
		CollectionID:   created.ID,
		Items:          remRes.Removed,
		RestoreCoverID: remRes.PreviousCoverID,
	})
	if err != nil {
		t.Fatalf("RestoreCollectionItems: %v", err)
	}
	if restored.CoverAssetID == nil || *restored.CoverAssetID != id2 || restored.ItemCount != 3 {
		t.Fatalf("unexpected restored collection: %+v", restored)
	}

	selCols, err := colSvc.GetSelectionCollections(ctx, []int64{id1, id3})
	if err != nil || len(selCols) != 1 || selCols[0].Count != 2 {
		t.Fatalf("unexpected GetSelectionCollections: %+v err=%v", selCols, err)
	}

	detail, err := assetSvc.GetAssetDetail(ctx, id1)
	if err != nil || len(detail.Collections) != 1 || detail.Collections[0].ID != created.ID {
		t.Fatalf("unexpected AssetDetail.Collections: %+v err=%v", detail.Collections, err)
	}

	state, err := libSvc.GetAppState(ctx)
	if err != nil || len(state.Collections) != 1 || state.Collections[0].ID != created.ID {
		t.Fatalf("unexpected AppState.Collections: %+v err=%v", state.Collections, err)
	}

	if err := colSvc.DeleteCollection(ctx, created.ID); err != nil {
		t.Fatalf("DeleteCollection: %v", err)
	}
	colsAfter, err := colSvc.ListCollections(ctx)
	if err != nil || len(colsAfter) != 0 {
		t.Fatalf("expected 0 collections after delete, got %+v err=%v", colsAfter, err)
	}
}

func TestExportServiceLifecycleCancelAndValidation(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "folio-app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(media.NewBackend()), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	rt := desktop.NewRuntime(mgr, nil)
	picker := &testkit.StubDirectoryPicker{}
	rt.SetPicker(picker)
	libSvc := desktop.NewLibraryService(rt)
	assetSvc := desktop.NewAssetService(rt)
	colSvc := desktop.NewCollectionService(rt)
	exportSvc := desktop.NewExportService(rt)

	state, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState: %v", err)
	}
	if len(state.SupportedExportFormats) < 3 {
		t.Fatalf("expected supportedExportFormats in AppState, got %+v", state.SupportedExportFormats)
	}

	rootDir := filepath.Join(t.TempDir(), "ExportPhotos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "frame_1.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "frame_2.png"), true)

	sess := mgr.ActiveSession()
	root, err := sess.AddRoot(ctx, rootDir, "ExportPhotos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	assets, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{RootID: root.ID})
	if err != nil || len(assets) != 2 {
		t.Fatalf("QueryAssets: len=%d err=%v", len(assets), err)
	}
	col, err := colSvc.CreateCollection(ctx, desktop.CreateCollectionRequestDTO{
		Title:           "Delivery",
		InitialAssetIDs: []int64{assets[0].ID, assets[1].ID},
	})
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}

	// PickExportDirectory returns "" when canceled.
	if picked, pickErr := exportSvc.PickExportDirectory(ctx); pickErr != nil || picked != "" {
		t.Fatalf("expected empty string on canceled PickExportDirectory, got %q err=%v", picked, pickErr)
	}

	destDir := filepath.Join(t.TempDir(), "Out")
	if err := os.MkdirAll(destDir, 0o750); err != nil {
		t.Fatalf("MkdirAll Out: %v", err)
	}
	picker.Chosen = destDir
	if picked, pickErr := exportSvc.PickExportDirectory(ctx); pickErr != nil || picked != destDir {
		t.Fatalf("expected %q, got %q err=%v", destDir, picked, pickErr)
	}

	// Validation surfaces clean user-facing error for bad template.
	if _, startErr := exportSvc.StartExport(ctx, desktop.StartExportRequestDTO{
		CollectionID:     col.ID,
		Format:           "webp",
		Quality:          85,
		FilenameTemplate: "{badtoken}",
		DestinationDir:   destDir,
	}); !errors.Is(startErr, export.ErrInvalidTemplate) || !strings.Contains(startErr.Error(), "Invalid filename template") {
		t.Fatalf("expected wrapped ErrInvalidTemplate user-facing error, got %v", startErr)
	}

	// Valid WebP export of collection writes both files.
	colPreview, err := exportSvc.GetExportCollectionPreview(ctx, col.ID)
	if err != nil || colPreview == nil || colPreview.Asset == nil || colPreview.AllJPEG {
		t.Fatalf("GetExportCollectionPreview: %+v err=%v", colPreview, err)
	}

	fonts, err := exportSvc.ListSystemFonts(ctx)
	if err != nil || len(fonts) < 3 {
		t.Fatalf("ListSystemFonts: len=%d err=%v", len(fonts), err)
	}

	checkEmpty, err := exportSvc.CheckExportConflicts(ctx, desktop.ExportConflictCheckRequestDTO{
		CollectionID:     col.ID,
		Format:           "webp",
		FilenameTemplate: "{seq}_{collection}_{name}",
		DestinationDir:   destDir,
	})
	if err != nil || checkEmpty.ConflictCount != 0 {
		t.Fatalf("expected 0 initial conflicts, got %+v err=%v", checkEmpty, err)
	}

	prog, err := exportSvc.StartExport(ctx, desktop.StartExportRequestDTO{
		CollectionID:     col.ID,
		Format:           "webp",
		Quality:          85,
		ScalePercent:     50,
		FilenameTemplate: "{seq}_{collection}_{name}",
		CollisionPolicy:  "suffix",
		DestinationDir:   destDir,
	})
	if err != nil || !prog.Active || prog.Total != 2 {
		t.Fatalf("StartExport: prog=%+v err=%v", prog, err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle export: %v", err)
	}
	outEntries, err := os.ReadDir(destDir)
	if err != nil || len(outEntries) != 2 {
		t.Fatalf("expected 2 exported WebP files, got %+v err=%v", outEntries, err)
	}

	checkExisting, err := exportSvc.CheckExportConflicts(ctx, desktop.ExportConflictCheckRequestDTO{
		CollectionID:     col.ID,
		Format:           "webp",
		FilenameTemplate: "{seq}_{collection}_{name}",
		DestinationDir:   destDir,
	})
	if err != nil || checkExisting.ConflictCount != 2 || len(checkExisting.SampleNames) != 2 {
		t.Fatalf("expected 2 conflicts after export, got %+v err=%v", checkExisting, err)
	}

	if err := exportSvc.CancelExport(ctx); err != nil {
		t.Fatalf("CancelExport: %v", err)
	}
}
