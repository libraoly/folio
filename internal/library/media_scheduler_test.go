package library_test

import (
	"context"
	"errors"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"folio/internal/library"
	"folio/internal/store"
)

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

func TestPrewarmInFlightDemotesBackToLowWhenHighWaiterCancels(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	decodeStarted := make(chan struct{})
	decodeCanceled := make(chan struct{})
	var startOnce sync.Once
	var cancelOnce sync.Once

	backend := &fakeMediaBackend{
		onDecode: func(decCtx context.Context, _ string) error {
			startOnce.Do(func() { close(decodeStarted) })
			<-decCtx.Done()
			cancelOnce.Do(func() { close(decodeCanceled) })
			return decCtx.Err()
		},
	}

	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(1),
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
	photoPath := filepath.Join(rootDir, "in_flight.jpg")
	writeDummyPhoto(t, photoPath)

	root, err := sess.AddRoot(ctx, rootDir, "Album")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}

	select {
	case <-decodeStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for prewarm decode to start")
	}

	assets, err := sess.QueryAssets(ctx, store.AssetFilter{RootID: root.ID})
	if err != nil || len(assets) != 1 {
		t.Fatalf("ListAssets: len=%d err=%v", len(assets), err)
	}

	waiterCtx, waiterCancel := context.WithCancel(ctx)
	waiterDone := make(chan error, 1)
	go func() {
		_, gErr := sess.EnsureGridThumb(waiterCtx, library.ThumbRequest{
			RootID:     root.ID,
			AssetID:    assets[0].ID,
			SourcePath: photoPath,
			UUID:       assets[0].Uuid,
			Rev:        assets[0].Rev,
		})
		waiterDone <- gErr
	}()

	time.Sleep(20 * time.Millisecond)
	waiterCancel()
	if wErr := <-waiterDone; !errors.Is(wErr, context.Canceled) {
		t.Fatalf("expected waiter context.Canceled, got %v", wErr)
	}

	// Now that the only high-priority waiter canceled, CancelPrewarm must cancel the demoted in-flight call.
	sess.CancelPrewarm()
	select {
	case <-decodeCanceled:
	case <-time.After(3 * time.Second):
		t.Fatal("expected demoted in-flight prewarm decode to be canceled by CancelPrewarm")
	}
}
