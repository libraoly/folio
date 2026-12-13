package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"folio/internal/library"
	"folio/internal/media"
)

func TestFolioServiceLibraryLifecycleScanListAndPurge(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "folio-app")

	mgr, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	svc := NewFolioService(mgr, media.NewBackend())

	state, err := svc.GetAppState()
	if err != nil {
		t.Fatalf("GetAppState initial: %v", err)
	}
	if state.ActiveLibrary.Name != "Default Library" || len(state.Libraries) != 1 {
		t.Fatalf("unexpected initial state: %+v", state)
	}

	// Create and switch to a new named library under appDir/libraries/.
	state2, err := svc.CreateLibrary("Portrait Portfolio", false)
	if err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	if state2.ActiveLibrary.Name != "Portrait Portfolio" || len(state2.Libraries) != 2 {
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

	summary, err := svc.runScanSync(ctx, sess, []int64{root.ID})
	if err != nil {
		t.Fatalf("runScanSync: %v", err)
	}
	if summary.NewAssets != 2 || summary.ThumbsGenerated != 2 || len(summary.Errors) != 0 {
		t.Fatalf("unexpected scan summary: %+v", summary)
	}

	stateAfterScan, err := svc.GetAppState()
	if err != nil {
		t.Fatalf("GetAppState after scan: %v", err)
	}
	if stateAfterScan.TotalOnline != 2 || len(stateAfterScan.Roots) != 1 || stateAfterScan.Roots[0].OnlineCount != 2 {
		t.Fatalf("unexpected counts after scan: %+v", stateAfterScan)
	}

	assets, err := svc.ListAssets(root.ID)
	if err != nil {
		t.Fatalf("ListAssets: %v", err)
	}
	if len(assets) != 2 {
		t.Fatalf("expected 2 listed assets, got %d", len(assets))
	}
	for _, a := range assets {
		if a.Thumbhash == "" || a.ThumbURL == "" || a.Width != 120 || a.Height != 80 {
			t.Fatalf("unexpected AssetDTO: %+v", a)
		}
	}

	if err := svc.PurgeThumbCache(); err != nil {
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
	stateRemoved, err := svc.RemoveRoot(root.ID)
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
	switched, err := svc.SwitchLibrary(defaultDir)
	if err != nil {
		t.Fatalf("SwitchLibrary: %v", err)
	}
	if switched.ActiveLibrary.Name != "Default Library" {
		t.Fatalf("expected switched to Default Library, got %+v", switched.ActiveLibrary)
	}
}
