package library_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"sync"
	"testing"
	"time"

	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store/sqlcgen"
)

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
