package library_test

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store/sqlcgen"
)

type fakeMediaBackend struct {
	mu                sync.Mutex
	onRead            func(ctx context.Context, path string) error
	onDecode          func(ctx context.Context, path string) error
	onDecodeOpts      func(ctx context.Context, path string, opts media.DecodeOptions) error
	distinctIdleColor bool
	readCanceled      int
	decodeCanceled    int
	readPaths         []string
	decodePaths       []string
	decodeOpts        []media.DecodeOptions
}

func (f *fakeMediaBackend) SupportedFormats() []media.Format {
	return []media.Format{media.FormatJPEG, media.FormatPNG}
}

func (f *fakeMediaBackend) ReadMetadata(ctx context.Context, path string) (media.Metadata, error) {
	f.mu.Lock()
	f.readPaths = append(f.readPaths, path)
	cb := f.onRead
	f.mu.Unlock()

	if cb != nil {
		if err := cb(ctx, path); err != nil {
			if errors.Is(err, context.Canceled) {
				f.mu.Lock()
				f.readCanceled++
				f.mu.Unlock()
			}
			return media.Metadata{}, err
		}
	}

	return media.Metadata{
		Width:       120,
		Height:      80,
		Orientation: 1,
		ColorSpace:  "sRGB",
	}, nil
}

func (f *fakeMediaBackend) Decode(ctx context.Context, path string, opts media.DecodeOptions) (media.DecodedImage, error) {
	f.mu.Lock()
	f.decodePaths = append(f.decodePaths, path)
	f.decodeOpts = append(f.decodeOpts, opts)
	cb := f.onDecode
	cbOpts := f.onDecodeOpts
	distinctIdle := f.distinctIdleColor
	f.mu.Unlock()

	if cb != nil {
		if err := cb(ctx, path); err != nil {
			if errors.Is(err, context.Canceled) {
				f.mu.Lock()
				f.decodeCanceled++
				f.mu.Unlock()
			}
			return media.DecodedImage{}, err
		}
	}
	if cbOpts != nil {
		if err := cbOpts(ctx, path, opts); err != nil {
			if errors.Is(err, context.Canceled) {
				f.mu.Lock()
				f.decodeCanceled++
				f.mu.Unlock()
			}
			return media.DecodedImage{}, err
		}
	}

	c := color.NRGBA{R: 180, G: 70, B: 40, A: 255}
	if distinctIdle && opts.PreferEmbeddedThumb {
		c = color.NRGBA{R: 20, G: 220, B: 40, A: 255}
	}
	img := image.NewNRGBA(image.Rect(0, 0, 120, 80))
	for y := range 80 {
		for x := range 120 {
			img.SetNRGBA(x, y, c)
		}
	}
	return media.DecodedImage{Image: img, HasAlpha: false}, nil
}

func (f *fakeMediaBackend) Encode(img image.Image, opts media.EncodeOptions) ([]byte, error) {
	var buf bytes.Buffer
	switch opts.Format {
	case media.FormatPNG:
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		return buf.Bytes(), nil
	default:
		if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}); err != nil {
			return nil, err
		}
		return buf.Bytes(), nil
	}
}

func writeDummyPhoto(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		t.Fatalf("MkdirAll %s: %v", path, err)
	}
	if err := os.WriteFile(path, []byte("fake-image-"+filepath.Base(path)), 0o600); err != nil {
		t.Fatalf("WriteFile %s: %v", path, err)
	}
}

func writeDummyPhotoWithTime(t *testing.T, path string, modTime time.Time) {
	t.Helper()
	writeDummyPhoto(t, path)
	if err := os.Chtimes(path, modTime, modTime); err != nil {
		t.Fatalf("Chtimes %s: %v", path, err)
	}
}

func countThumbFiles(t *testing.T, thumbsDir string) int {
	t.Helper()
	count := 0
	err := filepath.WalkDir(thumbsDir, func(_ string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !d.IsDir() && !strings.HasPrefix(d.Name(), ".tmp-") {
			count++
		}
		return nil
	})
	if err != nil {
		t.Fatalf("WalkDir thumbs: %v", err)
	}
	return count
}

func TestStreamingScanEmitsBatchesNewestFirst(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(&fakeMediaBackend{}),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Stream")
	baseTime := time.Date(2026, 1, 1, 10, 0, 0, 0, time.UTC)
	for i := 1; i <= 5; i++ {
		writeDummyPhotoWithTime(
			t,
			filepath.Join(rootDir, "p"+strconv.Itoa(i)+".jpg"),
			baseTime.Add(time.Duration(i)*time.Hour),
		)
	}
	root, err := sess.AddRoot(ctx, rootDir, "Stream")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	var batches []library.ScanBatch
	report, err := sess.Scan(ctx, library.NewMediaProber(&fakeMediaBackend{}), library.ScanOptions{
		RootIDs:   []int64{root.ID},
		Workers:   1,
		BatchSize: 2,
		OnBatch: func(b library.ScanBatch) {
			batches = append(batches, b)
		},
	})
	if err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if report.NewAssets != 5 {
		t.Fatalf("expected 5 new assets, got %+v", report)
	}

	var streamedNames []string
	var lastScanned int
	for _, b := range batches {
		if b.Total != 5 {
			t.Fatalf("expected Total=5, got %d", b.Total)
		}
		if b.Scanned < lastScanned {
			t.Fatalf("expected monotonic Scanned progress, got %d < %d", b.Scanned, lastScanned)
		}
		lastScanned = b.Scanned
		for _, a := range b.Assets {
			streamedNames = append(streamedNames, a.Filename)
		}
	}
	if lastScanned != 5 {
		t.Fatalf("expected final Scanned=5, got %d", lastScanned)
	}
	if len(batches) < 3 {
		t.Fatalf("expected multiple streaming batches with BatchSize=2, got %d", len(batches))
	}
	// With Workers=1 and mtime DESC sorting, newest p5 streams first and oldest p1 last.
	wantOrder := []string{"p5.jpg", "p4.jpg", "p3.jpg", "p2.jpg", "p1.jpg"}
	if strings.Join(streamedNames, ",") != strings.Join(wantOrder, ",") {
		t.Fatalf("expected newest-first stream order %v, got %v", wantOrder, streamedNames)
	}
}

func TestRemoveRootCancelsScanDuringProbe(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	probeStarted := make(chan struct{})
	var once sync.Once
	backend := &fakeMediaBackend{
		onRead: func(rCtx context.Context, _ string) error {
			once.Do(func() { close(probeStarted) })
			<-rCtx.Done()
			return rCtx.Err()
		},
	}

	var mu sync.Mutex
	var summaries []library.ScanSummary
	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(backend),
		library.WithSessionHooks(library.SessionHooks{
			OnScanCompleted: func(s library.ScanSummary) {
				mu.Lock()
				summaries = append(summaries, s)
				mu.Unlock()
			},
		}),
	)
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
	writeDummyPhoto(t, filepath.Join(rootDir, "one.jpg"))
	root, err := sess.AddRoot(ctx, rootDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-probeStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for probe to start")
	}

	if st := sess.ScanState(); !st.Active {
		t.Fatal("expected ScanState.Active == true while probing")
	}

	if err := sess.RemoveRoot(ctx, root.ID); err != nil {
		t.Fatalf("RemoveRoot: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	if st := sess.ScanState(); st.Active {
		t.Fatalf("expected ScanState.Active == false after RemoveRoot, got %+v", st)
	}
	roots, err := sess.ListRoots(ctx)
	if err != nil || len(roots) != 0 {
		t.Fatalf("expected 0 roots remaining, got %d err=%v", len(roots), err)
	}
	assets, err := sess.Store.Queries().ListAssets(ctx)
	if err != nil || len(assets) != 0 {
		t.Fatalf("expected 0 assets remaining, got %d err=%v", len(assets), err)
	}

	backend.mu.Lock()
	canceledCount := backend.readCanceled
	backend.mu.Unlock()
	if canceledCount == 0 {
		t.Fatal("expected ReadMetadata context to be canceled")
	}

	mu.Lock()
	defer mu.Unlock()
	if len(summaries) != 1 || !summaries[0].Canceled || len(summaries[0].Errors) != 0 {
		t.Fatalf("expected 1 clean canceled summary, got %+v", summaries)
	}
}

func TestRemoveRootDuringScanAllExcludesRemovedAndFinishesUnaffectedInSameRun(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	root1Dir := filepath.Join(t.TempDir(), "Root1")
	root2Dir := filepath.Join(t.TempDir(), "Root2")
	writeDummyPhoto(t, filepath.Join(root1Dir, "r1.jpg"))
	writeDummyPhoto(t, filepath.Join(root2Dir, "r2a.jpg"))
	writeDummyPhoto(t, filepath.Join(root2Dir, "r2b.jpg"))

	canonRoot1, err := filepath.EvalSymlinks(root1Dir)
	if err != nil {
		t.Fatalf("EvalSymlinks: %v", err)
	}

	r1Blocked := make(chan struct{})
	var once sync.Once
	backend := &fakeMediaBackend{
		onRead: func(rCtx context.Context, path string) error {
			if strings.HasPrefix(path, canonRoot1) {
				once.Do(func() { close(r1Blocked) })
				<-rCtx.Done()
				return rCtx.Err()
			}
			return nil
		},
	}

	var mu sync.Mutex
	var summaries []library.ScanSummary
	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(backend),
		library.WithSessionHooks(library.SessionHooks{
			OnScanCompleted: func(s library.ScanSummary) {
				mu.Lock()
				summaries = append(summaries, s)
				mu.Unlock()
			},
		}),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	root1, err := sess.AddRoot(ctx, root1Dir, "Root1")
	if err != nil {
		t.Fatalf("AddRoot 1: %v", err)
	}
	root2, err := sess.AddRoot(ctx, root2Dir, "Root2")
	if err != nil {
		t.Fatalf("AddRoot 2: %v", err)
	}

	if err := sess.EnqueueScan(nil); err != nil {
		t.Fatalf("EnqueueScan all: %v", err)
	}

	select {
	case <-r1Blocked:
	case <-ctx.Done():
		t.Fatal("timed out waiting for root1 probe")
	}

	if err := sess.RemoveRoot(ctx, root1.ID); err != nil {
		t.Fatalf("RemoveRoot 1: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	roots, err := sess.ListRoots(ctx)
	if err != nil || len(roots) != 1 || roots[0].ID != root2.ID {
		t.Fatalf("expected only root2 remaining, got %+v err=%v", roots, err)
	}
	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root2.ID)
	if err != nil || len(assets) != 2 {
		t.Fatalf("expected 2 indexed assets for root2, got %d err=%v", len(assets), err)
	}
	for _, a := range assets {
		if a.Thumbhash == "" {
			t.Fatalf("expected thumbhash populated for unaffected root2 asset %s", a.Filename)
		}
	}

	mu.Lock()
	defer mu.Unlock()
	if len(summaries) != 1 || summaries[0].Canceled || summaries[0].NewAssets != 2 {
		t.Fatalf("expected single completed summary (S1 dynamic exclusion without restart), got %+v", summaries)
	}
}

func TestRemoveRootDuringThumbPrewarmDiscardsFFIAndCleansAsync(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Photo 1 finishes prewarming so a thumb file exists on disk; photo 2 blocks
	// inside Decode ignoring ctx (simulating non-interruptible ImageIO FFI) until
	// releaseFFI is closed AFTER RemoveRoot has already returned.
	var mu sync.Mutex
	decodes := 0
	ffiStarted := make(chan struct{})
	releaseFFI := make(chan struct{})
	var once sync.Once

	backend := &fakeMediaBackend{
		onDecode: func(_ context.Context, _ string) error {
			mu.Lock()
			decodes++
			n := decodes
			mu.Unlock()
			if n <= 1 {
				return nil
			}
			once.Do(func() { close(ffiStarted) })
			<-releaseFFI
			return nil
		},
	}

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Batch")
	for i := 1; i <= 6; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "img_"+strconv.Itoa(i)+".jpg"))
	}
	root, err := sess.AddRoot(ctx, rootDir, "Batch")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-ffiStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for FFI decode to start")
	}

	// RemoveRoot must return immediately without blocking on releaseFFI.
	removeDone := make(chan error, 1)
	go func() {
		removeDone <- sess.RemoveRoot(ctx, root.ID)
	}()

	select {
	case err := <-removeDone:
		if err != nil {
			t.Fatalf("RemoveRoot: %v", err)
		}
	case <-time.After(2 * time.Second):
		close(releaseFFI)
		t.Fatal("RemoveRoot blocked on in-flight non-interruptible FFI decode")
	}

	if st := sess.PrewarmState(); st.Active {
		t.Fatalf("expected PrewarmState.Active == false immediately after RemoveRoot, got %+v", st)
	}

	// Unblock FFI decode after RemoveRoot returned; its output must be discarded
	// and async orphan cleanup must remove earlier cached thumbs.
	close(releaseFFI)
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	if thumbs := countThumbFiles(t, sess.ThumbsDir); thumbs != 0 {
		t.Fatalf("expected 0 cached thumbs after async orphan cleanup, got %d", thumbs)
	}
}

func TestRemoveRootThenAddNewRootReusesIDCleanly(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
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
	dir1 := filepath.Join(t.TempDir(), "First")
	writeDummyPhoto(t, filepath.Join(dir1, "a.jpg"))
	r1, err := sess.AddRoot(ctx, dir1, "First")
	if err != nil {
		t.Fatalf("AddRoot 1: %v", err)
	}
	if err := sess.EnqueueScan([]int64{r1.ID}); err != nil {
		t.Fatalf("EnqueueScan 1: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 1: %v", err)
	}

	if err := sess.RemoveRoot(ctx, r1.ID); err != nil {
		t.Fatalf("RemoveRoot 1: %v", err)
	}

	dir2 := filepath.Join(t.TempDir(), "Second")
	writeDummyPhoto(t, filepath.Join(dir2, "b.jpg"))
	r2, err := sess.AddRoot(ctx, dir2, "Second")
	if err != nil {
		t.Fatalf("AddRoot 2: %v", err)
	}
	if err := sess.EnqueueScan([]int64{r2.ID}); err != nil {
		t.Fatalf("EnqueueScan 2: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2: %v", err)
	}

	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, r2.ID)
	if err != nil || len(assets) != 1 || assets[0].Thumbhash == "" {
		t.Fatalf("expected reused root ID to index and prewarm cleanly, got %+v err=%v", assets, err)
	}
}

func TestRescanDuringPrewarmRunsWithoutHeadOfLineBlocking(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	decodeStarted := make(chan struct{})
	releaseDecode := make(chan struct{})
	var once sync.Once

	backend := &fakeMediaBackend{
		onDecode: func(dCtx context.Context, _ string) error {
			once.Do(func() { close(decodeStarted) })
			select {
			case <-releaseDecode:
				return nil
			case <-dCtx.Done():
				return dCtx.Err()
			}
		},
	}

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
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
	writeDummyPhoto(t, filepath.Join(rootDir, "first.jpg"))
	root, err := sess.AddRoot(ctx, rootDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan 1: %v", err)
	}

	select {
	case <-decodeStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for prewarm decode")
	}

	if st := sess.PrewarmState(); !st.Active {
		t.Fatal("expected PrewarmState.Active == true while prewarm blocked")
	}
	if err := sess.WaitScanIdle(ctx); err != nil {
		t.Fatalf("WaitScanIdle 1: %v", err)
	}

	// Add a second photo and trigger rescan while prewarm is still blocked.
	writeDummyPhoto(t, filepath.Join(rootDir, "second.jpg"))
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan 2 during prewarm: %v", err)
	}
	if err := sess.WaitScanIdle(ctx); err != nil {
		t.Fatalf("WaitScanIdle 2 during prewarm: %v", err)
	}

	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) != 2 {
		t.Fatalf("expected rescan to index second.jpg without waiting for prewarm, got %d err=%v", len(assets), err)
	}

	close(releaseDecode)
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}
}

func TestAutoPrewarmBudgetManualPrewarmAndCancel(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(&fakeMediaBackend{}),
		library.WithAutoPrewarmBudget(3),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Budgeted")
	base := time.Date(2026, 2, 1, 10, 0, 0, 0, time.UTC)
	for i := 1; i <= 5; i++ {
		writeDummyPhotoWithTime(
			t,
			filepath.Join(rootDir, "p"+strconv.Itoa(i)+".jpg"),
			base.Add(time.Duration(i)*time.Minute),
		)
	}
	root, err := sess.AddRoot(ctx, rootDir, "Budgeted")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle after scan: %v", err)
	}

	if thumbs := countThumbFiles(t, sess.ThumbsDir); thumbs != 3 {
		t.Fatalf("expected 3 auto-prewarmed thumbs with budget=3, got %d", thumbs)
	}

	if err := sess.PrewarmRootThumbs(ctx, root.ID); err != nil {
		t.Fatalf("PrewarmRootThumbs: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle after manual prewarm: %v", err)
	}
	if thumbs := countThumbFiles(t, sess.ThumbsDir); thumbs != 5 {
		t.Fatalf("expected all 5 thumbs after PrewarmRootThumbs, got %d", thumbs)
	}

	// Test CancelPrewarm stops queued low-priority items.
	if err := sess.PurgeThumbCache(ctx); err != nil {
		t.Fatalf("PurgeThumbCache: %v", err)
	}
	if _, err := sess.Store.DB().ExecContext(ctx, `UPDATE assets SET thumbhash = ''`); err != nil {
		t.Fatalf("clear thumbhashes: %v", err)
	}
	if err := sess.PrewarmRootThumbs(ctx, root.ID); err != nil {
		t.Fatalf("PrewarmRootThumbs 2: %v", err)
	}
	sess.CancelPrewarm()
	if st := sess.PrewarmState(); st.Active {
		t.Fatalf("expected PrewarmState.Active == false after CancelPrewarm, got %+v", st)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle after CancelPrewarm: %v", err)
	}
}

func TestHighPriorityEnsureGridThumbPromotesAndDeduplicates(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Block the first decode so the remaining items sit in lowQueue while we call
	// EnsureGridThumb for one of them, verifying singleflight deduplication.
	gate := make(chan struct{})
	firstStarted := make(chan struct{})
	var once sync.Once
	backend := &fakeMediaBackend{
		onDecode: func(dCtx context.Context, _ string) error {
			firstHit := false
			once.Do(func() {
				firstHit = true
				close(firstStarted)
			})
			if firstHit {
				select {
				case <-gate:
					return nil
				case <-dCtx.Done():
					return dCtx.Err()
				}
			}
			return nil
		},
	}

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Singleflight")
	for i := 1; i <= 12; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "img_"+strconv.Itoa(i)+".jpg"))
	}
	root, err := sess.AddRoot(ctx, rootDir, "Singleflight")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) != 12 {
		t.Fatalf("ListAssetsByRoot: %d err=%v", len(assets), err)
	}

	if err := sess.PrewarmRootThumbs(ctx, root.ID); err != nil {
		t.Fatalf("PrewarmRootThumbs: %v", err)
	}
	select {
	case <-firstStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for first decode")
	}

	target := assets[len(assets)-1]
	targetPath := filepath.Join(root.AbsPath, filepath.FromSlash(target.RelPath))
	resCh := make(chan error, 1)
	go func() {
		_, err := sess.EnsureGridThumb(ctx, library.ThumbRequest{
			RootID:     root.ID,
			AssetID:    target.ID,
			SourcePath: targetPath,
			UUID:       target.Uuid,
			Rev:        target.Rev,
			Variant:    "grid",
		})
		resCh <- err
	}()

	close(gate)
	if err := <-resCh; err != nil {
		t.Fatalf("EnsureGridThumb: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	backend.mu.Lock()
	targetCount := 0
	for _, p := range backend.decodePaths {
		if p == targetPath {
			targetCount++
		}
	}
	backend.mu.Unlock()
	if targetCount != 1 {
		t.Fatalf("expected target decoded once via singleflight+promotion, got %d", targetCount)
	}
}

func TestPrewarmStopsAtCapBrakeWhileOnDemandStillWorks(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	backend := &fakeMediaBackend{}
	appDir := filepath.Join(t.TempDir(), "app")
	// Tiny cap (500 bytes, smaller than one 120x80 JPEG) triggers the 90% prewarm brake immediately after the first batch.
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(backend),
		library.WithThumbCapBytes(500),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "CapBrake")
	for i := 1; i <= 20; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "c_"+strconv.Itoa(i)+".jpg"))
	}
	root, err := sess.AddRoot(ctx, rootDir, "CapBrake")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}

	if err := sess.PrewarmRootThumbs(ctx, root.ID); err != nil {
		t.Fatalf("PrewarmRootThumbs: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	backend.mu.Lock()
	prewarmDecodes := len(backend.decodePaths)
	backend.mu.Unlock()
	if prewarmDecodes >= 20 {
		t.Fatalf("expected prewarm quota brake to stop early before 20 decodes, got %d", prewarmDecodes)
	}

	// Explicit high-priority EnsureGridThumb must still work despite low-priority brake.
	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) == 0 {
		t.Fatalf("ListAssetsByRoot: %v", err)
	}
	last := assets[len(assets)-1]
	res, err := sess.EnsureGridThumb(ctx, library.ThumbRequest{
		RootID:     root.ID,
		AssetID:    last.ID,
		SourcePath: filepath.Join(root.AbsPath, filepath.FromSlash(last.RelPath)),
		UUID:       last.Uuid,
		Rev:        last.Rev,
		Variant:    "grid",
	})
	if err != nil || res.Path == "" {
		t.Fatalf("expected on-demand EnsureGridThumb to succeed past prewarm cap brake, res=%+v err=%v", res, err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2: %v", err)
	}
}

func TestRelocateRootInvalidatesOldScanAndMediaGeneration(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	oldDir := filepath.Join(t.TempDir(), "Old")
	newDir := filepath.Join(t.TempDir(), "New")
	writeDummyPhoto(t, filepath.Join(oldDir, "old.jpg"))
	writeDummyPhoto(t, filepath.Join(newDir, "new.jpg"))
	canonOld, err := filepath.EvalSymlinks(oldDir)
	if err != nil {
		t.Fatalf("EvalSymlinks: %v", err)
	}

	oldStarted := make(chan struct{})
	var once sync.Once
	backend := &fakeMediaBackend{
		onRead: func(rCtx context.Context, path string) error {
			if strings.HasPrefix(path, canonOld) {
				once.Do(func() { close(oldStarted) })
				<-rCtx.Done()
				return rCtx.Err()
			}
			return nil
		},
	}

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	root, err := sess.AddRoot(ctx, oldDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-oldStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for old root probe")
	}

	updated, err := sess.RelocateRoot(ctx, root.ID, newDir)
	if err != nil {
		t.Fatalf("RelocateRoot: %v", err)
	}
	canonNew, err := filepath.EvalSymlinks(newDir)
	if err != nil {
		t.Fatalf("EvalSymlinks newDir: %v", err)
	}
	if updated.AbsPath != canonNew {
		t.Fatalf("expected updated AbsPath %q, got %q", canonNew, updated.AbsPath)
	}

	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan relocated: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) != 1 || assets[0].Filename != "new.jpg" {
		t.Fatalf("expected relocated asset new.jpg, got %+v err=%v", assets, err)
	}
}

func TestSwitchLibraryPreservesWorkAndReusesSession(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	started := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once
	backend := &fakeMediaBackend{
		onRead: func(rCtx context.Context, _ string) error {
			once.Do(func() { close(started) })
			select {
			case <-release:
				return nil
			case <-rCtx.Done():
				return rCtx.Err()
			}
		},
	}

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sessA := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "PhotosA")
	writeDummyPhoto(t, filepath.Join(rootDir, "a.jpg"))
	rootA, err := sessA.AddRoot(ctx, rootDir, "PhotosA")
	if err != nil {
		t.Fatalf("AddRoot A: %v", err)
	}
	if err := sessA.EnqueueScan([]int64{rootA.ID}); err != nil {
		t.Fatalf("EnqueueScan A: %v", err)
	}

	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("timed out waiting for library A scan")
	}

	dirB := filepath.Join(t.TempDir(), "LibB")
	sessB, err := mgr.CreateLibrary(ctx, dirB, "LibB")
	if err != nil {
		t.Fatalf("CreateLibrary B: %v", err)
	}
	if mgr.ActiveSession() != sessB {
		t.Fatal("expected active session to be B")
	}
	if sessA.IsClosed() || !sessA.ScanState().Active {
		t.Fatal("expected library A scan to continue while retiring")
	}

	reusedA, err := mgr.SwitchLibrary(ctx, sessA.Dir)
	if err != nil {
		t.Fatalf("SwitchLibrary back to A: %v", err)
	}
	if reusedA != sessA {
		t.Fatal("expected switching back to retiring library A to reuse existing session")
	}
	if !reusedA.ScanState().Active {
		t.Fatal("expected reused session A to preserve active scan state")
	}

	close(release)
	if err := sessA.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle A: %v", err)
	}
	assets, err := sessA.Store.Queries().ListAssets(ctx)
	if err != nil || len(assets) != 1 {
		t.Fatalf("expected 1 indexed asset on A, got %d err=%v", len(assets), err)
	}
}

func TestManagerCloseCancelsPromptly(t *testing.T) {
	ctx := context.Background()
	started := make(chan struct{})
	var once sync.Once
	backend := &fakeMediaBackend{
		onRead: func(rCtx context.Context, _ string) error {
			once.Do(func() { close(started) })
			<-rCtx.Done()
			return rCtx.Err()
		},
	}

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	writeDummyPhoto(t, filepath.Join(rootDir, "p.jpg"))
	root, err := sess.AddRoot(ctx, rootDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for scan start")
	}

	closeCtx, closeCancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer closeCancel()
	if err := mgr.Close(closeCtx); err != nil {
		t.Fatalf("expected Manager.Close to cancel indexing and close promptly: %v", err)
	}
	if !sess.IsClosed() {
		t.Fatal("expected session closed after Manager.Close")
	}
}

func TestIdleThumbhashBackfillBeyondPrewarmBudgetAndCapBrake(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Part A: Budget=2 prewarms 2 grid thumbs; idle tier backfills ThumbHash for all 6.
	backendA := &fakeMediaBackend{}
	var hashMu sync.Mutex
	emittedHashes := make(map[int64]string)

	mgrA, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "appA"),
		library.WithMediaBackend(backendA),
		library.WithAutoPrewarmBudget(2),
		library.WithSessionHooks(library.SessionHooks{
			OnThumbhashesUpdated: func(ev library.ThumbhashBatchEvent) {
				hashMu.Lock()
				for _, u := range ev.Updates {
					emittedHashes[u.AssetID] = u.Thumbhash
				}
				hashMu.Unlock()
			},
		}),
	)
	if err != nil {
		t.Fatalf("NewManager A: %v", err)
	}
	defer func() {
		if err := mgrA.Close(ctx); err != nil {
			t.Errorf("Manager.Close A: %v", err)
		}
	}()

	sessA := mgrA.ActiveSession()
	rootDirA := filepath.Join(t.TempDir(), "BudgetBackfill")
	base := time.Date(2026, 3, 1, 10, 0, 0, 0, time.UTC)
	for i := 1; i <= 6; i++ {
		writeDummyPhotoWithTime(
			t,
			filepath.Join(rootDirA, "img_"+strconv.Itoa(i)+".jpg"),
			base.Add(time.Duration(i)*time.Minute),
		)
	}
	rootA, err := sessA.AddRoot(ctx, rootDirA, "BudgetBackfill")
	if err != nil {
		t.Fatalf("AddRoot A: %v", err)
	}
	if err := sessA.EnqueueScan([]int64{rootA.ID}); err != nil {
		t.Fatalf("EnqueueScan A: %v", err)
	}
	if err := sessA.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle A: %v", err)
	}

	if thumbs := countThumbFiles(t, sessA.ThumbsDir); thumbs != 2 {
		t.Fatalf("expected only 2 cached grid thumbs on disk, got %d", thumbs)
	}
	if st := sessA.PrewarmState(); st.Active {
		t.Fatalf("expected PrewarmState.Active == false, got %+v", st)
	}

	assetsA, err := sessA.Store.Queries().ListAssetsByRoot(ctx, rootA.ID)
	if err != nil || len(assetsA) != 6 {
		t.Fatalf("ListAssetsByRoot A: %d err=%v", len(assetsA), err)
	}
	hashMu.Lock()
	for _, a := range assetsA {
		if a.Thumbhash == "" {
			t.Fatalf("expected non-empty Thumbhash in SQLite for %s", a.Filename)
		}
		if emittedHashes[a.ID] != a.Thumbhash {
			t.Fatalf("expected OnThumbhashesUpdated to emit hash for asset %d (%q), got %q", a.ID, a.Thumbhash, emittedHashes[a.ID])
		}
	}
	hashMu.Unlock()

	backendA.mu.Lock()
	var gridCount, idleCount int
	for _, o := range backendA.decodeOpts {
		if o.PreferEmbeddedThumb && o.MaxEdge == media.ThumbHashMaxEdge {
			idleCount++
		} else if !o.PreferEmbeddedThumb && o.MaxEdge == media.GridThumbMaxEdge {
			gridCount++
		}
	}
	backendA.mu.Unlock()
	if gridCount != 2 || idleCount != 4 {
		t.Fatalf("expected 2 grid decodes and 4 idle thumbhash decodes, got grid=%d idle=%d", gridCount, idleCount)
	}

	// Part B: 90% disk cap brake stops prioLow after budget=1 exceeds 500B, yet idle backfill finishes all 6.
	backendB := &fakeMediaBackend{}
	mgrB, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "appB"),
		library.WithMediaBackend(backendB),
		library.WithThumbCapBytes(500),
		library.WithAutoPrewarmBudget(1),
	)
	if err != nil {
		t.Fatalf("NewManager B: %v", err)
	}
	defer func() {
		if err := mgrB.Close(ctx); err != nil {
			t.Errorf("Manager.Close B: %v", err)
		}
	}()

	sessB := mgrB.ActiveSession()
	rootDirB := filepath.Join(t.TempDir(), "CapBrakeBackfill")
	for i := 1; i <= 6; i++ {
		writeDummyPhotoWithTime(
			t,
			filepath.Join(rootDirB, "cap_"+strconv.Itoa(i)+".jpg"),
			base.Add(time.Duration(i)*time.Minute),
		)
	}
	rootB, err := sessB.AddRoot(ctx, rootDirB, "CapBrakeBackfill")
	if err != nil {
		t.Fatalf("AddRoot B: %v", err)
	}
	if err := sessB.EnqueueScan([]int64{rootB.ID}); err != nil {
		t.Fatalf("EnqueueScan B: %v", err)
	}
	if err := sessB.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle B: %v", err)
	}

	if thumbs := countThumbFiles(t, sessB.ThumbsDir); thumbs > 1 {
		t.Fatalf("expected at most 1 grid thumb on disk under 500B cap, got %d", thumbs)
	}
	backendB.mu.Lock()
	var gridB, idleB int
	for _, o := range backendB.decodeOpts {
		if o.PreferEmbeddedThumb && o.MaxEdge == media.ThumbHashMaxEdge {
			idleB++
		} else if !o.PreferEmbeddedThumb && o.MaxEdge == media.GridThumbMaxEdge {
			gridB++
		}
	}
	backendB.mu.Unlock()
	if gridB != 1 || idleB != 5 {
		t.Fatalf("expected 1 grid decode and 5 idle decodes under budget=1 & cap=500B, got grid=%d idle=%d", gridB, idleB)
	}
	assetsB, err := sessB.Store.Queries().ListAssetsByRoot(ctx, rootB.ID)
	if err != nil || len(assetsB) != 6 {
		t.Fatalf("ListAssetsByRoot B: %d err=%v", len(assetsB), err)
	}
	for _, a := range assetsB {
		if a.Thumbhash == "" {
			t.Fatalf("expected idle backfill to populate Thumbhash past disk cap brake for %s", a.Filename)
		}
	}
}

func TestHighPriorityPreemptsIdleThumbhashBackfillAndSupersedes(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	idleGate := make(chan struct{})
	firstIdleStarted := make(chan string, 6)
	backend := &fakeMediaBackend{
		distinctIdleColor: true,
		onDecodeOpts: func(_ context.Context, path string, opts media.DecodeOptions) error {
			if opts.PreferEmbeddedThumb {
				firstIdleStarted <- path
				<-idleGate
			}
			return nil
		},
	}

	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Preempt")
	base := time.Date(2026, 4, 1, 10, 0, 0, 0, time.UTC)
	for i := 1; i <= 6; i++ {
		writeDummyPhotoWithTime(
			t,
			filepath.Join(rootDir, "p_"+strconv.Itoa(i)+".jpg"),
			base.Add(time.Duration(i)*time.Minute),
		)
	}
	root, err := sess.AddRoot(ctx, rootDir, "Preempt")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	var firstIdlePath string
	select {
	case firstIdlePath = <-firstIdleStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for idle decode to start")
	}

	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) != 6 {
		t.Fatalf("ListAssetsByRoot: %d err=%v", len(assets), err)
	}

	// Oldest asset sits unstarted in idleQueue (since maxIdleWorkers <= 2 and 6 assets are queued).
	unstartedTarget := assets[len(assets)-1]
	unstartedPath := filepath.Join(root.AbsPath, filepath.FromSlash(unstartedTarget.RelPath))
	if unstartedPath == firstIdlePath {
		t.Fatalf("expected oldest asset %s not to be the first started idle asset", unstartedPath)
	}

	// 1. High-priority request runs immediately while idle workers are blocked, and supersedes unstarted idle job.
	resUnstarted, err := sess.EnsureGridThumb(ctx, library.ThumbRequest{
		RootID:     root.ID,
		AssetID:    unstartedTarget.ID,
		SourcePath: unstartedPath,
		UUID:       unstartedTarget.Uuid,
		Rev:        unstartedTarget.Rev,
		Variant:    "grid",
	})
	if err != nil || resUnstarted.Thumbhash == "" {
		t.Fatalf("EnsureGridThumb unstarted failed: res=%+v err=%v", resUnstarted, err)
	}

	// 2. High-priority request for the currently blocked in-flight idle asset also finishes before idleGate opens.
	var inFlightTarget = assets[0]
	for _, a := range assets {
		if filepath.Join(root.AbsPath, filepath.FromSlash(a.RelPath)) == firstIdlePath {
			inFlightTarget = a
			break
		}
	}
	resInFlight, err := sess.EnsureGridThumb(ctx, library.ThumbRequest{
		RootID:     root.ID,
		AssetID:    inFlightTarget.ID,
		SourcePath: firstIdlePath,
		UUID:       inFlightTarget.Uuid,
		Rev:        inFlightTarget.Rev,
		Variant:    "grid",
	})
	if err != nil || resInFlight.Thumbhash == "" {
		t.Fatalf("EnsureGridThumb inFlight failed: res=%+v err=%v", resInFlight, err)
	}

	// Unblock idle workers and wait for all work to drain.
	close(idleGate)
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	// Unstarted target was superseded and decoded exactly once (as grid).
	backend.mu.Lock()
	unstartedDecodes := 0
	for _, p := range backend.decodePaths {
		if p == unstartedPath {
			unstartedDecodes++
		}
	}
	backend.mu.Unlock()
	if unstartedDecodes != 1 {
		t.Fatalf("expected superseded idle asset to be decoded once, got %d", unstartedDecodes)
	}

	// Authoritative grid Thumbhash for inFlightTarget must not be overwritten by idle output.
	gotInFlight, err := sess.Store.Queries().GetAssetByID(ctx, inFlightTarget.ID)
	if err != nil {
		t.Fatalf("GetAssetByID: %v", err)
	}
	if gotInFlight.Thumbhash != resInFlight.Thumbhash {
		t.Fatalf("expected authoritative grid thumbhash %q preserved, got %q", resInFlight.Thumbhash, gotInFlight.Thumbhash)
	}
}

func TestReopenLibraryResumesMissingThumbhashBackfill(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	backend1 := &fakeMediaBackend{}
	mgr1, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend1), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 1: %v", err)
	}

	sess1 := mgr1.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Resume")
	for i := 1; i <= 4; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "r_"+strconv.Itoa(i)+".jpg"))
	}
	root, err := sess1.AddRoot(ctx, rootDir, "Resume")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	// Direct Scan leaves thumbhash empty without triggering scanQueue post-scan backfill.
	if _, err := sess1.Scan(ctx, library.NewMediaProber(backend1), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if err := mgr1.Close(ctx); err != nil {
		t.Fatalf("Manager.Close 1: %v", err)
	}

	backend2 := &fakeMediaBackend{}
	mgr2, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend2), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 2: %v", err)
	}
	defer func() {
		if err := mgr2.Close(ctx); err != nil {
			t.Errorf("Manager.Close 2: %v", err)
		}
	}()

	sess2 := mgr2.ActiveSession()
	if err := sess2.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2: %v", err)
	}

	if thumbs := countThumbFiles(t, sess2.ThumbsDir); thumbs != 0 {
		t.Fatalf("expected 0 cached grid thumbs from reopen backfill, got %d", thumbs)
	}
	assets, err := sess2.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) != 4 {
		t.Fatalf("ListAssetsByRoot 2: %d err=%v", len(assets), err)
	}
	for _, a := range assets {
		if a.Thumbhash == "" {
			t.Fatalf("expected reopened library to backfill Thumbhash for %s", a.Filename)
		}
	}
}

func TestRemoveRootCancelsIdleThumbhashBackfill(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	ffiStarted := make(chan struct{})
	releaseFFI := make(chan struct{})
	var once sync.Once

	backend := &fakeMediaBackend{
		onDecodeOpts: func(_ context.Context, _ string, opts media.DecodeOptions) error {
			if opts.PreferEmbeddedThumb {
				once.Do(func() { close(ffiStarted) })
				<-releaseFFI
			}
			return nil
		},
	}

	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "CancelIdle")
	for i := 1; i <= 4; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "c_"+strconv.Itoa(i)+".jpg"))
	}
	root, err := sess.AddRoot(ctx, rootDir, "CancelIdle")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-ffiStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for idle FFI decode to start")
	}

	removeDone := make(chan error, 1)
	go func() {
		removeDone <- sess.RemoveRoot(ctx, root.ID)
	}()

	select {
	case err := <-removeDone:
		if err != nil {
			t.Fatalf("RemoveRoot: %v", err)
		}
	case <-time.After(2 * time.Second):
		close(releaseFFI)
		t.Fatal("RemoveRoot blocked on in-flight idle decode")
	}

	close(releaseFFI)
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}
	if thumbs := countThumbFiles(t, sess.ThumbsDir); thumbs != 0 {
		t.Fatalf("expected 0 cached thumbs after RemoveRoot, got %d", thumbs)
	}
}

func TestReopenLibraryResumesInterruptedInitialScanAndPrewarm(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	mgr1, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(&fakeMediaBackend{}),
		library.WithAutoPrewarmBudget(2),
	)
	if err != nil {
		t.Fatalf("NewManager 1: %v", err)
	}

	sess1 := mgr1.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "InterruptedScan")
	base := time.Date(2026, 5, 1, 10, 0, 0, 0, time.UTC)
	for i := 1; i <= 4; i++ {
		writeDummyPhotoWithTime(
			t,
			filepath.Join(rootDir, "s_"+strconv.Itoa(i)+".jpg"),
			base.Add(time.Duration(i)*time.Minute),
		)
	}
	root, err := sess1.AddRoot(ctx, rootDir, "InterruptedScan")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	scanCtx, cancelScan := context.WithCancel(ctx)
	_, scanErr := sess1.Scan(scanCtx, library.NewMediaProber(&fakeMediaBackend{}), library.ScanOptions{
		RootIDs:   []int64{root.ID},
		Workers:   1,
		BatchSize: 1,
		OnBatch: func(b library.ScanBatch) {
			if b.Scanned >= 2 {
				cancelScan()
			}
		},
	})
	cancelScan()
	if !errors.Is(scanErr, context.Canceled) {
		t.Fatalf("expected canceled partial scan, got %v", scanErr)
	}

	gotRoot, err := sess1.Store.Queries().GetRoot(ctx, root.ID)
	if err != nil || gotRoot.LastScanAt.Valid {
		t.Fatalf("expected last_scan_at NULL after interrupted scan, got %+v err=%v", gotRoot, err)
	}
	if err := mgr1.Close(ctx); err != nil {
		t.Fatalf("Manager.Close 1: %v", err)
	}

	mgr2, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(&fakeMediaBackend{}),
		library.WithAutoPrewarmBudget(2),
	)
	if err != nil {
		t.Fatalf("NewManager 2: %v", err)
	}
	defer func() {
		if err := mgr2.Close(ctx); err != nil {
			t.Errorf("Manager.Close 2: %v", err)
		}
	}()

	sess2 := mgr2.ActiveSession()
	if err := sess2.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2: %v", err)
	}

	gotRoot2, err := sess2.Store.Queries().GetRoot(ctx, root.ID)
	if err != nil || !gotRoot2.LastScanAt.Valid {
		t.Fatalf("expected resumed scan to set last_scan_at, got %+v err=%v", gotRoot2, err)
	}
	assets, err := sess2.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) != 4 {
		t.Fatalf("expected all 4 assets after resumed scan, got %d err=%v", len(assets), err)
	}
	for _, a := range assets {
		if a.Thumbhash == "" {
			t.Fatalf("expected resumed backfill to populate thumbhash for %s", a.Filename)
		}
	}
	if thumbs := countThumbFiles(t, sess2.ThumbsDir); thumbs != 2 {
		t.Fatalf("expected 2 auto-prewarmed grid thumbs after resumed scan, got %d", thumbs)
	}
}

func TestReopenLibraryResumesInterruptedPrewarmWithoutRefillingPurgedCache(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	mgr1, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(&fakeMediaBackend{}),
		library.WithAutoPrewarmBudget(3),
	)
	if err != nil {
		t.Fatalf("NewManager 1: %v", err)
	}

	sess1 := mgr1.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "InterruptedPrewarm")
	base := time.Date(2026, 5, 2, 10, 0, 0, 0, time.UTC)
	for i := 1; i <= 4; i++ {
		writeDummyPhotoWithTime(
			t,
			filepath.Join(rootDir, "p_"+strconv.Itoa(i)+".jpg"),
			base.Add(time.Duration(i)*time.Minute),
		)
	}
	root, err := sess1.AddRoot(ctx, rootDir, "InterruptedPrewarm")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess1.Scan(ctx, library.NewMediaProber(&fakeMediaBackend{}), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets1, err := sess1.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets1) != 4 {
		t.Fatalf("ListAssetsByRoot 1: %d err=%v", len(assets1), err)
	}
	if _, err := sess1.EnsureGridThumb(ctx, library.ThumbRequest{
		RootID:     root.ID,
		AssetID:    assets1[0].ID,
		SourcePath: filepath.Join(root.AbsPath, filepath.FromSlash(assets1[0].RelPath)),
		UUID:       assets1[0].Uuid,
		Rev:        assets1[0].Rev,
		Variant:    "grid",
	}); err != nil {
		t.Fatalf("EnsureGridThumb: %v", err)
	}
	if err := mgr1.Close(ctx); err != nil {
		t.Fatalf("Manager.Close 1: %v", err)
	}

	mgr2, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(&fakeMediaBackend{}),
		library.WithAutoPrewarmBudget(3),
	)
	if err != nil {
		t.Fatalf("NewManager 2: %v", err)
	}
	sess2 := mgr2.ActiveSession()
	if err := sess2.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2: %v", err)
	}
	if thumbs := countThumbFiles(t, sess2.ThumbsDir); thumbs != 3 {
		t.Fatalf("expected 3 resumed grid thumbs on reopen, got %d", thumbs)
	}
	assets2, err := sess2.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets2) != 4 {
		t.Fatalf("ListAssetsByRoot 2: %d err=%v", len(assets2), err)
	}
	for _, a := range assets2 {
		if a.Thumbhash == "" {
			t.Fatalf("expected thumbhash populated on reopen for %s", a.Filename)
		}
	}

	// Manually purging thumbs must NOT cause reopen to re-fill the purged cache.
	if err := sess2.PurgeThumbCache(ctx); err != nil {
		t.Fatalf("PurgeThumbCache: %v", err)
	}
	if err := mgr2.Close(ctx); err != nil {
		t.Fatalf("Manager.Close 2: %v", err)
	}

	mgr3, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(&fakeMediaBackend{}),
		library.WithAutoPrewarmBudget(3),
	)
	if err != nil {
		t.Fatalf("NewManager 3: %v", err)
	}
	defer func() {
		if err := mgr3.Close(ctx); err != nil {
			t.Errorf("Manager.Close 3: %v", err)
		}
	}()
	sess3 := mgr3.ActiveSession()
	if err := sess3.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 3: %v", err)
	}
	if thumbs := countThumbFiles(t, sess3.ThumbsDir); thumbs != 0 {
		t.Fatalf("expected 0 grid thumbs after manual purge + reopen, got %d", thumbs)
	}
}

func TestSwitchLibraryMidScanCompletesPostScanPrewarmAndBackfill(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	started := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once
	backend := &fakeMediaBackend{
		onRead: func(rCtx context.Context, _ string) error {
			once.Do(func() { close(started) })
			select {
			case <-release:
				return nil
			case <-rCtx.Done():
				return rCtx.Err()
			}
		},
	}

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(2),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sessA := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "SwitchMidScan")
	base := time.Date(2026, 5, 3, 10, 0, 0, 0, time.UTC)
	for i := 1; i <= 4; i++ {
		writeDummyPhotoWithTime(
			t,
			filepath.Join(rootDir, "a_"+strconv.Itoa(i)+".jpg"),
			base.Add(time.Duration(i)*time.Minute),
		)
	}
	rootA, err := sessA.AddRoot(ctx, rootDir, "SwitchMidScan")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sessA.EnqueueScan([]int64{rootA.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("timed out waiting for library A scan to start")
	}

	if _, err := mgr.CreateLibrary(ctx, filepath.Join(t.TempDir(), "LibB"), "LibB"); err != nil {
		t.Fatalf("CreateLibrary B: %v", err)
	}
	if sessA.IsClosed() {
		t.Fatal("expected retiring library A to stay open while scanning")
	}

	close(release)
	if err := sessA.WaitClosed(ctx); err != nil {
		t.Fatalf("WaitClosed A: %v", err)
	}

	if thumbs := countThumbFiles(t, sessA.ThumbsDir); thumbs != 2 {
		t.Fatalf("expected retiring library A to complete 2 auto-prewarm grid thumbs before closing, got %d", thumbs)
	}

	reopenedA, err := mgr.SwitchLibrary(ctx, sessA.Dir)
	if err != nil {
		t.Fatalf("SwitchLibrary back to A: %v", err)
	}
	assets, err := reopenedA.Store.Queries().ListAssetsByRoot(ctx, rootA.ID)
	if err != nil || len(assets) != 4 {
		t.Fatalf("expected 4 indexed assets in A, got %d err=%v", len(assets), err)
	}
	for _, a := range assets {
		if a.Thumbhash == "" {
			t.Fatalf("expected retiring library A to complete thumbhash backfill for %s before closing", a.Filename)
		}
	}
}

func TestSwitchBackToRetiringLibraryMidScanResumesCleanly(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	started := make(chan struct{})
	release := make(chan struct{})
	var once sync.Once
	backend := &fakeMediaBackend{
		onRead: func(rCtx context.Context, _ string) error {
			once.Do(func() { close(started) })
			select {
			case <-release:
				return nil
			case <-rCtx.Done():
				return rCtx.Err()
			}
		},
	}

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(2),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sessA := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "SwitchBack")
	for i := 1; i <= 4; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "b_"+strconv.Itoa(i)+".jpg"))
	}
	rootA, err := sessA.AddRoot(ctx, rootDir, "SwitchBack")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sessA.EnqueueScan([]int64{rootA.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("timed out waiting for scan")
	}

	if _, err := mgr.CreateLibrary(ctx, filepath.Join(t.TempDir(), "LibB"), "LibB"); err != nil {
		t.Fatalf("CreateLibrary B: %v", err)
	}
	reusedA, err := mgr.SwitchLibrary(ctx, sessA.Dir)
	if err != nil {
		t.Fatalf("SwitchLibrary back to A: %v", err)
	}
	if reusedA != sessA {
		t.Fatal("expected SwitchLibrary to reuse retiring session A")
	}

	close(release)
	if err := sessA.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle A: %v", err)
	}

	if st := sessA.PrewarmState(); st.Active {
		t.Fatalf("expected PrewarmState.Active == false after completion, got %+v", st)
	}
	if thumbs := countThumbFiles(t, sessA.ThumbsDir); thumbs != 2 {
		t.Fatalf("expected 2 grid thumbs after switch-back completion, got %d", thumbs)
	}
	assets, err := sessA.Store.Queries().ListAssetsByRoot(ctx, rootA.ID)
	if err != nil || len(assets) != 4 {
		t.Fatalf("ListAssetsByRoot: %d err=%v", len(assets), err)
	}
	for _, a := range assets {
		if a.Thumbhash == "" {
			t.Fatalf("expected thumbhash populated for %s", a.Filename)
		}
	}
}

func TestHighPriorityBurstLIFOPreemptsStaleRequestsAndPreservesViewportOrder(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	workerCount := max(2, min(runtime.GOMAXPROCS(0), 6))
	allBlockersStarted := make(chan struct{})
	releaseBlocker0 := make(chan struct{})
	releaseRestBlockers := make(chan struct{})

	var mu sync.Mutex
	blockersEntered := 0
	var nonBlockerOrder []string

	backend := &fakeMediaBackend{
		onDecode: func(dCtx context.Context, path string) error {
			base := filepath.Base(path)
			if strings.HasPrefix(base, "blocker_") {
				mu.Lock()
				blockersEntered++
				if blockersEntered == workerCount {
					close(allBlockersStarted)
				}
				mu.Unlock()
				ch := releaseRestBlockers
				if base == "blocker_0.jpg" {
					ch = releaseBlocker0
				}
				select {
				case <-ch:
					return nil
				case <-dCtx.Done():
					return dCtx.Err()
				}
			}
			mu.Lock()
			nonBlockerOrder = append(nonBlockerOrder, base)
			mu.Unlock()
			return nil
		},
	}

	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "BurstLIFO")
	for i := range workerCount {
		writeDummyPhoto(t, filepath.Join(rootDir, "blocker_"+strconv.Itoa(i)+".jpg"))
	}
	for _, name := range []string{"stale_1.jpg", "stale_2.jpg", "vp_1.jpg", "vp_2.jpg", "vp_3.jpg"} {
		writeDummyPhoto(t, filepath.Join(rootDir, name))
	}
	root, err := sess.AddRoot(ctx, rootDir, "BurstLIFO")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot: %v", err)
	}
	byName := make(map[string]library.ThumbRequest, len(assets))
	for _, a := range assets {
		byName[a.Filename] = library.ThumbRequest{
			RootID:     root.ID,
			AssetID:    a.ID,
			SourcePath: filepath.Join(root.AbsPath, filepath.FromSlash(a.RelPath)),
			UUID:       a.Uuid,
			Rev:        a.Rev,
			Variant:    "grid",
		}
	}

	var wg sync.WaitGroup
	enqueueReq := func(name string) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, reqErr := sess.EnsureGridThumb(ctx, byName[name]); reqErr != nil {
				t.Errorf("EnsureGridThumb %s: %v", name, reqErr)
			}
		}()
	}

	for i := range workerCount {
		enqueueReq("blocker_" + strconv.Itoa(i) + ".jpg")
	}
	select {
	case <-allBlockersStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for all workers to block")
	}

	enqueueReq("stale_1.jpg")
	time.Sleep(2 * time.Millisecond)
	enqueueReq("stale_2.jpg")
	// Separate old and new bursts past highBurstWindow (30ms).
	time.Sleep(50 * time.Millisecond)

	for _, name := range []string{"vp_1.jpg", "vp_2.jpg", "vp_3.jpg"} {
		enqueueReq(name)
		time.Sleep(2 * time.Millisecond)
	}
	time.Sleep(10 * time.Millisecond)

	// Unblock exactly one worker so highQueue pops sequentially in deterministic order.
	close(releaseBlocker0)
	deadline := time.Now().Add(5 * time.Second)
	for {
		mu.Lock()
		n := len(nonBlockerOrder)
		mu.Unlock()
		if n == 5 || time.Now().After(deadline) {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	close(releaseRestBlockers)
	wg.Wait()

	mu.Lock()
	got := slices.Clone(nonBlockerOrder)
	mu.Unlock()
	want := []string{"vp_1.jpg", "vp_2.jpg", "vp_3.jpg", "stale_1.jpg", "stale_2.jpg"}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Fatalf("expected burst-LIFO decode order %v, got %v", want, got)
	}
}

func TestHighPriorityHasReservedWorkerHeadroomDuringPrewarm(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	maxWorkers := max(2, min(runtime.GOMAXPROCS(0), 6))
	reservedHigh := 1
	if maxWorkers >= 4 {
		reservedHigh = 2
	}
	maxBgWorkers := max(1, maxWorkers-reservedHigh)

	bgStarted := make(chan struct{})
	releaseBg := make(chan struct{})
	var mu sync.Mutex
	bgInFlight := 0

	backend := &fakeMediaBackend{
		onDecode: func(dCtx context.Context, path string) error {
			if filepath.Base(path) == "urgent.jpg" {
				return nil
			}
			mu.Lock()
			bgInFlight++
			if bgInFlight == maxBgWorkers {
				close(bgStarted)
			}
			mu.Unlock()
			select {
			case <-releaseBg:
				return nil
			case <-dCtx.Done():
				return dCtx.Err()
			}
		},
	}

	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Headroom")
	for i := 1; i <= 10; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "bg_"+strconv.Itoa(i)+".jpg"))
	}
	writeDummyPhoto(t, filepath.Join(rootDir, "urgent.jpg"))

	root, err := sess.AddRoot(ctx, rootDir, "Headroom")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot: %v", err)
	}
	var urgentReq library.ThumbRequest
	for _, a := range assets {
		if a.Filename == "urgent.jpg" {
			urgentReq = library.ThumbRequest{
				RootID:     root.ID,
				AssetID:    a.ID,
				SourcePath: filepath.Join(root.AbsPath, filepath.FromSlash(a.RelPath)),
				UUID:       a.Uuid,
				Rev:        a.Rev,
				Variant:    "grid",
			}
			break
		}
	}

	if err := sess.PrewarmRootThumbs(ctx, root.ID); err != nil {
		t.Fatalf("PrewarmRootThumbs: %v", err)
	}
	select {
	case <-bgStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for background workers")
	}

	time.Sleep(30 * time.Millisecond)
	mu.Lock()
	observedBg := bgInFlight
	mu.Unlock()
	if observedBg > maxBgWorkers {
		t.Fatalf("expected at most maxBgWorkers=%d prewarm decodes in flight, got %d", maxBgWorkers, observedBg)
	}

	doneUrgent := make(chan error, 1)
	go func() {
		_, reqErr := sess.EnsureGridThumb(ctx, urgentReq)
		doneUrgent <- reqErr
	}()
	select {
	case reqErr := <-doneUrgent:
		if reqErr != nil {
			t.Fatalf("EnsureGridThumb urgent: %v", reqErr)
		}
	case <-time.After(2 * time.Second):
		close(releaseBg)
		t.Fatal("EnsureGridThumb blocked behind background prewarm workers")
	}

	close(releaseBg)
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}
}

func TestCanceledPromotedPrewarmCallDemotesBackToLowQueue(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	workerCount := max(2, min(runtime.GOMAXPROCS(0), 6))
	allBlockersStarted := make(chan struct{})
	releaseBlockers := make(chan struct{})

	var mu sync.Mutex
	blockersEntered := 0
	backend := &fakeMediaBackend{
		onDecode: func(dCtx context.Context, path string) error {
			if strings.HasPrefix(filepath.Base(path), "blocker_") {
				mu.Lock()
				blockersEntered++
				if blockersEntered == workerCount {
					close(allBlockersStarted)
				}
				mu.Unlock()
				select {
				case <-releaseBlockers:
					return nil
				case <-dCtx.Done():
					return dCtx.Err()
				}
			}
			return nil
		},
	}

	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Demote")
	for i := range workerCount {
		writeDummyPhoto(t, filepath.Join(rootDir, "blocker_"+strconv.Itoa(i)+".jpg"))
	}
	writeDummyPhoto(t, filepath.Join(rootDir, "target.jpg"))

	root, err := sess.AddRoot(ctx, rootDir, "Demote")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot: %v", err)
	}
	byName := make(map[string]library.ThumbRequest, len(assets))
	for _, a := range assets {
		byName[a.Filename] = library.ThumbRequest{
			RootID:     root.ID,
			AssetID:    a.ID,
			SourcePath: filepath.Join(root.AbsPath, filepath.FromSlash(a.RelPath)),
			UUID:       a.Uuid,
			Rev:        a.Rev,
			Variant:    "grid",
		}
	}

	var blockerWG sync.WaitGroup
	for i := range workerCount {
		name := "blocker_" + strconv.Itoa(i) + ".jpg"
		blockerWG.Add(1)
		go func() {
			defer blockerWG.Done()
			if _, reqErr := sess.EnsureGridThumb(ctx, byName[name]); reqErr != nil {
				t.Errorf("EnsureGridThumb %s: %v", name, reqErr)
			}
		}()
	}
	select {
	case <-allBlockersStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for workers to block")
	}

	// Queue prewarm for all assets while workers are occupied, then promote & cancel target.
	if err := sess.PrewarmRootThumbs(ctx, root.ID); err != nil {
		t.Fatalf("PrewarmRootThumbs: %v", err)
	}
	reqCtx, cancelReq := context.WithCancel(ctx)
	targetErrCh := make(chan error, 1)
	go func() {
		_, reqErr := sess.EnsureGridThumb(reqCtx, byName["target.jpg"])
		targetErrCh <- reqErr
	}()
	time.Sleep(15 * time.Millisecond)
	cancelReq()
	if reqErr := <-targetErrCh; !errors.Is(reqErr, context.Canceled) {
		t.Fatalf("expected context.Canceled on canceled promoted request, got %v", reqErr)
	}

	close(releaseBlockers)
	blockerWG.Wait()
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	if st := sess.PrewarmState(); st.Active {
		t.Fatalf("expected PrewarmState.Active == false after demotion completion, got %+v", st)
	}
	if thumbs := countThumbFiles(t, sess.ThumbsDir); thumbs != len(assets) {
		t.Fatalf("expected all %d assets to finish prewarming after demotion, got %d", len(assets), thumbs)
	}
}

func TestScanWithSingleFileErrorStillRunsPostScanMedia(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("chmod 0000 does not fail reads when running as root")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	var mu sync.Mutex
	var completed []library.ScanSummary
	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(&fakeMediaBackend{}),
		library.WithAutoPrewarmBudget(5),
		library.WithSessionHooks(library.SessionHooks{
			OnScanCompleted: func(s library.ScanSummary) {
				mu.Lock()
				completed = append(completed, s)
				mu.Unlock()
			},
		}),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "PartialErr")
	writeDummyPhoto(t, filepath.Join(rootDir, "good.jpg"))
	badPath := filepath.Join(rootDir, "bad.jpg")
	writeDummyPhoto(t, badPath)
	if err := os.Chmod(badPath, 0o000); err != nil {
		t.Fatalf("Chmod bad.jpg: %v", err)
	}
	t.Cleanup(func() {
		_ = os.Chmod(badPath, 0o600)
	})

	root, err := sess.AddRoot(ctx, rootDir, "PartialErr")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	mu.Lock()
	if len(completed) != 1 || len(completed[0].Errors) == 0 {
		mu.Unlock()
		t.Fatalf("expected 1 scan summary recording bad.jpg error, got %+v", completed)
	}
	mu.Unlock()

	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) != 1 || assets[0].Filename != "good.jpg" {
		t.Fatalf("expected good.jpg indexed, got %+v err=%v", assets, err)
	}
	if assets[0].Thumbhash == "" {
		t.Fatal("expected good.jpg to get thumbhash despite bad.jpg hash error")
	}
	if thumbs := countThumbFiles(t, sess.ThumbsDir); thumbs != 1 {
		t.Fatalf("expected 1 grid thumb for good.jpg, got %d", thumbs)
	}
}

func TestShutdownFlushesPendingThumbhashes(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	rootDir := filepath.Join(t.TempDir(), "FlushOnClose")
	for i := 1; i <= 8; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "p_"+strconv.Itoa(i)+".jpg"))
	}

	var mu sync.Mutex
	decodedOK := make(map[string]bool)
	fiveDone := make(chan struct{})
	var closedFive bool
	backend1 := &fakeMediaBackend{
		onDecodeOpts: func(decCtx context.Context, path string, opts media.DecodeOptions) error {
			mu.Lock()
			if len(decodedOK) < 5 {
				decodedOK[path] = true
				if len(decodedOK) == 5 && !closedFive {
					closedFive = true
					close(fiveDone)
				}
				mu.Unlock()
				return nil
			}
			mu.Unlock()
			<-decCtx.Done()
			return decCtx.Err()
		},
	}

	mgr1, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend1), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 1: %v", err)
	}
	sess1 := mgr1.ActiveSession()
	root, err := sess1.AddRoot(ctx, rootDir, "FlushOnClose")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess1.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-fiveDone:
	case <-ctx.Done():
		t.Fatal("timed out waiting for 5 thumbhash decodes")
	}
	// Brief yield so workerLoop appends the 5th pending hash before Close (still well under 400ms flush timer).
	time.Sleep(30 * time.Millisecond)

	if err := mgr1.Close(ctx); err != nil {
		t.Fatalf("Manager.Close 1: %v", err)
	}

	mu.Lock()
	flushedPaths := make(map[string]bool, len(decodedOK))
	for p := range decodedOK {
		flushedPaths[p] = true
	}
	mu.Unlock()
	if len(flushedPaths) != 5 {
		t.Fatalf("expected 5 decoded paths before close, got %d", len(flushedPaths))
	}

	backend2 := &fakeMediaBackend{}
	mgr2, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend2), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 2: %v", err)
	}
	defer func() {
		if err := mgr2.Close(ctx); err != nil {
			t.Errorf("Manager.Close 2: %v", err)
		}
	}()

	sess2 := mgr2.ActiveSession()
	if err := sess2.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2: %v", err)
	}

	backend2.mu.Lock()
	redecoded := slices.Clone(backend2.decodePaths)
	backend2.mu.Unlock()
	for _, p := range redecoded {
		if flushedPaths[p] {
			t.Fatalf("expected already-flushed path %s not to be re-decoded after reopen", p)
		}
	}

	assets, err := sess2.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) != 8 {
		t.Fatalf("ListAssetsByRoot: len=%d err=%v", len(assets), err)
	}
	for _, a := range assets {
		if a.Thumbhash == "" {
			t.Fatalf("expected non-empty thumbhash for %s", a.Filename)
		}
	}
}

func TestPermanentThumbhashFailureSkippedUntilRevChanges(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	rootDir := filepath.Join(t.TempDir(), "PermFail")
	goodPath := filepath.Join(rootDir, "good.jpg")
	corruptPath := filepath.Join(rootDir, "corrupt.jpg")
	writeDummyPhoto(t, goodPath)
	writeDummyPhoto(t, corruptPath)

	backend1 := &fakeMediaBackend{
		onDecode: func(_ context.Context, path string) error {
			if filepath.Base(path) == "corrupt.jpg" {
				return errors.New("corrupt jpeg payload")
			}
			return nil
		},
	}

	mgr1, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend1), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 1: %v", err)
	}
	sess1 := mgr1.ActiveSession()
	root, err := sess1.AddRoot(ctx, rootDir, "PermFail")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess1.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}
	if err := sess1.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 1: %v", err)
	}

	assets1, err := sess1.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets1) != 2 {
		t.Fatalf("ListAssetsByRoot 1: len=%d err=%v", len(assets1), err)
	}
	for _, a := range assets1 {
		if a.Filename == "corrupt.jpg" {
			if a.Thumbhash != "" {
				t.Fatalf("expected corrupt.jpg thumbhash empty, got %q", a.Thumbhash)
			}
			if a.ThumbhashFailedRev != a.Rev || a.Rev != 1 {
				t.Fatalf("expected corrupt.jpg thumbhash_failed_rev == rev == 1, got failed=%d rev=%d", a.ThumbhashFailedRev, a.Rev)
			}
		} else if a.Thumbhash == "" || a.ThumbhashFailedRev != 0 {
			t.Fatalf("expected good.jpg thumbhash populated and failed_rev=0, got %+v", a)
		}
	}
	if err := mgr1.Close(ctx); err != nil {
		t.Fatalf("Manager.Close 1: %v", err)
	}

	var allowCorrupt sync.Mutex
	corruptFixed := false
	backend2 := &fakeMediaBackend{
		onDecode: func(_ context.Context, path string) error {
			allowCorrupt.Lock()
			fixed := corruptFixed
			allowCorrupt.Unlock()
			if filepath.Base(path) == "corrupt.jpg" && !fixed {
				return errors.New("still corrupt")
			}
			return nil
		},
	}
	mgr2, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend2), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 2: %v", err)
	}
	defer func() {
		if err := mgr2.Close(ctx); err != nil {
			t.Errorf("Manager.Close 2: %v", err)
		}
	}()

	sess2 := mgr2.ActiveSession()
	if err := sess2.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2: %v", err)
	}

	backend2.mu.Lock()
	for _, p := range backend2.decodePaths {
		if filepath.Base(p) == "corrupt.jpg" {
			backend2.mu.Unlock()
			t.Fatalf("expected corrupt.jpg not to be retried on reopen")
		}
	}
	backend2.mu.Unlock()

	if err := os.WriteFile(corruptPath, []byte("fixed-jpeg-bytes-v2"), 0o600); err != nil {
		t.Fatalf("rewrite corrupt.jpg: %v", err)
	}
	allowCorrupt.Lock()
	corruptFixed = true
	allowCorrupt.Unlock()

	if err := sess2.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan 2: %v", err)
	}
	if err := sess2.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2 after fix: %v", err)
	}

	assets2, err := sess2.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot 2: %v", err)
	}
	for _, a := range assets2 {
		if a.Filename == "corrupt.jpg" {
			if a.Rev != 2 || a.Thumbhash == "" {
				t.Fatalf("expected corrupt.jpg retried at rev=2 with thumbhash, got rev=%d hash=%q", a.Rev, a.Thumbhash)
			}
		}
	}
}

func TestMissingFileDuringBackfillIsNotMarkedPermanentFailure(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	rootDir := filepath.Join(t.TempDir(), "TransientMissing")
	gonePath := filepath.Join(rootDir, "gone.jpg")
	writeDummyPhoto(t, gonePath)

	backend1 := &fakeMediaBackend{}
	mgr1, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend1), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 1: %v", err)
	}
	sess1 := mgr1.ActiveSession()
	root, err := sess1.AddRoot(ctx, rootDir, "TransientMissing")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess1.Scan(ctx, library.NewMediaProber(backend1), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if err := os.Remove(gonePath); err != nil {
		t.Fatalf("Remove gone.jpg: %v", err)
	}
	if err := mgr1.Close(ctx); err != nil {
		t.Fatalf("Manager.Close 1: %v", err)
	}

	backend2 := &fakeMediaBackend{
		onDecode: func(_ context.Context, path string) error {
			if filepath.Base(path) == "gone.jpg" {
				return os.ErrNotExist
			}
			return nil
		},
	}
	mgr2, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend2), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 2: %v", err)
	}
	sess2 := mgr2.ActiveSession()
	if err := sess2.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2: %v", err)
	}
	assets2, err := sess2.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets2) != 1 {
		t.Fatalf("ListAssetsByRoot 2: len=%d err=%v", len(assets2), err)
	}
	if assets2[0].ThumbhashFailedRev != 0 || assets2[0].Thumbhash != "" {
		t.Fatalf("expected transient missing file not to set thumbhash_failed_rev, got %+v", assets2[0])
	}
	if err := mgr2.Close(ctx); err != nil {
		t.Fatalf("Manager.Close 2: %v", err)
	}

	writeDummyPhoto(t, gonePath)
	mgr3, err := library.NewManager(ctx, appDir, library.WithMediaBackend(&fakeMediaBackend{}), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 3: %v", err)
	}
	defer func() {
		if err := mgr3.Close(ctx); err != nil {
			t.Errorf("Manager.Close 3: %v", err)
		}
	}()
	sess3 := mgr3.ActiveSession()
	if err := sess3.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 3: %v", err)
	}
	assets3, err := sess3.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets3) != 1 || assets3[0].Thumbhash == "" {
		t.Fatalf("expected restored file to get thumbhash on reopen, got %+v err=%v", assets3, err)
	}
}

func TestThumbhashStateReportsReopenProgressAndCompletion(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	rootDir := filepath.Join(t.TempDir(), "Progress")
	for i := 1; i <= 5; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "img_"+strconv.Itoa(i)+".jpg"))
	}

	mgr1, err := library.NewManager(ctx, appDir, library.WithMediaBackend(&fakeMediaBackend{}), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager 1: %v", err)
	}
	sess1 := mgr1.ActiveSession()
	root, err := sess1.AddRoot(ctx, rootDir, "Progress")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess1.Scan(ctx, library.NewMediaProber(&fakeMediaBackend{}), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets1, err := sess1.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets1) != 5 {
		t.Fatalf("ListAssetsByRoot 1: len=%d err=%v", len(assets1), err)
	}
	now := time.Now().UnixNano()
	for i := range 2 {
		if err := sess1.Store.Queries().UpdateAssetThumbhash(ctx, sqlcgen.UpdateAssetThumbhashParams{
			Thumbhash: "seeded-hash",
			UpdatedAt: now,
			ID:        assets1[i].ID,
		}); err != nil {
			t.Fatalf("UpdateAssetThumbhash: %v", err)
		}
	}
	if err := mgr1.Close(ctx); err != nil {
		t.Fatalf("Manager.Close 1: %v", err)
	}

	gate := make(chan struct{})
	startedDecode := make(chan struct{})
	var closeStarted sync.Once
	backend2 := &fakeMediaBackend{
		onDecode: func(decCtx context.Context, _ string) error {
			closeStarted.Do(func() { close(startedDecode) })
			select {
			case <-gate:
				return nil
			case <-decCtx.Done():
				return decCtx.Err()
			}
		},
	}

	var mu sync.Mutex
	var events []library.ThumbhashState
	mgr2, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(backend2),
		library.WithAutoPrewarmBudget(0),
		library.WithSessionHooks(library.SessionHooks{
			OnThumbhashChanged: func(st library.ThumbhashState) {
				mu.Lock()
				events = append(events, st)
				mu.Unlock()
			},
		}),
	)
	if err != nil {
		t.Fatalf("NewManager 2: %v", err)
	}
	defer func() {
		if err := mgr2.Close(ctx); err != nil {
			t.Errorf("Manager.Close 2: %v", err)
		}
	}()

	select {
	case <-startedDecode:
	case <-ctx.Done():
		t.Fatal("timed out waiting for reopen backfill to start")
	}

	sess2 := mgr2.ActiveSession()
	activeState := sess2.ThumbhashState()
	if !activeState.Active || activeState.Completed != 2 || activeState.Total != 5 {
		t.Fatalf("expected active reopen state completed=2 total=5, got %+v", activeState)
	}

	close(gate)
	if err := sess2.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle 2: %v", err)
	}

	doneState := sess2.ThumbhashState()
	if doneState.Active || doneState.Completed != 5 || doneState.Total != 5 {
		t.Fatalf("expected completed state active=false completed=5 total=5, got %+v", doneState)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(events) == 0 {
		t.Fatal("expected OnThumbhashChanged events")
	}
	last := events[len(events)-1]
	if last.Active || last.Completed != 5 || last.Total != 5 {
		t.Fatalf("expected final event active=false completed=5 total=5, got %+v", last)
	}
}

func TestPrewarmStateDistinguishesAutoAndManual(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	gate := make(chan struct{})
	started := make(chan struct{})
	var startOnce sync.Once
	backend := &fakeMediaBackend{
		onDecode: func(decCtx context.Context, _ string) error {
			startOnce.Do(func() { close(started) })
			select {
			case <-gate:
				return nil
			case <-decCtx.Done():
				return decCtx.Err()
			}
		},
	}

	var mu sync.Mutex
	var prewarmEvents []library.ThumbPrewarmState
	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(2),
		library.WithSessionHooks(library.SessionHooks{
			OnPrewarmChanged: func(st library.ThumbPrewarmState) {
				mu.Lock()
				prewarmEvents = append(prewarmEvents, st)
				mu.Unlock()
			},
		}),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Album")
	writeDummyPhoto(t, filepath.Join(rootDir, "a.jpg"))
	writeDummyPhoto(t, filepath.Join(rootDir, "b.jpg"))

	root, err := sess.AddRoot(ctx, rootDir, "Album")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("timed out waiting for auto prewarm decode")
	}

	autoSt := sess.PrewarmState()
	if !autoSt.Active || autoSt.Manual {
		t.Fatalf("expected active auto prewarm with Manual=false, got %+v", autoSt)
	}

	close(gate)
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle after auto prewarm: %v", err)
	}

	if err := sess.PurgeThumbCache(ctx); err != nil {
		t.Fatalf("PurgeThumbCache: %v", err)
	}

	gate2 := make(chan struct{})
	started2 := make(chan struct{})
	var startOnce2 sync.Once
	backend.onDecode = func(decCtx context.Context, _ string) error {
		startOnce2.Do(func() { close(started2) })
		select {
		case <-gate2:
			return nil
		case <-decCtx.Done():
			return decCtx.Err()
		}
	}

	if err := sess.PrewarmRootThumbs(ctx, root.ID); err != nil {
		t.Fatalf("PrewarmRootThumbs: %v", err)
	}
	select {
	case <-started2:
	case <-ctx.Done():
		t.Fatal("timed out waiting for manual prewarm decode")
	}

	manualSt := sess.PrewarmState()
	if !manualSt.Active || !manualSt.Manual {
		t.Fatalf("expected active manual prewarm with Manual=true, got %+v", manualSt)
	}

	sess.CancelPrewarm()
	canceledSt := sess.PrewarmState()
	if canceledSt.Active || canceledSt.Manual {
		t.Fatalf("expected inactive prewarm with Manual=false after cancel, got %+v", canceledSt)
	}

	close(gate2)
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle after cancel: %v", err)
	}

	mu.Lock()
	defer mu.Unlock()
	var sawAuto, sawManual bool
	for _, ev := range prewarmEvents {
		if ev.Active && !ev.Manual {
			sawAuto = true
		}
		if ev.Active && ev.Manual {
			sawManual = true
		}
	}
	if !sawAuto || !sawManual {
		t.Fatalf("expected both auto and manual OnPrewarmChanged events, got %+v", prewarmEvents)
	}
}
