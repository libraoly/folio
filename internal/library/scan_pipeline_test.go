package library_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"folio/internal/library"
)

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

func TestScanUnreadableProbeFilesReportedSeparatelyFromErrors(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	var mu sync.Mutex
	var completed []library.ScanSummary
	backend := &fakeMediaBackend{
		onRead: func(_ context.Context, path string) error {
			if strings.HasPrefix(filepath.Base(path), "corrupt_") {
				return fmt.Errorf("read image properties for %s: ImageIO returned nil", path)
			}
			return nil
		},
	}

	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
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
	rootDir := filepath.Join(t.TempDir(), "CorruptOnly")
	writeDummyPhoto(t, filepath.Join(rootDir, "good.jpg"))
	corruptPaths := make([]string, 0, 4)
	for i := 1; i <= 4; i++ {
		p := filepath.Join(rootDir, fmt.Sprintf("corrupt_%d.png", i))
		writeDummyPhoto(t, p)
		corruptPaths = append(corruptPaths, p)
	}

	root, err := sess.AddRoot(ctx, rootDir, "CorruptOnly")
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
	if len(completed) != 1 {
		mu.Unlock()
		t.Fatalf("expected 1 scan summary, got %d", len(completed))
	}
	summary := completed[0]
	mu.Unlock()

	if len(summary.Errors) != 0 {
		t.Fatalf("expected probe failures not to populate Errors, got %v", summary.Errors)
	}
	if summary.UnreadableFiles != 4 {
		t.Fatalf("UnreadableFiles = %d, want 4", summary.UnreadableFiles)
	}
	if len(summary.UnreadableSampleNames) != 3 {
		t.Fatalf("UnreadableSampleNames len = %d, want 3 (%v)", len(summary.UnreadableSampleNames), summary.UnreadableSampleNames)
	}
	if !slices.IsSorted(summary.UnreadableSampleNames) {
		t.Fatalf("UnreadableSampleNames should be sorted, got %v", summary.UnreadableSampleNames)
	}
	for _, name := range summary.UnreadableSampleNames {
		if !strings.HasPrefix(name, "corrupt_") {
			t.Fatalf("unexpected sample name %q", name)
		}
	}
	if len(summary.UnreadableDetails) != 4 {
		t.Fatalf("UnreadableDetails len = %d, want 4", len(summary.UnreadableDetails))
	}
	for _, detail := range summary.UnreadableDetails {
		matchedPath := ""
		for _, cp := range corruptPaths {
			if strings.Contains(detail, cp) {
				matchedPath = cp
				break
			}
		}
		if matchedPath == "" {
			t.Fatalf("detail %q missing corrupt file path", detail)
		}
		if count := strings.Count(detail, matchedPath); count != 1 {
			t.Fatalf("detail %q repeated path %q %d times, want 1", detail, matchedPath, count)
		}
	}

	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil || len(assets) != 5 {
		t.Fatalf("expected all 5 assets indexed as placeholders, got %d err=%v", len(assets), err)
	}
}
