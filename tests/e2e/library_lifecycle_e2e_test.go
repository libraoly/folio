package e2e_test

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"folio/internal/desktop"
	"folio/internal/library"
	"folio/internal/media"
	"folio/tests/testkit"
)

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

	rt := desktop.NewRuntime(mgr, nil)
	libSvc := desktop.NewLibraryService(rt)
	rootSvc := desktop.NewRootService(rt)
	assetSvc := desktop.NewAssetService(rt)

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
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "hero.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "cutout.png"), true)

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

	assets, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{RootID: root.ID})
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
	updatedMeta, err := assetSvc.UpdateAssetMetadata(ctx, firstID, desktop.AssetMetadataPatchDTO{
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
	updatedExif, err := assetSvc.UpdateAssetExifOverride(ctx, firstID, desktop.ExifOverridePatchDTO{
		Field:      "aperture",
		FloatValue: &ap,
	})
	if err != nil {
		t.Fatalf("UpdateAssetExifOverride aperture: %v", err)
	}
	if updatedExif.Overrides.Aperture == nil || *updatedExif.Overrides.Aperture != 2.0 {
		t.Fatalf("expected aperture override 2.0, got %+v", updatedExif.Overrides)
	}

	updatedCaptured, err := assetSvc.UpdateAssetExifOverride(ctx, firstID, desktop.ExifOverridePatchDTO{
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

	rt := desktop.NewRuntime(mgr, nil)
	libSvc := desktop.NewLibraryService(rt)
	rootSvc := desktop.NewRootService(rt)
	sess := mgr.ActiveSession()

	root1Dir := filepath.Join(t.TempDir(), "Root1")
	root2Dir := filepath.Join(t.TempDir(), "Root2")
	if err := os.MkdirAll(root1Dir, 0o750); err != nil {
		t.Fatalf("MkdirAll 1: %v", err)
	}
	if err := os.MkdirAll(root2Dir, 0o750); err != nil {
		t.Fatalf("MkdirAll 2: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(root1Dir, "a.png"), false)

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

	rt := desktop.NewRuntime(mgr, nil)
	rt.SetPicker(&testkit.StubDirectoryPicker{})

	libSvc := desktop.NewLibraryService(rt)
	rootSvc := desktop.NewRootService(rt)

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

	autoDTO := desktop.ToPrewarmStateDTO(library.ThumbPrewarmState{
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
	manualDTO := desktop.ToPrewarmStateDTO(library.ThumbPrewarmState{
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

	rt := desktop.NewRuntime(mgr, nil)
	libSvc := desktop.NewLibraryService(rt)
	rootSvc := desktop.NewRootService(rt)

	rootDir := filepath.Join(t.TempDir(), "ManualPrewarm")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "a.png"), false)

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
