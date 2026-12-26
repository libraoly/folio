package library_test

import (
	"context"
	"errors"
	"path/filepath"
	"strconv"
	"sync"
	"testing"
	"time"

	"folio/internal/library"
)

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

func TestManagerConcurrentOpenAndClose(t *testing.T) {
	t.Run("concurrent switch returns same session", func(t *testing.T) {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()

		mgr, err := library.NewManager(ctx, filepath.Join(t.TempDir(), "app"), library.WithMediaBackend(&fakeMediaBackend{}))
		if err != nil {
			t.Fatalf("NewManager: %v", err)
		}
		defer func() {
			if err := mgr.Close(ctx); err != nil {
				t.Errorf("Manager.Close: %v", err)
			}
		}()

		targetDir := filepath.Join(t.TempDir(), "SharedLib")
		const workers = 8
		sessions := make([]*library.Session, workers)
		errs := make([]error, workers)
		gate := make(chan struct{})
		var wg sync.WaitGroup
		for i := range workers {
			wg.Add(1)
			go func(idx int) {
				defer wg.Done()
				<-gate
				sessions[idx], errs[idx] = mgr.SwitchLibrary(ctx, targetDir)
			}(i)
		}
		close(gate)
		wg.Wait()

		for i := range workers {
			if errs[i] != nil {
				t.Fatalf("worker %d SwitchLibrary err: %v", i, errs[i])
			}
			if sessions[i] == nil || sessions[i] != sessions[0] {
				t.Fatalf("worker %d got distinct session %p != %p", i, sessions[i], sessions[0])
			}
		}
	})

	t.Run("concurrent open races cleanly with close", func(t *testing.T) {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()

		mgr, err := library.NewManager(ctx, filepath.Join(t.TempDir(), "app"), library.WithMediaBackend(&fakeMediaBackend{}))
		if err != nil {
			t.Fatalf("NewManager: %v", err)
		}

		dirs := make([]string, 4)
		for i := range dirs {
			dirs[i] = filepath.Join(t.TempDir(), "ConcurrentLib_"+strconv.Itoa(i))
		}

		gate := make(chan struct{})
		var wg sync.WaitGroup
		for _, dir := range dirs {
			wg.Add(1)
			go func(d string) {
				defer wg.Done()
				<-gate
				_, _ = mgr.OpenLibrary(ctx, d)
			}(dir)
		}

		var closeErr error
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-gate
			closeErr = mgr.Close(ctx)
		}()

		close(gate)
		wg.Wait()

		if closeErr != nil {
			t.Fatalf("Manager.Close returned error: %v", closeErr)
		}
		if _, err := mgr.SwitchLibrary(ctx, filepath.Join(t.TempDir(), "AfterClose")); err == nil {
			t.Fatal("expected SwitchLibrary after Close to return error")
		}
	})
}
