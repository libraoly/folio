package export_test

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"folio/internal/export"
	"folio/internal/media"
)

func TestValidateTemplateAndRenderFilename(t *testing.T) {
	for _, bad := range []string{
		"{unclosed",
		"abc}",
		"{nested{name}}",
		"{unknown}",
		strings.Repeat("a", 201),
	} {
		if err := export.ValidateTemplate(bad); !errors.Is(err, export.ErrInvalidTemplate) {
			t.Fatalf("expected ErrInvalidTemplate for %q, got %v", bad, err)
		}
	}

	ts := time.Date(2026, 10, 15, 9, 30, 0, 0, time.UTC)
	item := export.Item{
		AssetID:         1,
		Filename:        "L1040892.DNG",
		Title:           "秋日:川西/新都桥",
		CapturedAt:      &ts,
		CollectionTitle: "川西秋色",
		Index:           4,
		Total:           120,
	}

	got, err := export.RenderFilename("{seq}_{date}_{collection}_{title}_{name}", item, media.FormatWebP)
	if err != nil {
		t.Fatalf("RenderFilename rich: %v", err)
	}
	if got != "004_20261015_川西秋色_秋日_川西_新都桥_L1040892.webp" {
		t.Fatalf("unexpected rendered filename: %q", got)
	}

	// Empty optional tokens collapse separators cleanly without leaving double underscores.
	noMeta := export.Item{
		AssetID:  2,
		Filename: "IMG__001.PNG",
		Index:    2,
		Total:    5,
	}
	gotEmpty, err := export.RenderFilename("{collection}_{title}_{seq}_{name}_{date}", noMeta, media.FormatJPEG)
	if err != nil {
		t.Fatalf("RenderFilename empty optional tokens: %v", err)
	}
	if gotEmpty != "002_IMG__001.jpg" {
		t.Fatalf("expected 002_IMG__001.jpg, got %q", gotEmpty)
	}

	// Windows reserved stem protection + empty-stem fallback.
	reserved := export.Item{AssetID: 3, Filename: "CON.jpg", Index: 1, Total: 1}
	gotReserved, err := export.RenderFilename("{name}", reserved, media.FormatPNG)
	if err != nil {
		t.Fatalf("RenderFilename reserved: %v", err)
	}
	if gotReserved != "_CON.png" {
		t.Fatalf("expected _CON.png, got %q", gotReserved)
	}

	onlyEmpty := export.Item{AssetID: 4, Filename: "...", Index: 7, Total: 12}
	gotFallback, err := export.RenderFilename("{title}", onlyEmpty, media.FormatHEIC)
	if err != nil {
		t.Fatalf("RenderFilename fallback: %v", err)
	}
	if gotFallback != "photo_007.heic" {
		t.Fatalf("expected photo_007.heic, got %q", gotFallback)
	}
}

func TestResolveOutputPathCollisions(t *testing.T) {
	dest := t.TempDir()
	existing := filepath.Join(dest, "photo.jpg")
	if err := os.WriteFile(existing, []byte("old"), 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}

	// 1. Suffix policy avoids disk file and case-insensitive batch duplicates.
	claimed := make(map[string]struct{})
	p1, skip1, err := export.ResolveOutputPath(dest, "photo.jpg", claimed, export.CollisionSuffix)
	if err != nil || skip1 || filepath.Base(p1) != "photo-1.jpg" {
		t.Fatalf("suffix disk collision: p=%q skip=%v err=%v", p1, skip1, err)
	}
	p2, skip2, err := export.ResolveOutputPath(dest, "PHOTO-1.JPG", claimed, export.CollisionSuffix)
	if err != nil || skip2 || filepath.Base(p2) != "PHOTO-1-1.JPG" {
		t.Fatalf("suffix case-insensitive batch collision: p=%q skip=%v err=%v", p2, skip2, err)
	}

	// 2. Skip policy skips existing disk file and batch duplicates.
	claimedSkip := make(map[string]struct{})
	_, skipDisk, err := export.ResolveOutputPath(dest, "photo.jpg", claimedSkip, export.CollisionSkip)
	if err != nil || !skipDisk {
		t.Fatalf("expected skip on existing file, got skip=%v err=%v", skipDisk, err)
	}
	pNew, skipNew, err := export.ResolveOutputPath(dest, "fresh.jpg", claimedSkip, export.CollisionSkip)
	if err != nil || skipNew || filepath.Base(pNew) != "fresh.jpg" {
		t.Fatalf("expected fresh.jpg not skipped, got p=%q skip=%v err=%v", pNew, skipNew, err)
	}

	// 3. Overwrite policy overwrites disk file for first batch item, suffixes second batch collision.
	claimedOvr := make(map[string]struct{})
	pOvr1, skipOvr1, err := export.ResolveOutputPath(dest, "photo.jpg", claimedOvr, export.CollisionOverwrite)
	if err != nil || skipOvr1 || pOvr1 != existing {
		t.Fatalf("expected overwrite target %q, got %q skip=%v err=%v", existing, pOvr1, skipOvr1, err)
	}
	pOvr2, skipOvr2, err := export.ResolveOutputPath(dest, "photo.jpg", claimedOvr, export.CollisionOverwrite)
	if err != nil || skipOvr2 || filepath.Base(pOvr2) != "photo-1.jpg" {
		t.Fatalf("expected batch sibling under overwrite to suffix to photo-1.jpg, got %q skip=%v err=%v", pOvr2, skipOvr2, err)
	}
}

func TestValidateOptionsCheckWritableAndExportItemAtomic(t *testing.T) {
	ctx := context.Background()
	backend := media.NewBackend()
	srcDir := t.TempDir()
	dstDir := t.TempDir()

	srcPath := filepath.Join(srcDir, "source.png")
	srcImg := image.NewNRGBA(image.Rect(0, 0, 120, 80))
	for y := range 80 {
		for x := range 120 {
			srcImg.SetNRGBA(x, y, color.NRGBA{R: 200, G: 120, B: 60, A: 255})
		}
	}
	rawPNG, err := backend.Encode(srcImg, media.EncodeOptions{Format: media.FormatPNG})
	if err != nil {
		t.Fatalf("Encode source PNG: %v", err)
	}
	if err := os.WriteFile(srcPath, rawPNG, 0o600); err != nil {
		t.Fatalf("WriteFile source: %v", err)
	}

	opts, err := export.ValidateOptions(export.Options{
		Format:          media.FormatWebP,
		ScalePercent:    50,
		DestinationDir:  dstDir,
		CollisionPolicy: export.CollisionSuffix,
	}, backend.SupportedFormats())
	if err != nil {
		t.Fatalf("ValidateOptions: %v", err)
	}
	if opts.Quality != 85 || opts.ScalePercent != 50 || opts.FilenameTemplate != "{name}" {
		t.Fatalf("unexpected normalized defaults: %+v", opts)
	}
	if err := export.CheckDestinationWritable(opts.DestinationDir); err != nil {
		t.Fatalf("CheckDestinationWritable: %v", err)
	}

	if _, err := export.ValidateOptions(export.Options{
		Format:         media.FormatJPEG,
		ScalePercent:   5,
		DestinationDir: dstDir,
	}, backend.SupportedFormats()); !errors.Is(err, export.ErrInvalidScale) {
		t.Fatalf("expected ErrInvalidScale for scale 5, got %v", err)
	}
	if _, err := export.ValidateOptions(export.Options{
		Format:         media.FormatJPEG,
		ScalePercent:   150,
		DestinationDir: dstDir,
	}, backend.SupportedFormats()); !errors.Is(err, export.ErrInvalidScale) {
		t.Fatalf("expected ErrInvalidScale for scale 150, got %v", err)
	}

	if defDir := export.DefaultDestinationDir(); defDir != "" {
		info, statErr := os.Stat(defDir)
		if statErr != nil || !info.IsDir() {
			t.Fatalf("DefaultDestinationDir returned invalid dir %q: %v", defDir, statErr)
		}
	}

	outPath := filepath.Join(dstDir, "source.webp")
	written, err := export.ExportItem(ctx, backend, export.Item{
		AssetID:    1,
		SourcePath: srcPath,
		Filename:   "source.png",
		Index:      1,
		Total:      1,
	}, outPath, opts)
	if err != nil || written <= 0 {
		t.Fatalf("ExportItem: written=%d err=%v", written, err)
	}

	// Verify source file is completely untouched.
	afterSrc, err := os.ReadFile(srcPath) // #nosec G304 -- reading test fixture in t.TempDir().
	if err != nil || !bytes.Equal(afterSrc, rawPNG) {
		t.Fatalf("source file was modified or unreadable: err=%v", err)
	}

	// Verify canceled context leaves no partial or temp files.
	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	cancelOut := filepath.Join(dstDir, "canceled.webp")
	if _, err := export.ExportItem(canceledCtx, backend, export.Item{
		AssetID:    2,
		SourcePath: srcPath,
		Filename:   "source.png",
		Index:      1,
		Total:      1,
	}, cancelOut, opts); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled, got %v", err)
	}
	entries, err := os.ReadDir(dstDir)
	if err != nil {
		t.Fatalf("ReadDir dstDir: %v", err)
	}
	for _, e := range entries {
		if e.Name() != "source.webp" {
			t.Fatalf("unexpected leftover file after canceled export: %s", e.Name())
		}
	}
}
