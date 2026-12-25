package media_test

import (
	"bytes"
	"context"
	"encoding/binary"
	"image"
	"image/color"
	"sync"
	"testing"

	"folio/internal/media"

	"github.com/gen2brain/webp"
)

func TestFileExtensionAndParseFormat(t *testing.T) {
	if got := media.FileExtension(media.FormatJPEG); got != ".jpg" {
		t.Fatalf("FileExtension(jpeg) = %q", got)
	}
	if got := media.FileExtension(media.FormatPNG); got != ".png" {
		t.Fatalf("FileExtension(png) = %q", got)
	}
	if got := media.FileExtension(media.FormatHEIC); got != ".heic" {
		t.Fatalf("FileExtension(heic) = %q", got)
	}
	if got := media.FileExtension(media.FormatWebP); got != ".webp" {
		t.Fatalf("FileExtension(webp) = %q", got)
	}

	for _, tc := range []struct {
		in   string
		want media.Format
		ok   bool
	}{
		{"jpeg", media.FormatJPEG, true},
		{".JPG", media.FormatJPEG, true},
		{"png", media.FormatPNG, true},
		{"heic", media.FormatHEIC, true},
		{"WebP", media.FormatWebP, true},
		{"tiff", "", false},
	} {
		got, ok := media.ParseFormat(tc.in)
		if ok != tc.ok || got != tc.want {
			t.Fatalf("ParseFormat(%q) = (%q, %v), want (%q, %v)", tc.in, got, ok, tc.want, tc.ok)
		}
	}
}

func TestFlattenAlphaOnWhite(t *testing.T) {
	src := image.NewNRGBA(image.Rect(0, 0, 4, 1))
	src.SetNRGBA(0, 0, color.NRGBA{R: 100, G: 50, B: 20, A: 255})
	src.SetNRGBA(1, 0, color.NRGBA{R: 10, G: 20, B: 30, A: 0})
	src.SetNRGBA(2, 0, color.NRGBA{R: 0, G: 0, B: 0, A: 128})
	src.SetNRGBA(3, 0, color.NRGBA{R: 255, G: 0, B: 0, A: 128})

	flat := media.FlattenAlphaOnWhite(src)
	if media.HasTransparentPixel(flat) {
		t.Fatal("expected flattened image to be completely opaque")
	}
	if got := flat.NRGBAAt(0, 0); got != (color.NRGBA{R: 100, G: 50, B: 20, A: 255}) {
		t.Fatalf("opaque pixel changed: %+v", got)
	}
	if got := flat.NRGBAAt(1, 0); got != (color.NRGBA{R: 255, G: 255, B: 255, A: 255}) {
		t.Fatalf("transparent pixel expected white, got %+v", got)
	}
	if got := flat.NRGBAAt(2, 0); got.R < 126 || got.R > 128 || got.A != 255 {
		t.Fatalf("50%% black over white expected ~127 gray, got %+v", got)
	}
	if got := flat.NRGBAAt(3, 0); got.R != 255 || got.G < 126 || got.G > 128 || got.B < 126 || got.B > 128 {
		t.Fatalf("50%% red over white expected ~(255,127,127), got %+v", got)
	}
	// Verify src was not mutated.
	if src.NRGBAAt(1, 0).A != 0 {
		t.Fatal("FlattenAlphaOnWhite mutated source alpha")
	}
}

func TestWebPEncodeDecodeAlphaAndConcurrency(t *testing.T) {
	backend := media.NewBackend()

	var hasWebP bool
	for _, f := range backend.SupportedFormats() {
		if f == media.FormatWebP {
			hasWebP = true
		}
	}
	if !hasWebP {
		t.Fatalf("expected FormatWebP in SupportedFormats(), got %v", backend.SupportedFormats())
	}

	// Opaque + alpha round-trip + zero RIFF metadata chunks.
	img := image.NewNRGBA(image.Rect(10, 10, 90, 70)) // non-zero Rect.Min tests offset normalization
	for y := 10; y < 70; y++ {
		for x := 10; x < 90; x++ {
			a := uint8(255)
			if x < 40 {
				a = 128
			}
			img.SetNRGBA(x, y, color.NRGBA{R: 210, G: 90, B: 40, A: a})
		}
	}

	encoded, err := backend.Encode(img, media.EncodeOptions{Format: media.FormatWebP, Quality: 90})
	if err != nil {
		t.Fatalf("Encode WebP: %v", err)
	}
	assertWebPStrippedRIFFChunks(t, encoded)

	decoded, err := webp.Decode(bytes.NewReader(encoded))
	if err != nil {
		t.Fatalf("webp.Decode: %v", err)
	}
	if decoded.Bounds().Dx() != 80 || decoded.Bounds().Dy() != 60 {
		t.Fatalf("decoded bounds = %v, want 80x60", decoded.Bounds())
	}
	_, decHasAlpha := media.ToNRGBA(decoded)
	if !decHasAlpha {
		t.Fatal("expected WebP round-trip to preserve alpha channel")
	}

	// Concurrent safety across 8 goroutines.
	var wg sync.WaitGroup
	errs := make(chan error, 16)
	for g := range 8 {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			for iter := range 2 {
				out, encErr := backend.Encode(img, media.EncodeOptions{
					Format:  media.FormatWebP,
					Quality: 75 + (id+iter)%20,
				})
				if encErr != nil {
					errs <- encErr
					return
				}
				assertWebPStrippedRIFFChunks(t, out)
			}
		}(g)
	}
	wg.Wait()
	close(errs)
	for e := range errs {
		t.Fatalf("concurrent WebP encode failed: %v", e)
	}
}

func assertWebPStrippedRIFFChunks(tb testing.TB, data []byte) {
	tb.Helper()
	if len(data) < 12 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WEBP" {
		tb.Fatalf("invalid WebP RIFF header (len=%d)", len(data))
	}
	off := 12
	for off+8 <= len(data) {
		fourCC := string(data[off : off+4])
		size := int(binary.LittleEndian.Uint32(data[off+4 : off+8]))
		switch fourCC {
		case "EXIF", "XMP ", "ICCP":
			tb.Fatalf("unexpected metadata/ICC RIFF chunk %q in stripped WebP output", fourCC)
		}
		padded := size + (size & 1)
		off += 8 + padded
	}
}

func TestEncodeDecodedHelper(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 32, 24))
	for y := range 24 {
		for x := range 32 {
			img.SetNRGBA(x, y, color.NRGBA{R: 80, G: 140, B: 200, A: 255})
		}
	}
	out, err := media.EncodeDecoded(media.NewBackend(), media.DecodedImage{Image: img, HasAlpha: false}, media.EncodeOptions{
		Format:  media.FormatJPEG,
		Quality: 85,
	})
	if err != nil || len(out) == 0 {
		t.Fatalf("EncodeDecoded failed: len=%d err=%v", len(out), err)
	}
	_ = context.Background()
}
