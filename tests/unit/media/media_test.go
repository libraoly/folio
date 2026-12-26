package media_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"

	"folio/internal/media"

	"go.n16f.net/thumbhash"
)

func TestFormatShutterSpeedAndParseExifDateTime(t *testing.T) {
	cases := []struct {
		sec  float64
		want string
	}{
		{0.004, "1/250"},
		{0.001, "1/1000"},
		{0.5, "1/2"},
		{0.8, "0.8s"},
		{1.0, "1s"},
		{2.5, "2.5s"},
		{0, ""},
	}
	for _, tc := range cases {
		if got := media.FormatShutterSpeed(tc.sec); got != tc.want {
			t.Fatalf("FormatShutterSpeed(%v) = %q, want %q", tc.sec, got, tc.want)
		}
	}

	ts, ok := media.ParseExifDateTime("2026:11:08 14:30:05", "+09:00")
	if !ok {
		t.Fatal("expected ParseExifDateTime with offset to succeed")
	}
	want := time.Date(2026, 11, 8, 5, 30, 5, 0, time.UTC).UnixNano()
	if ts != want {
		t.Fatalf("ParseExifDateTime(+09:00) = %d, want %d", ts, want)
	}

	tsISO, ok := media.ParseExifDateTime("2026-11-08T14:30:05Z", "")
	if !ok || tsISO != time.Date(2026, 11, 8, 14, 30, 5, 0, time.UTC).UnixNano() {
		t.Fatalf("ParseExifDateTime(ISO) = %d ok=%v", tsISO, ok)
	}
}

func TestParseExifDateTimeEdgeCases(t *testing.T) {
	valid := []struct {
		raw, offset string
		want        time.Time
	}{
		{"2026:10:15 14:30:05", "", time.Date(2026, 10, 15, 14, 30, 5, 0, time.UTC)},
		{"  2026:10:15 14:30:05  ", " +09:00 ", time.Date(2026, 10, 15, 5, 30, 5, 0, time.UTC)},
		{"2026:10:15 14:30:05", "-0430", time.Date(2026, 10, 15, 19, 0, 5, 0, time.UTC)},
		{"2026-10-15T14:30:05Z", "", time.Date(2026, 10, 15, 14, 30, 5, 0, time.UTC)},
		{"2026-10-15T14:30:05.250000+02:00", "", time.Date(2026, 10, 15, 12, 30, 5, 250_000_000, time.UTC)},
		{"2026-10-15 14:30:05", "Z", time.Date(2026, 10, 15, 14, 30, 5, 0, time.UTC)},
	}
	for _, tc := range valid {
		got, ok := media.ParseExifDateTime(tc.raw, tc.offset)
		if !ok || got != tc.want.UnixNano() {
			t.Fatalf("ParseExifDateTime(%q, %q) = (%d, %v), want (%d, true)", tc.raw, tc.offset, got, ok, tc.want.UnixNano())
		}
	}

	invalid := [][2]string{
		{"", ""},
		{"0000:00:00 00:00:00", ""},
		{"2026:13:45 25:61:00", ""},
		{"not-a-date", ""},
		{"2026:10:15", ""},
	}
	for _, tc := range invalid {
		if got, ok := media.ParseExifDateTime(tc[0], tc[1]); ok || got != 0 {
			t.Fatalf("expected ParseExifDateTime(%q, %q) to fail, got (%d, %v)", tc[0], tc[1], got, ok)
		}
	}
}

func TestFlattenAlphaOnWhiteExhaustive(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 256, 256))
	for a := range 256 {
		for c := range 256 {
			off := img.PixOffset(c, a)
			img.Pix[off] = uint8(c)
			img.Pix[off+1] = uint8(255 - c)
			img.Pix[off+2] = uint8((c * 7) & 0xff)
			img.Pix[off+3] = uint8(a)
		}
	}

	flat := media.FlattenAlphaOnWhite(img)
	exactWhiteBlend := func(c, a uint8) uint8 {
		return uint8((uint32(c)*uint32(a) + 255*uint32(255-a) + 127) / 255) // #nosec G115 -- blend math bounded in [0, 255].
	}

	for a := range 256 {
		for c := range 256 {
			off := flat.PixOffset(c, a)
			wantR := exactWhiteBlend(uint8(c), uint8(a))
			wantG := exactWhiteBlend(uint8(255-c), uint8(a))
			wantB := exactWhiteBlend(uint8((c*7)&0xff), uint8(a))
			if flat.Pix[off] != wantR || flat.Pix[off+1] != wantG || flat.Pix[off+2] != wantB || flat.Pix[off+3] != 255 {
				t.Fatalf("pixel (%d,%d) got RGBA=(%d,%d,%d,%d), want (%d,%d,%d,255)",
					c, a, flat.Pix[off], flat.Pix[off+1], flat.Pix[off+2], flat.Pix[off+3],
					wantR, wantG, wantB)
			}
		}
	}
}

func TestEncodeThumbHashRoundTrip(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 300, 200))
	for y := 0; y < 200; y++ {
		for x := 0; x < 300; x++ {
			img.SetNRGBA(x, y, color.NRGBA{R: 190, G: 110, B: 70, A: 255})
		}
	}

	b64 := media.EncodeThumbHash(img)
	if b64 == "" {
		t.Fatal("expected non-empty thumbhash")
	}
	raw, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		t.Fatalf("DecodeString: %v", err)
	}
	decoded, err := thumbhash.DecodeImage(raw)
	if err != nil {
		t.Fatalf("thumbhash.DecodeImage: %v", err)
	}
	if decoded.Bounds().Dx() <= decoded.Bounds().Dy() {
		t.Fatalf("expected landscape thumbhash decoded bounds, got %v", decoded.Bounds())
	}
}

func TestGenerateThumbHashLightweightWithoutCache(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	src := filepath.Join(dir, "sample.png")
	writeSolidPNG(t, src, 600, 400, color.NRGBA{R: 50, G: 130, B: 210, A: 255})

	backend := media.NewBackend()
	b64, err := media.GenerateThumbHash(ctx, backend, src)
	if err != nil {
		t.Fatalf("GenerateThumbHash: %v", err)
	}
	if b64 == "" {
		t.Fatal("expected non-empty thumbhash")
	}

	raw, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		t.Fatalf("DecodeString: %v", err)
	}
	decoded, err := thumbhash.DecodeImage(raw)
	if err != nil {
		t.Fatalf("thumbhash.DecodeImage: %v", err)
	}
	if decoded.Bounds().Dx() <= decoded.Bounds().Dy() {
		t.Fatalf("expected landscape thumbhash decoded bounds, got %v", decoded.Bounds())
	}

	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != 1 {
		t.Fatalf("expected no extra files written in %s, got %d entries err=%v", dir, len(entries), err)
	}
}

func TestThumbCacheGenerateLRUAndPurge(t *testing.T) {
	ctx := context.Background()
	srcDir := t.TempDir()
	thumbsDir := filepath.Join(t.TempDir(), "thumbs")
	if err := os.MkdirAll(thumbsDir, 0o750); err != nil {
		t.Fatalf("MkdirAll thumbsDir: %v", err)
	}

	srcA := filepath.Join(srcDir, "opaque.png")
	srcB := filepath.Join(srcDir, "alpha.png")
	writeSolidPNG(t, srcA, 1600, 1200, color.NRGBA{R: 200, G: 60, B: 40, A: 255})
	writeSolidPNG(t, srcB, 1200, 1600, color.NRGBA{R: 40, G: 140, B: 200, A: 128})

	backend := media.NewBackend()
	cache := media.NewThumbCache(thumbsDir)

	uuidA := "01950000-0000-7000-8000-000000000001"
	uuidB := "01950000-0000-7000-8000-000000000002"
	resA, err := cache.GenerateGridThumb(ctx, backend, srcA, uuidA, 1)
	if err != nil {
		t.Fatalf("GenerateGridThumb A: %v", err)
	}
	resB, err := cache.GenerateGridThumb(ctx, backend, srcB, uuidB, 1)
	if err != nil {
		t.Fatalf("GenerateGridThumb B: %v", err)
	}

	for _, r := range []media.ThumbResult{resA, resB} {
		if r.Thumbhash == "" {
			t.Fatalf("missing thumbhash on %+v", r)
		}
		if max(r.Width, r.Height) != media.GridThumbMaxEdge {
			t.Fatalf("expected long edge %d, got %dx%d", media.GridThumbMaxEdge, r.Width, r.Height)
		}
	}
	if resA.Format != media.FormatJPEG {
		t.Fatalf("expected opaque source to cache as JPEG, got %s", resA.Format)
	}
	if resB.Format != media.FormatPNG {
		t.Fatalf("expected translucent source to cache as PNG, got %s", resB.Format)
	}

	stats, err := cache.Stats(ctx)
	if err != nil {
		t.Fatalf("Stats: %v", err)
	}
	if stats.FileCount != 2 || stats.TotalBytes != resA.SizeBytes+resB.SizeBytes {
		t.Fatalf("unexpected Stats %+v, want count=2 bytes=%d", stats, resA.SizeBytes+resB.SizeBytes)
	}

	// Temporary files in shard directories must not be counted by Stats.
	tmpFile := filepath.Join(filepath.Dir(resA.Path), ".tmp-ignored")
	if err := os.WriteFile(tmpFile, []byte("ignore"), 0o600); err != nil {
		t.Fatalf("WriteFile tmp: %v", err)
	}
	defer func() { _ = os.Remove(tmpFile) }()

	totalSize, err := cache.TotalSize(ctx)
	if err != nil {
		t.Fatalf("TotalSize: %v", err)
	}
	if totalSize != resA.SizeBytes+resB.SizeBytes {
		t.Fatalf("expected TotalSize %d, got %d", resA.SizeBytes+resB.SizeBytes, totalSize)
	}

	canceledCtx, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := cache.EnforceCap(canceledCtx, 0); !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled from EnforceCap, got %v", err)
	}

	// Make A newer than B, then enforce cap so only A survives.
	oldTime := time.Now().Add(-time.Hour)
	if err := os.Chtimes(resB.Path, oldTime, oldTime); err != nil {
		t.Fatalf("Chtimes old: %v", err)
	}
	if err := cache.Touch(resA.Path); err != nil {
		t.Fatalf("Touch newer: %v", err)
	}

	evicted, err := cache.EnforceCap(ctx, resA.SizeBytes)
	if err != nil {
		t.Fatalf("EnforceCap: %v", err)
	}
	if evicted.RemovedFiles != 1 {
		t.Fatalf("expected 1 evicted file, got %+v", evicted)
	}
	if _, err := os.Stat(resA.Path); err != nil {
		t.Fatalf("expected newer thumb to remain: %v", err)
	}
	if _, err := os.Stat(resB.Path); !os.IsNotExist(err) {
		t.Fatalf("expected older thumb to be evicted, err=%v", err)
	}

	if err := cache.InvalidateAsset(uuidA); err != nil {
		t.Fatalf("InvalidateAsset: %v", err)
	}
	if _, err := os.Stat(resA.Path); !os.IsNotExist(err) {
		t.Fatalf("expected invalidated thumb removed, err=%v", err)
	}

	// Verify batched InvalidateAssets removes multiple shards while keeping sibling assets intact.
	uuidC := "aa000000-0000-7000-8000-000000000003"
	uuidD := "bb000000-0000-7000-8000-000000000004"
	uuidKeep := "aa000000-0000-7000-8000-000000000005"
	resC, err := cache.GenerateGridThumb(ctx, backend, srcA, uuidC, 1)
	if err != nil {
		t.Fatalf("GenerateGridThumb C: %v", err)
	}
	resD, err := cache.GenerateGridThumb(ctx, backend, srcA, uuidD, 1)
	if err != nil {
		t.Fatalf("GenerateGridThumb D: %v", err)
	}
	resKeep, err := cache.GenerateGridThumb(ctx, backend, srcA, uuidKeep, 1)
	if err != nil {
		t.Fatalf("GenerateGridThumb keep: %v", err)
	}
	if err := cache.InvalidateAssets([]string{uuidC, uuidD}); err != nil {
		t.Fatalf("InvalidateAssets: %v", err)
	}
	for _, removed := range []string{resC.Path, resD.Path} {
		if _, err := os.Stat(removed); !os.IsNotExist(err) {
			t.Fatalf("expected %s removed, err=%v", removed, err)
		}
	}
	if _, err := os.Stat(resKeep.Path); err != nil {
		t.Fatalf("expected sibling %s preserved: %v", resKeep.Path, err)
	}

	// Regenerate and verify Purge removes children while keeping thumbsDir itself.
	if _, err := cache.GenerateGridThumb(ctx, backend, srcA, uuidA, 2); err != nil {
		t.Fatalf("GenerateGridThumb: %v", err)
	}
	if err := cache.Purge(); err != nil {
		t.Fatalf("Purge: %v", err)
	}
	if _, err := os.Stat(thumbsDir); err != nil {
		t.Fatalf("expected thumbsDir itself to remain after Purge: %v", err)
	}
	entries, err := os.ReadDir(thumbsDir)
	if err != nil || len(entries) != 0 {
		t.Fatalf("expected empty thumbsDir after Purge, got %d entries err=%v", len(entries), err)
	}
}

func writeSolidPNG(t *testing.T, path string, w, h int, c color.NRGBA) {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetNRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode %s: %v", path, err)
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o600); err != nil {
		t.Fatalf("WriteFile %s: %v", path, err)
	}
}

func TestThumbCacheGenerateLightboxPreview(t *testing.T) {
	ctx := context.Background()
	srcDir := t.TempDir()
	thumbsDir := filepath.Join(t.TempDir(), "thumbs")
	if err := os.MkdirAll(thumbsDir, 0o750); err != nil {
		t.Fatalf("MkdirAll thumbsDir: %v", err)
	}

	backend := media.NewBackend()
	cache := media.NewThumbCache(thumbsDir)

	// 1. Large opaque PNG (>2560px) downscales to <=2560px JPEG.
	largePNG := filepath.Join(srcDir, "large.png")
	writeSolidPNG(t, largePNG, 3200, 1600, color.NRGBA{R: 180, G: 80, B: 50, A: 255})
	resLarge, err := cache.GenerateLightboxPreview(ctx, backend, media.PreviewGenerateOptions{
		SourcePath:  largePNG,
		UUID:        "11000000-0000-7000-8000-000000000001",
		Rev:         1,
		Format:      "png",
		SizeBytes:   1024,
		Width:       3200,
		Height:      1600,
		Orientation: 1,
		ColorSpace:  "sRGB",
	})
	if err != nil {
		t.Fatalf("GenerateLightboxPreview large PNG: %v", err)
	}
	if resLarge.Format != media.FormatJPEG || resLarge.Width != media.PreviewMaxEdge || resLarge.Height != 1280 {
		t.Fatalf("unexpected large PNG preview result: %+v", resLarge)
	}
	if resLarge.Thumbhash != "" {
		t.Fatalf("expected empty Thumbhash for preview generation, got %q", resLarge.Thumbhash)
	}

	// 2. Alpha PNG preserves transparency as PNG and never upscales smaller images.
	alphaPNG := filepath.Join(srcDir, "alpha.png")
	writeSolidPNG(t, alphaPNG, 640, 480, color.NRGBA{R: 40, G: 140, B: 200, A: 120})
	resAlpha, err := cache.GenerateLightboxPreview(ctx, backend, media.PreviewGenerateOptions{
		SourcePath:  alphaPNG,
		UUID:        "11000000-0000-7000-8000-000000000002",
		Rev:         1,
		Format:      "png",
		SizeBytes:   512,
		Width:       640,
		Height:      480,
		Orientation: 1,
		ColorSpace:  "sRGB",
	})
	if err != nil {
		t.Fatalf("GenerateLightboxPreview alpha PNG: %v", err)
	}
	if resAlpha.Format != media.FormatPNG || resAlpha.Width != 640 || resAlpha.Height != 480 {
		t.Fatalf("unexpected alpha PNG preview result: %+v", resAlpha)
	}

	// 3. In-threshold sRGB JPEG and WebP are direct-copied byte-identically.
	srgbJPG := filepath.Join(srcDir, "srgb.jpg")
	img := image.NewNRGBA(image.Rect(0, 0, 800, 600))
	var jpgBuf bytes.Buffer
	if err := jpeg.Encode(&jpgBuf, img, &jpeg.Options{Quality: 92}); err != nil {
		t.Fatalf("jpeg.Encode: %v", err)
	}
	if err := os.WriteFile(srgbJPG, jpgBuf.Bytes(), 0o600); err != nil {
		t.Fatalf("WriteFile jpg: %v", err)
	}
	resJPG, err := cache.GenerateLightboxPreview(ctx, backend, media.PreviewGenerateOptions{
		SourcePath:  srgbJPG,
		UUID:        "11000000-0000-7000-8000-000000000003",
		Rev:         1,
		Format:      "jpeg",
		SizeBytes:   int64(jpgBuf.Len()),
		Width:       800,
		Height:      600,
		Orientation: 1,
		ColorSpace:  "sRGB IEC61966-2.1",
	})
	if err != nil {
		t.Fatalf("GenerateLightboxPreview direct-copy JPEG: %v", err)
	}
	copiedJPG, err := os.ReadFile(resJPG.Path)
	if err != nil || !bytes.Equal(copiedJPG, jpgBuf.Bytes()) {
		t.Fatalf("expected byte-identical direct copy for sRGB JPEG, err=%v", err)
	}

	fakeWebP := filepath.Join(srcDir, "srgb.webp")
	webpBytes := []byte("RIFF\x18\x00\x00\x00WEBPVP8 \x0c\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00")
	if err := os.WriteFile(fakeWebP, webpBytes, 0o600); err != nil {
		t.Fatalf("WriteFile webp: %v", err)
	}
	resWebP, err := cache.GenerateLightboxPreview(ctx, backend, media.PreviewGenerateOptions{
		SourcePath:  fakeWebP,
		UUID:        "11000000-0000-7000-8000-000000000004",
		Rev:         1,
		Format:      "webp",
		SizeBytes:   int64(len(webpBytes)),
		Width:       1200,
		Height:      800,
		Orientation: 1,
		ColorSpace:  "sRGB",
	})
	if err != nil {
		t.Fatalf("GenerateLightboxPreview direct-copy WebP: %v", err)
	}
	if resWebP.Format != media.FormatWebP {
		t.Fatalf("expected FormatWebP, got %s", resWebP.Format)
	}
	copiedWebP, err := os.ReadFile(resWebP.Path)
	if err != nil || !bytes.Equal(copiedWebP, webpBytes) {
		t.Fatalf("expected byte-identical direct copy for sRGB WebP, err=%v", err)
	}

	// 4. ColorSpace check rejects wide-gamut profiles from direct copy.
	if media.IsSRGBColorSpace("Display P3") || media.IsSRGBColorSpace("Adobe RGB (1998)") || media.IsSRGBColorSpace("ProPhoto RGB") {
		t.Fatal("expected wide-gamut color spaces not to match IsSRGBColorSpace")
	}
	if !media.IsSRGBColorSpace("sRGB") || !media.IsSRGBColorSpace("sRGB IEC61966-2.1") || !media.IsSRGBColorSpace("") {
		t.Fatal("expected sRGB and empty baseline to match IsSRGBColorSpace")
	}
}

func TestUnpremulLUTExactness(t *testing.T) {
	for a := 1; a < 255; a++ {
		scale := uint64(media.UnpremulScaleLUT[a])
		bias := uint64(media.UnpremulBiasLUT[a])
		for c := range 256 {
			got := (uint64(c)*scale + bias) >> 24
			if got > 255 {
				got = 255
			}
			if c <= a {
				want := uint64((uint32(c)*255 + uint32(a)/2) / uint32(a))
				if got != want {
					t.Fatalf("unpremul(c=%d, a=%d) = %d, want %d", c, a, got, want)
				}
				if gotFn := media.UnpremultiplyByte(uint8(c), uint8(a)); uint64(gotFn) != want {
					t.Fatalf("UnpremultiplyByte(c=%d, a=%d) = %d, want %d", c, a, gotFn, want)
				}
			} else if got != 255 {
				t.Fatalf("ringing unpremul(c=%d, a=%d) = %d, want saturated 255", c, a, got)
			}
		}
	}
}
