package library_test

import (
	"context"
	"image/color"
	"path/filepath"
	"testing"

	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store/sqlcgen"
)

func TestMediaProberIntegrationWithScanner(t *testing.T) {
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
	rootDir := filepath.Join(t.TempDir(), "Photos")
	pngPath := filepath.Join(rootDir, "sample.png")
	writeFileWithParents(t, pngPath, makeTestPNG(t, 320, 180, color.RGBA{R: 50, G: 180, B: 90, A: 255}))

	root, err := sess.AddRoot(ctx, rootDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	prober := library.NewMediaProber(media.NewBackend())
	rep, err := sess.Scan(ctx, prober, library.ScanOptions{})
	if err != nil {
		t.Fatalf("Scan with MediaProber: %v", err)
	}
	if rep.NewAssets != 1 {
		t.Fatalf("expected 1 new asset, got %+v", rep)
	}

	asset, err := sess.Store.Queries().GetAssetByRootRelPath(ctx, sqlcgen.GetAssetByRootRelPathParams{
		RootID:  root.ID,
		RelPath: "sample.png",
	})
	if err != nil {
		t.Fatalf("GetAssetByRootRelPath: %v", err)
	}
	if asset.Width != 320 || asset.Height != 180 || asset.Orientation != 1 {
		t.Fatalf("unexpected probed asset dimensions: %dx%d orient=%d", asset.Width, asset.Height, asset.Orientation)
	}

	cache := media.NewThumbCache(sess.ThumbsDir)
	thumbRes, err := cache.GenerateGridThumb(ctx, media.NewBackend(), pngPath, asset.Uuid, asset.Rev)
	if err != nil {
		t.Fatalf("GenerateGridThumb: %v", err)
	}
	if thumbRes.Thumbhash == "" || thumbRes.Format != media.FormatJPEG {
		t.Fatalf("unexpected thumb result: %+v", thumbRes)
	}
}
