package desktop_test

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/png"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"folio/internal/desktop"
	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store"

	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestMainWindowOptions(t *testing.T) {
	opts := desktop.MainWindowOptions()

	if opts.Frameless {
		t.Fatalf("Frameless = true, want false to preserve native OS frame")
	}
	if opts.Mac.InvisibleTitleBarHeight != 0 {
		t.Fatalf("Mac.InvisibleTitleBarHeight = %d, want 0 so CSS --wails-draggable controls drag regions", opts.Mac.InvisibleTitleBarHeight)
	}
	if opts.Mac.Backdrop != application.MacBackdropNormal {
		t.Fatalf("Mac.Backdrop = %v, want MacBackdropNormal", opts.Mac.Backdrop)
	}

	tb := opts.Mac.TitleBar
	if !tb.AppearsTransparent {
		t.Fatal("Mac.TitleBar.AppearsTransparent = false, want true")
	}
	if tb.Hide {
		t.Fatal("Mac.TitleBar.Hide = true, want false")
	}
	if !tb.HideTitle {
		t.Fatal("Mac.TitleBar.HideTitle = false, want true")
	}
	if !tb.FullSizeContent {
		t.Fatal("Mac.TitleBar.FullSizeContent = false, want true")
	}
	if !tb.UseToolbar {
		t.Fatal("Mac.TitleBar.UseToolbar = false, want true")
	}
	if !tb.HideToolbarSeparator {
		t.Fatal("Mac.TitleBar.HideToolbarSeparator = false, want true")
	}
	if tb.ToolbarStyle != application.MacToolbarStyleUnifiedCompact {
		t.Fatalf("Mac.TitleBar.ToolbarStyle = %v, want MacToolbarStyleUnifiedCompact", tb.ToolbarStyle)
	}
}

func TestScanSummaryDTOAndLogging(t *testing.T) {
	summary := library.ScanSummary{
		LibraryUUID:           "lib-uuid",
		OnlineRoots:           1,
		NewAssets:             3,
		UnreadableFiles:       2,
		UnreadableSampleNames: []string{"bad_1.png", "bad_2.jpg"},
		UnreadableDetails:     []string{"probe: read image properties for /tmp/bad_1.png: ImageIO returned nil"},
		Errors:                []string{"hash /tmp/locked.jpg: permission denied"},
	}

	dto := desktop.ToScanSummaryDTO(summary)
	if dto.UnreadableFiles != 2 {
		t.Fatalf("dto.UnreadableFiles = %d, want 2", dto.UnreadableFiles)
	}
	if !slices.Equal(dto.UnreadableSampleNames, []string{"bad_1.png", "bad_2.jpg"}) {
		t.Fatalf("dto.UnreadableSampleNames = %v", dto.UnreadableSampleNames)
	}
	if !slices.Equal(dto.Errors, []string{"Permission denied reading “locked.jpg”."}) {
		t.Fatalf("dto.Errors = %v, want sanitized error", dto.Errors)
	}

	var logBuf bytes.Buffer
	rt := desktop.NewRuntime(nil, slog.New(slog.NewTextHandler(&logBuf, nil)))

	rt.LogScanSummary(library.ScanSummary{
		LibraryUUID:       "lib-uuid",
		Canceled:          true,
		UnreadableFiles:   1,
		UnreadableDetails: []string{"should-not-log"},
		Errors:            []string{"should-not-log-err"},
	})
	if logBuf.Len() != 0 {
		t.Fatalf("expected canceled scan not to log, got %q", logBuf.String())
	}

	rt.LogScanSummary(summary)
	logged := logBuf.String()
	if !strings.Contains(logged, "catalog scan completed with errors") ||
		!strings.Contains(logged, "hash /tmp/locked.jpg: permission denied") {
		t.Fatalf("expected scan errors in log output, got %q", logged)
	}
	if !strings.Contains(logged, "catalog scan encountered unreadable files") ||
		!strings.Contains(logged, "/tmp/bad_1.png") {
		t.Fatalf("expected unreadable details in log output, got %q", logged)
	}
}

func TestApplyWindowState(t *testing.T) {
	opts := desktop.MainWindowOptions()
	desktop.ApplyWindowState(&opts, nil)
	if opts.Width != 1280 || opts.Height != 820 {
		t.Fatalf("nil WindowState altered size: %dx%d", opts.Width, opts.Height)
	}

	// Rejects undersized dimensions & out-of-range coordinates, clamps huge dimensions.
	desktop.ApplyWindowState(&opts, &library.WindowState{
		Width:     400,
		Height:    300,
		HasPos:    true,
		X:         -9000,
		Y:         25000,
		Maximized: false,
	})
	if opts.Width != 1280 || opts.Height != 820 {
		t.Fatalf("expected undersized dimensions ignored, got %dx%d", opts.Width, opts.Height)
	}
	if opts.InitialPosition == application.WindowXY {
		t.Fatal("expected out-of-range position ignored")
	}

	desktop.ApplyWindowState(&opts, &library.WindowState{
		Width:     1600,
		Height:    960,
		HasPos:    true,
		X:         120,
		Y:         80,
		Maximized: true,
	})
	if opts.Width != 1600 || opts.Height != 960 {
		t.Fatalf("restored size = %dx%d, want 1600x960", opts.Width, opts.Height)
	}
	if opts.InitialPosition != application.WindowXY || opts.X != 120 || opts.Y != 80 {
		t.Fatalf("restored pos = (%v, %d, %d), want WindowXY(120, 80)", opts.InitialPosition, opts.X, opts.Y)
	}
	if opts.StartState != application.WindowStateMaximised {
		t.Fatalf("StartState = %v, want WindowStateMaximised", opts.StartState)
	}
}

func TestRootServiceAddRootsFromPathsAndAssetPath(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	mgr, err := library.NewManager(ctx, t.TempDir(), library.WithMediaBackend(media.NewBackend()), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() { _ = mgr.Close(ctx) }()

	rt := desktop.NewRuntime(mgr, nil)
	rootSvc := desktop.NewRootService(rt)
	assetSvc := desktop.NewAssetService(rt)

	base := t.TempDir()
	folderA := filepath.Join(base, "FolderA")
	folderB := filepath.Join(base, "FolderB")
	if err := os.MkdirAll(folderA, 0o750); err != nil {
		t.Fatalf("MkdirAll A: %v", err)
	}
	if err := os.MkdirAll(folderB, 0o750); err != nil {
		t.Fatalf("MkdirAll B: %v", err)
	}
	sampleFile := filepath.Join(folderB, "shot.jpg")
	if err := os.WriteFile(sampleFile, []byte("not-a-real-jpeg"), 0o600); err != nil {
		t.Fatalf("WriteFile sample: %v", err)
	}

	validPNG := filepath.Join(folderA, "real.png")
	img := image.NewNRGBA(image.Rect(0, 0, 16, 16))
	img.SetNRGBA(0, 0, color.NRGBA{R: 200, G: 90, B: 60, A: 255})
	pf, err := os.Create(validPNG) // #nosec G304 -- temp test file under t.TempDir().
	if err != nil {
		t.Fatalf("Create validPNG: %v", err)
	}
	if err := png.Encode(pf, img); err != nil {
		_ = pf.Close()
		t.Fatalf("png.Encode: %v", err)
	}
	_ = pf.Close()

	// File maps to FolderB, duplicate FolderA deduplicates cleanly.
	state, err := rootSvc.AddRootsFromPaths(ctx, []string{folderA, sampleFile, folderA})
	if err != nil || state == nil {
		t.Fatalf("AddRootsFromPaths: state=%v err=%v", state, err)
	}
	if len(state.Roots) != 2 {
		t.Fatalf("len(Roots) = %d, want 2", len(state.Roots))
	}

	sess := mgr.ActiveSession()
	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) == 0 {
		t.Fatalf("QueryAssets: len=%d err=%v", len(assets), err)
	}
	var pngAssetID int64
	for _, a := range assets {
		if a.Filename == "real.png" {
			pngAssetID = a.ID
			break
		}
	}
	if pngAssetID == 0 {
		t.Fatal("expected scanned real.png asset")
	}

	gotPath, err := assetSvc.GetAssetPath(ctx, pngAssetID)
	if err != nil || filepath.Base(gotPath) != "real.png" {
		t.Fatalf("GetAssetPath = (%q, %v), want real.png", gotPath, err)
	}

	if err := os.Remove(validPNG); err != nil {
		t.Fatalf("Remove validPNG: %v", err)
	}
	if _, err := mgr.UpdateLanguage("en"); err != nil {
		t.Fatalf("UpdateLanguage(en): %v", err)
	}
	if err := assetSvc.RevealAssetInFileManager(ctx, pngAssetID); err == nil || !strings.Contains(err.Error(), "Photo file not found") {
		t.Fatalf("RevealAssetInFileManager(en) err = %v, want Photo file not found", err)
	}
	if _, err := mgr.UpdateLanguage("zh-CN"); err != nil {
		t.Fatalf("UpdateLanguage(zh-CN): %v", err)
	}
	if err := assetSvc.RevealAssetInFileManager(ctx, pngAssetID); err == nil || !strings.Contains(err.Error(), "找不到原图文件") {
		t.Fatalf("RevealAssetInFileManager(zh-CN) err = %v, want 找不到原图文件", err)
	}

	// Missing asset ID & non-existent file error localization on GetAssetPath / RevealAssetInFileManager.
	if _, err := assetSvc.GetAssetPath(ctx, 999999); err == nil {
		t.Fatal("expected error for missing asset ID")
	}
	if err := assetSvc.RevealAssetInFileManager(ctx, 999999); err == nil {
		t.Fatal("expected error revealing missing asset ID")
	}
}
