package desktop

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"folio/internal/export"
	"folio/internal/library"
	"folio/internal/media"
)

func TestServicesLibraryLifecycleScanListPurgeAndShutdown(t *testing.T) {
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

	rt := NewRuntime(mgr, nil)
	libSvc := NewLibraryService(rt)
	rootSvc := NewRootService(rt)
	assetSvc := NewAssetService(rt)

	state, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState initial: %v", err)
	}
	if state.ActiveLibrary.Name != "Default Library" || len(state.Libraries) != 1 {
		t.Fatalf("unexpected initial state: %+v", state)
	}

	// Create and switch to a new named library under appDir/libraries/.
	state2, err := libSvc.CreateLibrary(ctx, "Portrait Portfolio", false)
	if err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	if state2 == nil || state2.ActiveLibrary.Name != "Portrait Portfolio" || len(state2.Libraries) != 2 {
		t.Fatalf("unexpected state after CreateLibrary: %+v", state2)
	}

	// Add a root folder directly on the session, run scan + thumb pipeline, and list assets.
	rootDir := filepath.Join(t.TempDir(), "Portraits")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	writeTestPNGFile(t, filepath.Join(rootDir, "hero.png"), false)
	writeTestPNGFile(t, filepath.Join(rootDir, "cutout.png"), true)

	sess := mgr.ActiveSession()
	root, err := sess.AddRoot(ctx, rootDir, "Portraits")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	stateAfterScan, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState after scan: %v", err)
	}
	if stateAfterScan.TotalOnline != 2 || len(stateAfterScan.Roots) != 1 || stateAfterScan.Roots[0].OnlineCount != 2 {
		t.Fatalf("unexpected counts after scan: %+v", stateAfterScan)
	}

	const maxJSSafeInt int64 = (1 << 53) - 1
	if stateAfterScan.ActiveLibrary.LastOpened <= 0 || stateAfterScan.ActiveLibrary.LastOpened > maxJSSafeInt || stateAfterScan.ActiveLibrary.LastOpened >= 1e15 {
		t.Fatalf("expected LastOpened as JS-safe Unix ms, got %d", stateAfterScan.ActiveLibrary.LastOpened)
	}
	if stateAfterScan.Roots[0].LastScanAt <= 0 || stateAfterScan.Roots[0].LastScanAt > maxJSSafeInt || stateAfterScan.Roots[0].LastScanAt >= 1e15 {
		t.Fatalf("expected LastScanAt as JS-safe Unix ms, got %d", stateAfterScan.Roots[0].LastScanAt)
	}

	assets, err := assetSvc.QueryAssets(ctx, AssetFilterDTO{RootID: root.ID})
	if err != nil {
		t.Fatalf("QueryAssets: %v", err)
	}
	if len(assets) != 2 {
		t.Fatalf("expected 2 listed assets, got %d", len(assets))
	}
	for _, a := range assets {
		if a.Thumbhash == "" || a.ThumbURL == "" || a.PreviewURL == "" || a.Width != 120 || a.Height != 80 {
			t.Fatalf("unexpected AssetDTO: %+v", a)
		}
		if a.CapturedAt <= 0 || a.CapturedAt > maxJSSafeInt || a.CapturedAt >= 1e15 {
			t.Fatalf("expected CapturedAt as JS-safe Unix ms, got %d", a.CapturedAt)
		}
	}

	firstID := assets[0].ID
	detail, err := assetSvc.GetAssetDetail(ctx, firstID)
	if err != nil {
		t.Fatalf("GetAssetDetail: %v", err)
	}
	if detail.Asset.ID != firstID || detail.RootLabel != "Portraits" {
		t.Fatalf("unexpected GetAssetDetail: %+v", detail)
	}

	title := "Studio Frame"
	rating := int64(5)
	pick := "pick"
	updatedMeta, err := assetSvc.UpdateAssetMetadata(ctx, firstID, AssetMetadataPatchDTO{
		Title:      &title,
		Rating:     &rating,
		PickStatus: &pick,
	})
	if err != nil {
		t.Fatalf("UpdateAssetMetadata: %v", err)
	}
	if updatedMeta.Title != title || updatedMeta.Asset.Rating != 5 || updatedMeta.Asset.PickStatus != "pick" {
		t.Fatalf("unexpected UpdateAssetMetadata: %+v", updatedMeta)
	}

	ap := 2.0
	overrideAt := time.Date(2025, 5, 1, 10, 0, 0, 0, time.UTC).UnixMilli()
	updatedExif, err := assetSvc.UpdateAssetExifOverride(ctx, firstID, ExifOverridePatchDTO{
		Field:      "aperture",
		FloatValue: &ap,
	})
	if err != nil {
		t.Fatalf("UpdateAssetExifOverride aperture: %v", err)
	}
	if updatedExif.Overrides.Aperture == nil || *updatedExif.Overrides.Aperture != 2.0 {
		t.Fatalf("expected aperture override 2.0, got %+v", updatedExif.Overrides)
	}

	updatedCaptured, err := assetSvc.UpdateAssetExifOverride(ctx, firstID, ExifOverridePatchDTO{
		Field:        "captured_at",
		CapturedAtMs: &overrideAt,
	})
	if err != nil {
		t.Fatalf("UpdateAssetExifOverride captured_at: %v", err)
	}
	if updatedCaptured.Asset.CapturedAt != overrideAt {
		t.Fatalf("expected CapturedAt=%d, got %d", overrideAt, updatedCaptured.Asset.CapturedAt)
	}

	if err := libSvc.PurgeThumbCache(ctx); err != nil {
		t.Fatalf("PurgeThumbCache: %v", err)
	}
	entries, err := os.ReadDir(sess.ThumbsDir)
	if err != nil {
		t.Fatalf("ReadDir ThumbsDir: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("expected purged ThumbsDir, got %d entries", len(entries))
	}

	// RemoveRoot cleans up catalog entries while leaving disk files untouched.
	stateRemoved, err := rootSvc.RemoveRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("RemoveRoot: %v", err)
	}
	if len(stateRemoved.Roots) != 0 || stateRemoved.TotalOnline != 0 {
		t.Fatalf("expected empty roots after RemoveRoot, got %+v", stateRemoved)
	}
	if _, err := os.Stat(filepath.Join(rootDir, "hero.png")); err != nil {
		t.Fatalf("expected original file untouched on disk: %v", err)
	}

	// Switch back to Default Library.
	var defaultDir string
	for _, lib := range stateRemoved.Libraries {
		if lib.Name == "Default Library" {
			defaultDir = lib.Dir
			break
		}
	}
	if defaultDir == "" {
		t.Fatal("default library dir missing")
	}
	switched, err := libSvc.SwitchLibrary(ctx, defaultDir)
	if err != nil {
		t.Fatalf("SwitchLibrary: %v", err)
	}
	if switched.ActiveLibrary.Name != "Default Library" {
		t.Fatalf("expected switched to Default Library, got %+v", switched.ActiveLibrary)
	}

	// Shutdown is idempotent and closes sessions cleanly.
	activeSess := mgr.ActiveSession()
	if activeSess == nil {
		t.Fatal("expected active session before shutdown")
	}
	rt.Shutdown()
	rt.Shutdown()
	if !activeSess.IsClosed() {
		t.Fatal("expected active session to be closed after Runtime.Shutdown")
	}
	if mgr.ActiveSession() != nil {
		t.Fatal("expected ActiveSession() == nil after Runtime.Shutdown")
	}
}

type blockingServiceBackend struct {
	started chan struct{}
	once    sync.Once
}

func (b *blockingServiceBackend) SupportedFormats() []media.Format {
	return []media.Format{media.FormatJPEG, media.FormatPNG}
}

func (b *blockingServiceBackend) ReadMetadata(ctx context.Context, _ string) (media.Metadata, error) {
	b.once.Do(func() { close(b.started) })
	<-ctx.Done()
	return media.Metadata{}, ctx.Err()
}

func (b *blockingServiceBackend) Decode(ctx context.Context, _ string, _ media.DecodeOptions) (media.DecodedImage, error) {
	<-ctx.Done()
	return media.DecodedImage{}, ctx.Err()
}

func (b *blockingServiceBackend) Encode(img image.Image, _ media.EncodeOptions) ([]byte, error) {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func TestRootServiceRemoveRootCancelsActiveIndexing(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	backend := &blockingServiceBackend{started: make(chan struct{})}
	appDir := filepath.Join(t.TempDir(), "folio-app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	rt := NewRuntime(mgr, nil)
	libSvc := NewLibraryService(rt)
	rootSvc := NewRootService(rt)
	sess := mgr.ActiveSession()

	root1Dir := filepath.Join(t.TempDir(), "Root1")
	root2Dir := filepath.Join(t.TempDir(), "Root2")
	if err := os.MkdirAll(root1Dir, 0o750); err != nil {
		t.Fatalf("MkdirAll 1: %v", err)
	}
	if err := os.MkdirAll(root2Dir, 0o750); err != nil {
		t.Fatalf("MkdirAll 2: %v", err)
	}
	writeTestPNGFile(t, filepath.Join(root1Dir, "a.png"), false)

	root1, err := sess.AddRoot(ctx, root1Dir, "Root1")
	if err != nil {
		t.Fatalf("AddRoot 1: %v", err)
	}
	root2, err := sess.AddRoot(ctx, root2Dir, "Root2")
	if err != nil {
		t.Fatalf("AddRoot 2: %v", err)
	}

	if err := rootSvc.TriggerScan(ctx, []int64{root1.ID}); err != nil {
		t.Fatalf("TriggerScan: %v", err)
	}

	select {
	case <-backend.started:
	case <-ctx.Done():
		t.Fatal("timed out waiting for scan start")
	}

	stateWhileScanning, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState while scanning: %v", err)
	}
	if !stateWhileScanning.Scanning || len(stateWhileScanning.Roots) != 2 {
		t.Fatalf("expected Scanning=true with 2 roots, got %+v", stateWhileScanning)
	}
	for _, r := range stateWhileScanning.Roots {
		if r.ID == root1.ID && !r.Scanning {
			t.Fatalf("expected root1 Scanning=true, got %+v", r)
		}
		if r.ID == root2.ID && r.Scanning {
			t.Fatalf("expected root2 Scanning=false, got %+v", r)
		}
	}

	afterRemove, err := rootSvc.RemoveRoot(ctx, root1.ID)
	if err != nil {
		t.Fatalf("RemoveRoot: %v", err)
	}
	if afterRemove.Scanning {
		t.Fatalf("expected Scanning=false after removing only indexing root, got %+v", afterRemove)
	}
	if len(afterRemove.Roots) != 1 || afterRemove.Roots[0].ID != root2.ID {
		t.Fatalf("expected only root2 remaining, got %+v", afterRemove.Roots)
	}
}

type stubDirectoryPicker struct {
	chosen     string
	chosenFile string
	err        error
}

func (s *stubDirectoryPicker) AttachLifecycle() {}
func (s *stubDirectoryPicker) Pick(_ context.Context, _ string) (string, error) {
	return s.chosen, s.err
}
func (s *stubDirectoryPicker) PickFile(_ context.Context, _ string) (string, error) {
	return s.chosenFile, s.err
}
func (s *stubDirectoryPicker) Close() {}

func TestPickerServicesReturnNilWhenCanceled(t *testing.T) {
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

	rt := NewRuntime(mgr, nil)
	rt.picker = &stubDirectoryPicker{}

	libSvc := NewLibraryService(rt)
	rootSvc := NewRootService(rt)

	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	root, err := mgr.ActiveSession().AddRoot(ctx, rootDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	if st, err := libSvc.CreateLibrary(ctx, "Custom", true); err != nil || st != nil {
		t.Fatalf("CreateLibrary canceled: got st=%+v err=%v, want nil, nil", st, err)
	}
	if st, err := libSvc.OpenLibraryDialog(ctx); err != nil || st != nil {
		t.Fatalf("OpenLibraryDialog canceled: got st=%+v err=%v, want nil, nil", st, err)
	}
	if st, err := rootSvc.AddRootDialog(ctx); err != nil || st != nil {
		t.Fatalf("AddRootDialog canceled: got st=%+v err=%v, want nil, nil", st, err)
	}
	if st, err := rootSvc.RelocateRootDialog(ctx, root.ID); err != nil || st != nil {
		t.Fatalf("RelocateRootDialog canceled: got st=%+v err=%v, want nil, nil", st, err)
	}

	cur, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState: %v", err)
	}
	if len(cur.Libraries) != 1 || len(cur.Roots) != 1 || cur.Roots[0].AbsPath == "" {
		t.Fatalf("unexpected state mutation after canceled pickers: %+v", cur)
	}
}

func TestAppStateAndDTOPrewarmManualFlag(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	autoDTO := toPrewarmStateDTO(library.ThumbPrewarmState{
		LibraryUUID: "lib-1",
		Active:      true,
		Manual:      false,
		Completed:   1,
		Total:       4,
		RootIDs:     []int64{1},
	})
	if autoDTO.Manual {
		t.Fatalf("expected autoDTO.Manual=false, got %+v", autoDTO)
	}
	manualDTO := toPrewarmStateDTO(library.ThumbPrewarmState{
		LibraryUUID: "lib-1",
		Active:      true,
		Manual:      true,
		Completed:   2,
		Total:       10,
		RootIDs:     []int64{1},
	})
	if !manualDTO.Manual {
		t.Fatalf("expected manualDTO.Manual=true, got %+v", manualDTO)
	}

	gate := make(chan struct{})
	started := make(chan struct{})
	var startOnce sync.Once
	backend := &gatedPrewarmBackend{
		started:   started,
		gate:      gate,
		startOnce: &startOnce,
	}

	appDir := filepath.Join(t.TempDir(), "folio-app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		close(gate)
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	rt := NewRuntime(mgr, nil)
	libSvc := NewLibraryService(rt)
	rootSvc := NewRootService(rt)

	rootDir := filepath.Join(t.TempDir(), "ManualPrewarm")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	writeTestPNGFile(t, filepath.Join(rootDir, "a.png"), false)

	sess := mgr.ActiveSession()
	root, err := sess.AddRoot(ctx, rootDir, "ManualPrewarm")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	if err := rootSvc.PrewarmRootThumbs(ctx, root.ID); err != nil {
		t.Fatalf("PrewarmRootThumbs: %v", err)
	}
	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("timed out waiting for manual prewarm")
	}

	st, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState: %v", err)
	}
	if !st.Prewarm.Active || !st.Prewarm.Manual {
		t.Fatalf("expected AppState.Prewarm.Active=true and Manual=true, got %+v", st.Prewarm)
	}

	if err := rootSvc.CancelPrewarm(ctx); err != nil {
		t.Fatalf("CancelPrewarm: %v", err)
	}
	stAfterCancel, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState after cancel: %v", err)
	}
	if stAfterCancel.Prewarm.Active || stAfterCancel.Prewarm.Manual {
		t.Fatalf("expected AppState.Prewarm cleared after cancel, got %+v", stAfterCancel.Prewarm)
	}
}

type gatedPrewarmBackend struct {
	started   chan struct{}
	gate      chan struct{}
	startOnce *sync.Once
}

func (b *gatedPrewarmBackend) SupportedFormats() []media.Format {
	return []media.Format{media.FormatJPEG, media.FormatPNG}
}

func (b *gatedPrewarmBackend) ReadMetadata(ctx context.Context, path string) (media.Metadata, error) {
	return media.NewBackend().ReadMetadata(ctx, path)
}

func (b *gatedPrewarmBackend) Decode(ctx context.Context, path string, opts media.DecodeOptions) (media.DecodedImage, error) {
	b.startOnce.Do(func() { close(b.started) })
	select {
	case <-b.gate:
		return media.NewBackend().Decode(ctx, path, opts)
	case <-ctx.Done():
		return media.DecodedImage{}, ctx.Err()
	}
}

func (b *gatedPrewarmBackend) Encode(img image.Image, opts media.EncodeOptions) ([]byte, error) {
	return media.NewBackend().Encode(img, opts)
}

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

	rt := NewRuntime(mgr, nil)
	picker := &stubDirectoryPicker{}
	rt.picker = picker

	libSvc := NewLibraryService(rt)
	assetSvc := NewAssetService(rt)
	tagSvc := NewTagService(rt)

	rootDir := filepath.Join(t.TempDir(), "Gallery")
	recoveredDir := filepath.Join(rootDir, "recovered")
	if err := os.MkdirAll(recoveredDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	writeTestPNGFile(t, filepath.Join(rootDir, "one.png"), false)
	writeTestPNGFile(t, filepath.Join(rootDir, "two.png"), false)
	writeTestPNGFile(t, filepath.Join(rootDir, "three.png"), false)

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

	assets, err := assetSvc.QueryAssets(ctx, AssetFilterDTO{RootID: root.ID})
	if err != nil {
		t.Fatalf("QueryAssets: %v", err)
	}
	byName := make(map[string]AssetDTO, len(assets))
	for _, a := range assets {
		byName[a.Filename] = a
	}

	// Tag CRUD + BatchUpdateAssetTags + QueryAssets by TagID + RestoreAssetTags.
	created, err := tagSvc.CreateTag(ctx, "京都")
	if err != nil {
		t.Fatalf("CreateTag: %v", err)
	}
	batchRes, err := tagSvc.BatchUpdateAssetTags(ctx, BatchAssetTagsRequestDTO{
		AssetIDs: []int64{byName["one.png"].ID, byName["two.png"].ID},
		AddNames: []string{"京都", "Portrait"},
	})
	if err != nil {
		t.Fatalf("BatchUpdateAssetTags: %v", err)
	}
	if len(batchRes.Tags) != 2 || len(batchRes.SelectionTags) != 2 {
		t.Fatalf("unexpected BatchUpdateAssetTags result: %+v", batchRes)
	}

	byTag, err := assetSvc.QueryAssets(ctx, AssetFilterDTO{TagIDs: []int64{created.ID}})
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
	triageRes, err := assetSvc.BatchUpdateTriage(ctx, BatchTriageRequestDTO{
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
	if err := assetSvc.RestoreAssetsTriage(ctx, []AssetTriageRestoreEntryDTO{
		{AssetID: byName["one.png"].ID, Rating: 0, PickStatus: "none"},
		{AssetID: byName["two.png"].ID, Rating: 0, PickStatus: "none"},
	}); err != nil {
		t.Fatalf("RestoreAssetsTriage: %v", err)
	}

	// Missing asset relocate (cancel + single + batch) and purge.
	if err := os.Remove(filepath.Join(rootDir, "two.png")); err != nil {
		t.Fatalf("Remove two.png: %v", err)
	}
	if err := os.Remove(filepath.Join(rootDir, "three.png")); err != nil {
		t.Fatalf("Remove three.png: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan missing: %v", err)
	}

	// Canceled file picker returns nil, nil.
	if res, err := assetSvc.RelocateMissingAssetDialog(ctx, byName["two.png"].ID); err != nil || res != nil {
		t.Fatalf("expected nil, nil on canceled RelocateMissingAssetDialog, got res=%+v err=%v", res, err)
	}

	writeTestPNGFile(t, filepath.Join(recoveredDir, "two_new.png"), true)
	picker.chosenFile = filepath.Join(recoveredDir, "two_new.png")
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

	rt := NewRuntime(mgr, nil)
	libSvc := NewLibraryService(rt)
	assetSvc := NewAssetService(rt)
	tagSvc := NewTagService(rt)

	rootDir := filepath.Join(t.TempDir(), "SearchRoot")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	writeTestPNGFile(t, filepath.Join(rootDir, "京都冬日_01.png"), false)
	writeTestPNGFile(t, filepath.Join(rootDir, "street_02.png"), false)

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

	listed, err := assetSvc.QueryAssets(ctx, AssetFilterDTO{RootID: root.ID})
	if err != nil || len(listed) != 2 {
		t.Fatalf("QueryAssets initial: len=%d err=%v", len(listed), err)
	}
	byName := make(map[string]AssetDTO, len(listed))
	for _, a := range listed {
		byName[a.Filename] = a
	}

	title := "鸭川清晨光影"
	caption := "胶片颗粒质感"
	alt := "银盐黑白样片"
	rating := int64(5)
	pick := "pick"
	if _, err := assetSvc.UpdateAssetMetadata(ctx, byName["street_02.png"].ID, AssetMetadataPatchDTO{
		Title:      &title,
		Caption:    &caption,
		Alt:        &alt,
		Rating:     &rating,
		PickStatus: &pick,
	}); err != nil {
		t.Fatalf("UpdateAssetMetadata: %v", err)
	}

	overrideAt := time.Date(2022, 11, 2, 8, 30, 0, 0, time.Local).UnixMilli()
	if _, err := assetSvc.UpdateAssetExifOverride(ctx, byName["street_02.png"].ID, ExifOverridePatchDTO{
		Field:        "captured_at",
		CapturedAtMs: &overrideAt,
	}); err != nil {
		t.Fatalf("UpdateAssetExifOverride captured_at: %v", err)
	}

	if _, err := tagSvc.BatchUpdateAssetTags(ctx, BatchAssetTagsRequestDTO{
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
	res2Rune, err := assetSvc.QueryAssets(ctx, AssetFilterDTO{Query: "京都"})
	if err != nil || len(res2Rune) != 1 || res2Rune[0].ID != byName["京都冬日_01.png"].ID {
		t.Fatalf("expected Kyoto asset on 2-rune query, got %+v err=%v", res2Rune, err)
	}

	// Combined 3-rune FTS5 + 2-rune tag + multi-facet filter.
	resCombined, err := assetSvc.QueryAssets(ctx, AssetFilterDTO{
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
	if _, err := assetSvc.QueryAssets(canceledCtx, AssetFilterDTO{}); err == nil {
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
	writeTestPNGFile(t, filepath.Join(rootDir, "01.png"), false)
	writeTestPNGFile(t, filepath.Join(rootDir, "02.png"), false)
	writeTestPNGFile(t, filepath.Join(rootDir, "03.png"), false)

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

	rt := NewRuntime(mgr, nil)
	libSvc := NewLibraryService(rt)
	assetSvc := NewAssetService(rt)
	colSvc := NewCollectionService(rt)

	assets, err := assetSvc.QueryAssets(ctx, AssetFilterDTO{})
	if err != nil || len(assets) != 3 {
		t.Fatalf("QueryAssets: len=%d err=%v", len(assets), err)
	}
	id1, id2, id3 := assets[0].ID, assets[1].ID, assets[2].ID

	created, err := colSvc.CreateCollection(ctx, CreateCollectionRequestDTO{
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

	colAssets, err := assetSvc.QueryAssets(ctx, AssetFilterDTO{CollectionID: created.ID})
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

	restored, err := colSvc.RestoreCollectionItems(ctx, RestoreCollectionItemsRequestDTO{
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

	rt := NewRuntime(mgr, nil)
	picker := &stubDirectoryPicker{}
	rt.picker = picker
	libSvc := NewLibraryService(rt)
	assetSvc := NewAssetService(rt)
	colSvc := NewCollectionService(rt)
	exportSvc := NewExportService(rt)

	state, err := libSvc.GetAppState(ctx)
	if err != nil {
		t.Fatalf("GetAppState: %v", err)
	}
	if len(state.SupportedExportFormats) < 3 {
		t.Fatalf("expected supportedExportFormats in AppState, got %+v", state.SupportedExportFormats)
	}
	if state.DefaultExportDir == "" {
		t.Log("DefaultExportDir is empty in test environment")
	}

	rootDir := filepath.Join(t.TempDir(), "ExportPhotos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	writeTestPNGFile(t, filepath.Join(rootDir, "frame_1.png"), false)
	writeTestPNGFile(t, filepath.Join(rootDir, "frame_2.png"), true)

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

	assets, err := assetSvc.QueryAssets(ctx, AssetFilterDTO{RootID: root.ID})
	if err != nil || len(assets) != 2 {
		t.Fatalf("QueryAssets: len=%d err=%v", len(assets), err)
	}
	col, err := colSvc.CreateCollection(ctx, CreateCollectionRequestDTO{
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
	picker.chosen = destDir
	if picked, pickErr := exportSvc.PickExportDirectory(ctx); pickErr != nil || picked != destDir {
		t.Fatalf("expected %q, got %q err=%v", destDir, picked, pickErr)
	}

	// Validation surfaces clean user-facing error for bad template.
	if _, startErr := exportSvc.StartExport(ctx, StartExportRequestDTO{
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

	// Preflight conflict check sees 0 conflicts initially.
	checkEmpty, err := exportSvc.CheckExportConflicts(ctx, ExportConflictCheckRequestDTO{
		CollectionID:     col.ID,
		Format:           "webp",
		FilenameTemplate: "{seq}_{collection}_{name}",
		DestinationDir:   destDir,
	})
	if err != nil || checkEmpty.ConflictCount != 0 {
		t.Fatalf("expected 0 initial conflicts, got %+v err=%v", checkEmpty, err)
	}

	prog, err := exportSvc.StartExport(ctx, StartExportRequestDTO{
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

	// Preflight conflict check now finds both exported files.
	checkExisting, err := exportSvc.CheckExportConflicts(ctx, ExportConflictCheckRequestDTO{
		CollectionID:     col.ID,
		Format:           "webp",
		FilenameTemplate: "{seq}_{collection}_{name}",
		DestinationDir:   destDir,
	})
	if err != nil || checkExisting.ConflictCount != 2 || len(checkExisting.SampleNames) != 2 {
		t.Fatalf("expected 2 conflicts after export, got %+v err=%v", checkExisting, err)
	}

	// CancelExport stops without error even when idle.
	if err := exportSvc.CancelExport(ctx); err != nil {
		t.Fatalf("CancelExport: %v", err)
	}
}
