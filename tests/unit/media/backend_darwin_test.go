//go:build darwin

package media_test

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"math"
	"os"
	"path/filepath"
	"testing"

	"folio/internal/media"
	"folio/tests/testkit"
)

func TestDarwinWideGamut16BitPNGToSRGB(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	backend := media.NewBackend()

	for _, tc := range []struct {
		name      string
		csSym     string
		r, g, b   uint16
		expectPtn string
	}{
		{"display_p3", "kCGColorSpaceDisplayP3", 65535, 32768, 0, "P3"},
		{"adobe_rgb", "kCGColorSpaceAdobeRGB1998", 0, 50000, 15000, "Adobe"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := filepath.Join(dir, tc.name+".png")
			testkit.Write16BitWideGamutPNG(t, p, tc.csSym, 64, 48, tc.r, tc.g, tc.b)

			meta, err := backend.ReadMetadata(ctx, p)
			if err != nil {
				t.Fatalf("ReadMetadata: %v", err)
			}
			if meta.Width != 64 || meta.Height != 48 {
				t.Fatalf("expected 64x48, got %dx%d", meta.Width, meta.Height)
			}
			if meta.ColorSpace == "" {
				t.Fatal("expected non-empty ColorSpace")
			}

			dec, err := backend.Decode(ctx, p, media.DecodeOptions{})
			if err != nil {
				t.Fatalf("Decode: %v", err)
			}
			if dec.HasAlpha {
				t.Fatal("expected opaque HasAlpha=false")
			}
			c := dec.Image.NRGBAAt(32, 24)
			if c.A != 255 {
				t.Fatalf("expected alpha 255, got %d", c.A)
			}
			if c.R == 0 && c.G == 0 && c.B == 0 {
				t.Fatal("decoded black pixel unexpectedly")
			}
		})
	}
}

func TestDarwinPremultipliedAlphaUnpremultiply(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	p := filepath.Join(dir, "translucent.png")

	img := image.NewNRGBA(image.Rect(0, 0, 32, 32))
	for y := range 32 {
		for x := range 16 {
			img.SetNRGBA(x, y, color.NRGBA{R: 200, G: 100, B: 50, A: 128})
		}
	}

	backend := media.NewBackend()
	data, err := backend.Encode(img, media.EncodeOptions{Format: media.FormatPNG})
	if err != nil {
		t.Fatalf("Encode translucent PNG: %v", err)
	}
	if err := os.WriteFile(p, data, 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}

	dec, err := backend.Decode(ctx, p, media.DecodeOptions{})
	if err != nil {
		t.Fatalf("Decode translucent PNG: %v", err)
	}
	if !dec.HasAlpha {
		t.Fatal("expected HasAlpha=true for translucent PNG")
	}

	left := dec.Image.NRGBAAt(8, 16)
	if testkit.AbsDiff(left.R, 200) > 2 || testkit.AbsDiff(left.G, 100) > 2 || testkit.AbsDiff(left.B, 50) > 2 || testkit.AbsDiff(left.A, 128) > 1 {
		t.Fatalf("expected straight RGBA ~(200,100,50,128), got %+v", left)
	}
	right := dec.Image.NRGBAAt(24, 16)
	if right != (color.NRGBA{R: 0, G: 0, B: 0, A: 0}) {
		t.Fatalf("expected transparent right half (0,0,0,0), got %+v", right)
	}
}

func TestDarwinOrientations1To8AndFormats(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	backend := media.NewBackend()

	for orient := 1; orient <= 8; orient++ {
		p := filepath.Join(dir, "orient_"+string(rune('0'+orient))+".jpg")
		testkit.WriteOrientedJPEG(t, p, 40, 20, orient)

		meta, err := backend.ReadMetadata(ctx, p)
		if err != nil {
			t.Fatalf("orient %d ReadMetadata: %v", orient, err)
		}
		wantW, wantH := 40, 20
		if orient >= 5 {
			wantW, wantH = 20, 40
		}
		if meta.Orientation != orient {
			t.Fatalf("orient %d: meta.Orientation = %d", orient, meta.Orientation)
		}
		if meta.Width != wantW || meta.Height != wantH {
			t.Fatalf("orient %d: meta dims = %dx%d, want %dx%d", orient, meta.Width, meta.Height, wantW, wantH)
		}

		dec, err := backend.Decode(ctx, p, media.DecodeOptions{})
		if err != nil {
			t.Fatalf("orient %d Decode: %v", orient, err)
		}
		if dec.Image.Bounds().Dx() != wantW || dec.Image.Bounds().Dy() != wantH {
			t.Fatalf("orient %d: decoded dims = %dx%d, want %dx%d", orient, dec.Image.Bounds().Dx(), dec.Image.Bounds().Dy(), wantW, wantH)
		}
	}

	sample := image.NewNRGBA(image.Rect(0, 0, 80, 60))
	for y := range 60 {
		for x := range 80 {
			sample.SetNRGBA(x, y, color.NRGBA{R: 40, G: 160, B: 220, A: 255})
		}
	}
	for _, fmtCase := range []struct {
		ext string
		uti string
	}{
		{".heic", "public.heic"},
		{".tiff", "public.tiff"},
	} {
		p := filepath.Join(dir, "sample"+fmtCase.ext)
		testkit.WriteWithUTIAndProps(t, p, sample, fmtCase.uti, 0)
		meta, err := backend.ReadMetadata(ctx, p)
		if err != nil {
			t.Fatalf("%s ReadMetadata: %v", fmtCase.ext, err)
		}
		if meta.Width != 80 || meta.Height != 60 {
			t.Fatalf("%s expected 80x60, got %dx%d", fmtCase.ext, meta.Width, meta.Height)
		}
		dec, err := backend.Decode(ctx, p, media.DecodeOptions{MaxEdge: 40})
		if err != nil {
			t.Fatalf("%s Decode: %v", fmtCase.ext, err)
		}
		if dec.Image.Bounds().Dx() != 40 || dec.Image.Bounds().Dy() != 30 {
			t.Fatalf("%s expected 40x30 downscale, got %v", fmtCase.ext, dec.Image.Bounds())
		}
	}
}

func TestDarwinExifGPSExtractionAndMetadataStripping(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	backend := media.NewBackend()

	srcPath := filepath.Join(dir, "with_exif.jpg")
	testkit.WriteFixtureWithRichMetadata(t, srcPath, 100, 80)

	meta, err := backend.ReadMetadata(ctx, srcPath)
	if err != nil {
		t.Fatalf("ReadMetadata: %v", err)
	}
	if !meta.Make.Valid || meta.Make.String != "Fujifilm" {
		t.Fatalf("Make = %+v", meta.Make)
	}
	if !meta.Model.Valid || meta.Model.String != "X-T5" {
		t.Fatalf("Model = %+v", meta.Model)
	}
	if !meta.LensModel.Valid || meta.LensModel.String != "XF23mmF1.4 R LM WR" {
		t.Fatalf("LensModel = %+v", meta.LensModel)
	}
	if !meta.FocalLengthMM.Valid || math.Abs(meta.FocalLengthMM.Float64-23.0) > 0.01 {
		t.Fatalf("FocalLengthMM = %+v", meta.FocalLengthMM)
	}
	if !meta.FocalLength35MM.Valid || meta.FocalLength35MM.Int64 != 35 {
		t.Fatalf("FocalLength35MM = %+v", meta.FocalLength35MM)
	}
	if !meta.Aperture.Valid || math.Abs(meta.Aperture.Float64-2.8) > 0.01 {
		t.Fatalf("Aperture = %+v", meta.Aperture)
	}
	if !meta.ShutterSpeed.Valid || meta.ShutterSpeed.String != "1/250" {
		t.Fatalf("ShutterSpeed = %+v", meta.ShutterSpeed)
	}
	if !meta.ISO.Valid || meta.ISO.Int64 != 400 {
		t.Fatalf("ISO = %+v", meta.ISO)
	}
	if !meta.GPSLat.Valid || math.Abs(meta.GPSLat.Float64-35.0116) > 0.001 {
		t.Fatalf("GPSLat = %+v", meta.GPSLat)
	}
	if !meta.GPSLon.Valid || math.Abs(meta.GPSLon.Float64-(-135.7681)) > 0.001 {
		t.Fatalf("expected negative W GPSLon, got %+v", meta.GPSLon)
	}
	if !meta.CameraSerial.Valid || meta.CameraSerial.String != "BODY-12345" {
		t.Fatalf("CameraSerial = %+v", meta.CameraSerial)
	}
	if !meta.LensSerial.Valid || meta.LensSerial.String != "LENS-98765" {
		t.Fatalf("LensSerial = %+v", meta.LensSerial)
	}
	if !meta.CapturedAt.Valid {
		t.Fatal("expected CapturedAt valid")
	}

	dec, err := backend.Decode(ctx, srcPath, media.DecodeOptions{})
	if err != nil {
		t.Fatalf("Decode: %v", err)
	}
	for _, outFmt := range backend.SupportedFormats() {
		encoded, err := backend.Encode(dec.Image, media.EncodeOptions{Format: outFmt, Quality: 85})
		if err != nil {
			t.Fatalf("Encode(%s): %v", outFmt, err)
		}
		outPath := filepath.Join(dir, "stripped."+string(outFmt))
		if err := os.WriteFile(outPath, encoded, 0o600); err != nil {
			t.Fatalf("WriteFile: %v", err)
		}
		strippedMeta, err := backend.ReadMetadata(ctx, outPath)
		if err != nil {
			t.Fatalf("ReadMetadata(%s): %v", outFmt, err)
		}
		if strippedMeta.Make.Valid || strippedMeta.Model.Valid || strippedMeta.GPSLat.Valid || strippedMeta.CameraSerial.Valid || strippedMeta.CapturedAt.Valid {
			t.Fatalf("expected all EXIF/GPS/serial stripped for %s, got %+v", outFmt, strippedMeta)
		}
	}
}

func TestDarwinPreferEmbeddedThumbDecodeAndGenerateThumbHash(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	backend := media.NewBackend()

	jpgPath := filepath.Join(dir, "photo.jpg")
	orientPath := filepath.Join(dir, "oriented.jpg")
	pngPath := filepath.Join(dir, "p3.png")

	img := image.NewNRGBA(image.Rect(0, 0, 400, 240))
	for y := range 240 {
		for x := range 400 {
			img.SetNRGBA(x, y, color.NRGBA{R: 180, G: 90, B: 45, A: 255})
		}
	}
	testkit.WriteWithUTIAndProps(t, jpgPath, img, "public.jpeg", 0)
	testkit.WriteOrientedJPEG(t, orientPath, 240, 120, 6)
	testkit.Write16BitWideGamutPNG(t, pngPath, "kCGColorSpaceDisplayP3", 320, 200, 50000, 28000, 12000)

	decOrient, err := backend.Decode(ctx, orientPath, media.DecodeOptions{
		MaxEdge:             media.ThumbHashMaxEdge,
		PreferEmbeddedThumb: true,
	})
	if err != nil {
		t.Fatalf("Decode oriented PreferEmbeddedThumb: %v", err)
	}
	b := decOrient.Image.Bounds()
	if b.Dx() >= b.Dy() || max(b.Dx(), b.Dy()) > media.ThumbHashMaxEdge {
		t.Fatalf("expected rotated portrait bounds <=%d, got %v", media.ThumbHashMaxEdge, b)
	}

	for _, p := range []string{jpgPath, orientPath, pngPath} {
		hash, err := media.GenerateThumbHash(ctx, backend, p)
		if err != nil {
			t.Fatalf("GenerateThumbHash(%s): %v", p, err)
		}
		if hash == "" {
			t.Fatalf("expected non-empty ThumbHash for %s", p)
		}
	}
}

func TestDarwinLightboxPreviewWideGamutAndOrientation(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	thumbsDir := filepath.Join(t.TempDir(), "thumbs")
	backend := media.NewBackend()
	cache := media.NewThumbCache(thumbsDir)

	// 1. Wide-gamut 16-bit Display P3 PNG (>2560px) converts to <=2560px sRGB JPEG.
	p3Path := filepath.Join(dir, "wide_p3.png")
	testkit.Write16BitWideGamutPNG(t, p3Path, "kCGColorSpaceDisplayP3", 3000, 2000, 60000, 24000, 4000)
	infoP3, err := os.Stat(p3Path)
	if err != nil {
		t.Fatalf("Stat p3: %v", err)
	}
	resP3, err := cache.GenerateLightboxPreview(ctx, backend, media.PreviewGenerateOptions{
		SourcePath:  p3Path,
		UUID:        "22000000-0000-7000-8000-000000000001",
		Rev:         1,
		Format:      "png",
		SizeBytes:   infoP3.Size(),
		Width:       3000,
		Height:      2000,
		Orientation: 1,
		ColorSpace:  "Display P3",
	})
	if err != nil {
		t.Fatalf("GenerateLightboxPreview P3 PNG: %v", err)
	}
	if resP3.Format != media.FormatJPEG || resP3.Width != media.PreviewMaxEdge || resP3.Height != 1707 {
		t.Fatalf("unexpected P3 preview result: %+v", resP3)
	}
	metaP3, err := backend.ReadMetadata(ctx, resP3.Path)
	if err != nil {
		t.Fatalf("ReadMetadata P3 preview: %v", err)
	}
	if !media.IsSRGBColorSpace(metaP3.ColorSpace) {
		t.Fatalf("expected sRGB preview output color space, got %q", metaP3.ColorSpace)
	}

	// 2. Oriented JPEG (orientation 6) must re-encode upright instead of direct-copying.
	orientPath := filepath.Join(dir, "orient6.jpg")
	testkit.WriteOrientedJPEG(t, orientPath, 240, 120, 6)
	infoOrient, err := os.Stat(orientPath)
	if err != nil {
		t.Fatalf("Stat orient6: %v", err)
	}
	resOrient, err := cache.GenerateLightboxPreview(ctx, backend, media.PreviewGenerateOptions{
		SourcePath:  orientPath,
		UUID:        "22000000-0000-7000-8000-000000000002",
		Rev:         1,
		Format:      "jpeg",
		SizeBytes:   infoOrient.Size(),
		Width:       120,
		Height:      240,
		Orientation: 6,
		ColorSpace:  "sRGB",
	})
	if err != nil {
		t.Fatalf("GenerateLightboxPreview oriented JPEG: %v", err)
	}
	if resOrient.Width != 120 || resOrient.Height != 240 {
		t.Fatalf("expected upright 120x240 preview, got %dx%d", resOrient.Width, resOrient.Height)
	}
	metaOrient, err := backend.ReadMetadata(ctx, resOrient.Path)
	if err != nil {
		t.Fatalf("ReadMetadata oriented preview: %v", err)
	}
	if metaOrient.Orientation != 1 || metaOrient.Width != 120 || metaOrient.Height != 240 {
		t.Fatalf("expected normalized orientation=1 120x240, got %+v", metaOrient)
	}
}

func TestDarwinExportMetadataStrippingAlphaAndNeverUpscale(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	backend := media.NewBackend()

	// 1. Rich metadata JPEG -> all 4 formats strip EXIF/XMP/GPS/serials at container level too.
	richPath := filepath.Join(dir, "rich.jpg")
	testkit.WriteFixtureWithRichMetadata(t, richPath, 800, 600)

	decNoUpscale, err := backend.Decode(ctx, richPath, media.DecodeOptions{MaxEdge: 2560})
	if err != nil {
		t.Fatalf("Decode rich: %v", err)
	}
	if decNoUpscale.Image.Bounds().Dx() != 800 || decNoUpscale.Image.Bounds().Dy() != 600 {
		t.Fatalf("expected never-upscale 800x600, got %v", decNoUpscale.Image.Bounds())
	}

	decDownscale, err := backend.Decode(ctx, richPath, media.DecodeOptions{MaxEdge: 400})
	if err != nil {
		t.Fatalf("Decode downscale: %v", err)
	}
	if decDownscale.Image.Bounds().Dx() != 400 || decDownscale.Image.Bounds().Dy() != 300 {
		t.Fatalf("expected 400x300, got %v", decDownscale.Image.Bounds())
	}

	decFull, err := backend.Decode(ctx, richPath, media.DecodeOptions{MaxEdge: 0})
	if err != nil {
		t.Fatalf("Decode full: %v", err)
	}
	if decFull.Image.Bounds().Dx() != 800 || decFull.Image.Bounds().Dy() != 600 {
		t.Fatalf("expected full 800x600, got %v", decFull.Image.Bounds())
	}

	for _, outFmt := range backend.SupportedFormats() {
		encoded, err := media.EncodeDecoded(backend, decNoUpscale, media.EncodeOptions{Format: outFmt, Quality: 90})
		if err != nil {
			t.Fatalf("Encode(%s): %v", outFmt, err)
		}
		outPath := filepath.Join(dir, "out"+media.FileExtension(outFmt))
		if err := os.WriteFile(outPath, encoded, 0o600); err != nil {
			t.Fatalf("WriteFile(%s): %v", outFmt, err)
		}
		meta, err := backend.ReadMetadata(ctx, outPath)
		if err != nil {
			t.Fatalf("ReadMetadata(%s): %v", outFmt, err)
		}
		if meta.Make.Valid || meta.Model.Valid || meta.LensModel.Valid || meta.GPSLat.Valid || meta.CameraSerial.Valid || meta.LensSerial.Valid || meta.CapturedAt.Valid {
			t.Fatalf("metadata leaked in %s: %+v", outFmt, meta)
		}
		switch outFmt {
		case media.FormatPNG:
			testkit.AssertPNGNoTextOrExifChunks(t, encoded)
		case media.FormatJPEG:
			testkit.AssertJPEGNoExifOrXMP(t, encoded)
		case media.FormatHEIC:
			for _, forbidden := range []string{"BODY-12345", "LENS-98765", "XF23mmF1.4", "Fujifilm"} {
				if bytes.Contains(encoded, []byte(forbidden)) {
					t.Fatalf("HEIC output leaked %q", forbidden)
				}
			}
		case media.FormatWebP:
			testkit.AssertWebPNoMetadataChunks(t, encoded)
		}
	}

	// 2. Transparent PNG -> JPEG flattens onto white (not black), while PNG/HEIC/WebP preserve alpha.
	alphaImg := image.NewNRGBA(image.Rect(0, 0, 64, 64))
	for y := range 64 {
		for x := range 64 {
			if x < 32 {
				alphaImg.SetNRGBA(x, y, color.NRGBA{R: 0, G: 0, B: 0, A: 0})
			} else {
				alphaImg.SetNRGBA(x, y, color.NRGBA{R: 200, G: 40, B: 40, A: 128})
			}
		}
	}
	alphaSrc := filepath.Join(dir, "alpha.png")
	alphaPNGBytes, err := backend.Encode(alphaImg, media.EncodeOptions{Format: media.FormatPNG})
	if err != nil {
		t.Fatalf("Encode alphaSrc: %v", err)
	}
	if err := os.WriteFile(alphaSrc, alphaPNGBytes, 0o600); err != nil {
		t.Fatalf("WriteFile alphaSrc: %v", err)
	}
	decAlpha, err := backend.Decode(ctx, alphaSrc, media.DecodeOptions{})
	if err != nil {
		t.Fatalf("Decode alphaSrc: %v", err)
	}
	if !decAlpha.HasAlpha {
		t.Fatal("expected alphaSrc to decode with HasAlpha=true")
	}

	jpgBytes, err := media.EncodeDecoded(backend, decAlpha, media.EncodeOptions{Format: media.FormatJPEG, Quality: 95})
	if err != nil {
		t.Fatalf("Encode alpha -> JPEG: %v", err)
	}
	jpgPath := filepath.Join(dir, "alpha_flat.jpg")
	if err := os.WriteFile(jpgPath, jpgBytes, 0o600); err != nil {
		t.Fatalf("WriteFile jpgPath: %v", err)
	}
	decJPG, err := backend.Decode(ctx, jpgPath, media.DecodeOptions{})
	if err != nil {
		t.Fatalf("Decode alpha_flat.jpg: %v", err)
	}
	bgPixel := decJPG.Image.NRGBAAt(16, 32)
	if bgPixel.R < 245 || bgPixel.G < 245 || bgPixel.B < 245 {
		t.Fatalf("expected white-matted transparent pixel in JPEG, got %+v", bgPixel)
	}

	heicBytes, err := media.EncodeDecoded(backend, decAlpha, media.EncodeOptions{Format: media.FormatHEIC, Quality: 90})
	if err != nil {
		t.Fatalf("Encode alpha -> HEIC: %v", err)
	}
	heicPath := filepath.Join(dir, "alpha.heic")
	if err := os.WriteFile(heicPath, heicBytes, 0o600); err != nil {
		t.Fatalf("WriteFile heicPath: %v", err)
	}
	decHEIC, err := backend.Decode(ctx, heicPath, media.DecodeOptions{})
	if err != nil {
		t.Fatalf("Decode alpha.heic: %v", err)
	}
	if !decHEIC.HasAlpha {
		t.Fatal("expected HEIC export to preserve alpha channel")
	}
}
