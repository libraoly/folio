package library_test

import (
	"context"
	"errors"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"

	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store"
)

func TestManagerLifecycleAndActiveJobSwitch(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "folio-app")

	mgr, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sessA := mgr.ActiveSession()
	if sessA == nil {
		t.Fatal("expected default library session on first launch")
	}
	if _, err := os.Stat(filepath.Join(appDir, "libraries", "default", "library.db")); err != nil {
		t.Fatalf("expected default library.db: %v", err)
	}
	if _, err := os.Stat(filepath.Join(appDir, "config.json")); err != nil {
		t.Fatalf("expected config.json: %v", err)
	}

	// Simulate an in-flight background job on library A while switching to B.
	if err := sessA.AcquireJob(); err != nil {
		t.Fatalf("AcquireJob: %v", err)
	}

	dirB := filepath.Join(t.TempDir(), "Street Photos")
	sessB, err := mgr.CreateLibrary(ctx, dirB, "Street Photos")
	if err != nil {
		t.Fatalf("CreateLibrary B: %v", err)
	}
	if mgr.ActiveSession() != sessB {
		t.Fatal("expected active session to switch to B")
	}
	if sessA.IsClosed() {
		t.Fatal("expected library A session to remain open while active job is running")
	}
	if _, err := sessA.ListRoots(ctx); err != nil {
		t.Fatalf("expected library A SQLite store still usable during active job: %v", err)
	}

	if _, ok := mgr.SessionByUUID(sessA.Meta.UUID); !ok {
		t.Fatal("expected SessionByUUID to find retiring session while active job is running")
	}
	if _, ok := mgr.SessionByUUID(sessB.Meta.UUID); !ok {
		t.Fatal("expected SessionByUUID to find active session B")
	}
	if _, ok := mgr.SessionByUUID("00000000-0000-0000-0000-000000000000"); ok {
		t.Fatal("expected unknown UUID lookup to return false")
	}

	sessA.ReleaseJob()
	waitCtx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	if err := sessA.WaitClosed(waitCtx); err != nil {
		t.Fatalf("expected library A to close once job finished: %v", err)
	}
	if !sessA.IsClosed() {
		t.Fatal("expected library A IsClosed == true after ReleaseJob")
	}
	if _, ok := mgr.SessionByUUID(sessA.Meta.UUID); ok {
		t.Fatal("expected closed session A to not be returned by SessionByUUID")
	}

	// Reopening Manager from disk should restore active library B.
	if err := mgr.Close(ctx); err != nil {
		t.Fatalf("Manager.Close before reopen: %v", err)
	}
	reopened, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("reopen NewManager: %v", err)
	}
	defer func() {
		if err := reopened.Close(ctx); err != nil {
			t.Errorf("reopened.Close: %v", err)
		}
	}()
	if reopened.ActiveSession() == nil || reopened.ActiveSession().Meta.Name != "Street Photos" {
		t.Fatalf("expected active library Street Photos on reopen, got %+v", reopened.ActiveSession())
	}
	if len(reopened.ListLibraries()) != 2 {
		t.Fatalf("expected 2 registered libraries, got %d", len(reopened.ListLibraries()))
	}
}

func TestRootManagementOverlapAndRelocate(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()
	sess := mgr.ActiveSession()

	base := t.TempDir()
	photosDir := filepath.Join(base, "Photos")
	nestedDir := filepath.Join(photosDir, "2026")
	siblingPrefixDir := filepath.Join(base, "Photos2")
	relocatedDir := filepath.Join(base, "Photos_Remounted")
	for _, d := range []string{photosDir, nestedDir, siblingPrefixDir, relocatedDir} {
		if err := os.MkdirAll(d, 0o750); err != nil {
			t.Fatalf("MkdirAll %s: %v", d, err)
		}
	}

	root1, err := sess.AddRoot(ctx, photosDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot photosDir: %v", err)
	}

	if _, err := sess.AddRoot(ctx, photosDir, "Dup"); !errors.Is(err, library.ErrOverlappingRoot) {
		t.Fatalf("expected ErrOverlappingRoot for identical path, got %v", err)
	} else {
		var overlapErr *library.OverlappingRootError
		if !errors.As(err, &overlapErr) || overlapErr.Kind != library.OverlapSame {
			t.Fatalf("expected OverlapSame, got %+v", err)
		}
	}
	if _, err := sess.AddRoot(ctx, nestedDir, "Nested"); !errors.Is(err, library.ErrOverlappingRoot) {
		t.Fatalf("expected ErrOverlappingRoot for descendant path, got %v", err)
	} else {
		var overlapErr *library.OverlappingRootError
		if !errors.As(err, &overlapErr) || overlapErr.Kind != library.OverlapInsideExisting {
			t.Fatalf("expected OverlapInsideExisting, got %+v", err)
		}
	}
	if _, err := sess.AddRoot(ctx, base, "Parent"); !errors.Is(err, library.ErrOverlappingRoot) {
		t.Fatalf("expected ErrOverlappingRoot for ancestor path, got %v", err)
	} else {
		var overlapErr *library.OverlappingRootError
		if !errors.As(err, &overlapErr) || overlapErr.Kind != library.OverlapContainsExisting {
			t.Fatalf("expected OverlapContainsExisting, got %+v", err)
		}
	}

	root2, err := sess.AddRoot(ctx, siblingPrefixDir, "Photos2")
	if err != nil {
		t.Fatalf("AddRoot siblingPrefixDir (/Photos vs /Photos2 must not overlap): %v", err)
	}

	if _, err := sess.RelocateRoot(ctx, root1.ID, siblingPrefixDir); !errors.Is(err, library.ErrOverlappingRoot) {
		t.Fatalf("expected ErrOverlappingRoot relocating root1 into root2, got %v", err)
	}

	relocated, err := sess.RelocateRoot(ctx, root1.ID, relocatedDir)
	if err != nil {
		t.Fatalf("RelocateRoot: %v", err)
	}
	canonRelocated, err := filepath.EvalSymlinks(relocatedDir)
	if err != nil {
		t.Fatalf("EvalSymlinks: %v", err)
	}
	if relocated.AbsPath != canonRelocated {
		t.Fatalf("expected relocated abs_path %q, got %q", canonRelocated, relocated.AbsPath)
	}

	if err := sess.RemoveRoot(ctx, root2.ID); err != nil {
		t.Fatalf("RemoveRoot: %v", err)
	}
	roots, err := sess.ListRoots(ctx)
	if err != nil {
		t.Fatalf("ListRoots: %v", err)
	}
	if len(roots) != 1 || roots[0].ID != root1.ID {
		t.Fatalf("expected only root1 remaining, got %+v", roots)
	}
}

func TestWindowStateAndStartupHintsRoundtrip(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	appDir := t.TempDir()
	mgr, err := library.NewManager(ctx, appDir, library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	want := library.WindowState{
		Width:     1440,
		Height:    900,
		X:         100,
		Y:         60,
		HasPos:    true,
		Maximized: true,
	}
	if err := mgr.UpdateWindowState(want); err != nil {
		_ = mgr.Close(ctx)
		t.Fatalf("UpdateWindowState: %v", err)
	}
	if err := mgr.Close(ctx); err != nil {
		t.Fatalf("Close: %v", err)
	}

	hints := library.ReadStartupHints(appDir)
	if hints.Window == nil || *hints.Window != want {
		t.Fatalf("ReadStartupHints().Window = %+v, want %+v", hints.Window, want)
	}
}

func TestResolveAssetAbsPathAndMissingActiveFallback(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	appDir := t.TempDir()
	mgr, err := library.NewManager(ctx, appDir, library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}

	// Create a real photo file inside root, scan it, then test ResolveAssetAbsPath before and after unlinking.
	photoDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(photoDir, 0o750); err != nil {
		_ = mgr.Close(ctx)
		t.Fatalf("MkdirAll: %v", err)
	}
	samplePNG := filepath.Join(photoDir, "sample.png")
	img := image.NewNRGBA(image.Rect(0, 0, 16, 16))
	img.SetNRGBA(0, 0, color.NRGBA{R: 120, G: 180, B: 220, A: 255})
	f, err := os.Create(samplePNG) // #nosec G304 -- temp test file under t.TempDir().
	if err != nil {
		_ = mgr.Close(ctx)
		t.Fatalf("Create sample.png: %v", err)
	}
	if err := png.Encode(f, img); err != nil {
		_ = f.Close()
		_ = mgr.Close(ctx)
		t.Fatalf("png.Encode: %v", err)
	}
	_ = f.Close()

	sess := mgr.ActiveSession()
	if _, err := sess.AddRoot(ctx, photoDir, "Photos"); err != nil {
		_ = mgr.Close(ctx)
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{}); err != nil {
		_ = mgr.Close(ctx)
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 1 {
		_ = mgr.Close(ctx)
		t.Fatalf("QueryAssets: len=%d err=%v", len(assets), err)
	}
	gotPath, exists, err := sess.ResolveAssetAbsPath(ctx, assets[0].ID)
	if err != nil || !exists || filepath.Base(gotPath) != "sample.png" {
		_ = mgr.Close(ctx)
		t.Fatalf("ResolveAssetAbsPath(online) = (%q, %v, %v)", gotPath, exists, err)
	}
	if err := os.Remove(samplePNG); err != nil {
		_ = mgr.Close(ctx)
		t.Fatalf("Remove sample.png: %v", err)
	}
	_, existsAfterRemove, err := sess.ResolveAssetAbsPath(ctx, assets[0].ID)
	if err != nil || existsAfterRemove {
		_ = mgr.Close(ctx)
		t.Fatalf("ResolveAssetAbsPath(removed) = (exists=%v, err=%v), want false/nil", existsAfterRemove, err)
	}

	// Create a second registered library and verify fallback when active library directory disappears.
	fallbackUUID := sess.UUID
	secondDir := filepath.Join(t.TempDir(), "Library2")
	secondMgr, err := mgr.CreateLibrary(ctx, "Secondary", secondDir)
	if err != nil {
		_ = mgr.Close(ctx)
		t.Fatalf("CreateLibrary: %v", err)
	}
	secondLibDir := secondMgr.Dir
	if err := mgr.Close(ctx); err != nil {
		t.Fatalf("Close: %v", err)
	}
	if err := os.RemoveAll(secondLibDir); err != nil {
		t.Fatalf("RemoveAll active library: %v", err)
	}

	reopened, err := library.NewManager(ctx, appDir, library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("reopen NewManager with missing active dir: %v", err)
	}
	defer func() { _ = reopened.Close(ctx) }()
	if reopened.ActiveSession().UUID != fallbackUUID {
		t.Fatalf("fallback active UUID = %q, want %q", reopened.ActiveSession().UUID, fallbackUUID)
	}
	if _, _, err := reopened.ActiveSession().ResolveAssetAbsPath(ctx, -1); !errors.Is(err, library.ErrAssetNotFound) {
		t.Fatalf("expected ErrAssetNotFound for invalid asset ID, got %v", err)
	}
}
