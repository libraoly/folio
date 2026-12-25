//go:build darwin

package media

import (
	"context"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func BenchmarkGenerateGridThumb_Breakdown(b *testing.B) {
	ctx := context.Background()
	dir := b.TempDir()
	thumbsDir := filepath.Join(b.TempDir(), "thumbs")
	backend := NewBackend()
	cache := NewThumbCache(thumbsDir)

	const w, h = 4000, 3000
	baseImg := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			off := y*baseImg.Stride + x*4
			baseImg.Pix[off] = uint8((x + y) & 0xff)
			baseImg.Pix[off+1] = uint8((x * 2) & 0xff)
			baseImg.Pix[off+2] = uint8((y * 2) & 0xff)
			baseImg.Pix[off+3] = 255
		}
	}
	jpgPath := filepath.Join(dir, "opaque_4000x3000.jpg")
	writeWithUTIAndProps(b, jpgPath, baseImg, "public.jpeg", 0)

	alphaImg := image.NewNRGBA(image.Rect(0, 0, 1200, 900))
	for y := range 900 {
		for x := range 1200 {
			a := uint8(255)
			if x < 400 {
				a = 128
			}
			alphaImg.SetNRGBA(x, y, color.NRGBA{R: 180, G: 90, B: 45, A: a})
		}
	}
	alphaPath := filepath.Join(dir, "alpha_1200x900.png")
	alphaFile, err := os.Create(alphaPath) // #nosec G304 -- benchmark fixture in b.TempDir().
	if err != nil {
		b.Fatalf("Create alpha PNG: %v", err)
	}
	if err := png.Encode(alphaFile, alphaImg); err != nil {
		_ = alphaFile.Close()
		b.Fatalf("png.Encode alpha: %v", err)
	}
	if err := alphaFile.Close(); err != nil {
		b.Fatalf("Close alpha PNG: %v", err)
	}

	dec800, err := backend.Decode(ctx, jpgPath, DecodeOptions{MaxEdge: 800})
	if err != nil {
		b.Fatalf("Decode 800: %v", err)
	}
	dec2560, err := backend.Decode(ctx, jpgPath, DecodeOptions{MaxEdge: 2560})
	if err != nil {
		b.Fatalf("Decode 2560: %v", err)
	}
	decAlpha800, err := backend.Decode(ctx, alphaPath, DecodeOptions{MaxEdge: 800})
	if err != nil {
		b.Fatalf("Decode alpha 800: %v", err)
	}
	if !decAlpha800.HasAlpha {
		b.Fatal("expected alpha_1200x900.png to decode with HasAlpha=true")
	}
	encJPEG800, err := backend.Encode(dec800.Image, EncodeOptions{Format: FormatJPEG, Quality: GridThumbJPEGQuality})
	if err != nil {
		b.Fatalf("Encode JPEG 800: %v", err)
	}
	writePath, _, err := cache.GridPath("aa000000-0000-7000-8000-000000000001", 1, false)
	if err != nil {
		b.Fatalf("GridPath: %v", err)
	}

	b.Run("Decode_800", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, err := backend.Decode(ctx, jpgPath, DecodeOptions{MaxEdge: 800}); err != nil {
				b.Fatalf("Decode: %v", err)
			}
		}
	})

	b.Run("Decode_2560", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, err := backend.Decode(ctx, jpgPath, DecodeOptions{MaxEdge: 2560}); err != nil {
				b.Fatalf("Decode 2560: %v", err)
			}
		}
	})

	b.Run("Encode_JPEG_800", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, err := backend.(decodedEncoder).encodeDecoded(dec800, EncodeOptions{Format: FormatJPEG, Quality: GridThumbJPEGQuality}); err != nil {
				b.Fatalf("Encode JPEG 800: %v", err)
			}
		}
	})

	b.Run("Encode_JPEG_2560", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, err := backend.(decodedEncoder).encodeDecoded(dec2560, EncodeOptions{Format: FormatJPEG, Quality: GridThumbJPEGQuality}); err != nil {
				b.Fatalf("Encode JPEG 2560: %v", err)
			}
		}
	})

	b.Run("Encode_PNG_Alpha_800", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, err := backend.(decodedEncoder).encodeDecoded(decAlpha800, EncodeOptions{Format: FormatPNG}); err != nil {
				b.Fatalf("Encode PNG alpha 800: %v", err)
			}
		}
	})

	b.Run("EncodeThumbHash_Opaque_800", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if h := encodeThumbHashNRGBA(dec800.Image); h == "" {
				b.Fatal("empty thumbhash")
			}
		}
	})

	b.Run("WriteBytesAtomic_60KB", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if err := cache.writeBytesAtomic(writePath, encJPEG800); err != nil {
				b.Fatalf("writeBytesAtomic: %v", err)
			}
		}
	})

	b.Run("GenerateGridThumb_EndToEnd", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, err := cache.GenerateGridThumb(ctx, backend, jpgPath, "bb000000-0000-7000-8000-000000000002", 1); err != nil {
				b.Fatalf("GenerateGridThumb: %v", err)
			}
		}
	})
}

func BenchmarkReadMetadata(b *testing.B) {
	ctx := context.Background()
	metaPath := filepath.Join(b.TempDir(), "rich_meta.jpg")
	writeFixtureWithRichMetadata(b, metaPath, 240, 160)
	backend := NewBackend()

	b.ReportAllocs()
	b.ResetTimer()
	for b.Loop() {
		if _, err := backend.ReadMetadata(ctx, metaPath); err != nil {
			b.Fatalf("ReadMetadata: %v", err)
		}
	}
}

func BenchmarkGenerateLightboxPreview(b *testing.B) {
	ctx := context.Background()
	dir := b.TempDir()
	thumbsDir := filepath.Join(b.TempDir(), "thumbs")
	backend := NewBackend()
	cache := NewThumbCache(thumbsDir)

	makeJPEG := func(name string, w, h int) (string, int64) {
		img := image.NewNRGBA(image.Rect(0, 0, w, h))
		for y := range h {
			for x := range w {
				off := y*img.Stride + x*4
				img.Pix[off] = uint8((x + y) & 0xff)
				img.Pix[off+1] = uint8((x * 2) & 0xff)
				img.Pix[off+2] = uint8((y * 2) & 0xff)
				img.Pix[off+3] = 255
			}
		}
		p := filepath.Join(dir, name)
		writeWithUTIAndProps(b, p, img, "public.jpeg", 0)
		st, err := os.Stat(p)
		if err != nil {
			b.Fatalf("Stat %s: %v", p, err)
		}
		return p, st.Size()
	}

	largePath, largeSize := makeJPEG("large_4000x3000.jpg", 4000, 3000)
	smallPath, smallSize := makeJPEG("srgb_2000x1500.jpg", 2000, 1500)

	b.Run("Downscale_4000x3000_JPEG", func(b *testing.B) {
		opts := PreviewGenerateOptions{
			SourcePath:  largePath,
			UUID:        "cc000000-0000-7000-8000-000000000001",
			Rev:         1,
			Format:      "jpeg",
			SizeBytes:   largeSize,
			Width:       4000,
			Height:      3000,
			Orientation: 1,
			ColorSpace:  "sRGB",
		}
		b.ReportAllocs()
		b.ResetTimer()
		for b.Loop() {
			if _, err := cache.GenerateLightboxPreview(ctx, backend, opts); err != nil {
				b.Fatalf("GenerateLightboxPreview downscale: %v", err)
			}
		}
	})

	b.Run("DirectCopy_SRGB_JPEG", func(b *testing.B) {
		opts := PreviewGenerateOptions{
			SourcePath:  smallPath,
			UUID:        "cc000000-0000-7000-8000-000000000002",
			Rev:         1,
			Format:      "jpeg",
			SizeBytes:   smallSize,
			Width:       2000,
			Height:      1500,
			Orientation: 1,
			ColorSpace:  "sRGB",
		}
		b.ReportAllocs()
		b.ResetTimer()
		for b.Loop() {
			if _, err := cache.GenerateLightboxPreview(ctx, backend, opts); err != nil {
				b.Fatalf("GenerateLightboxPreview direct copy: %v", err)
			}
		}
	})
}

func BenchmarkGenerateThumbHash(b *testing.B) {
	ctx := context.Background()
	dir := b.TempDir()
	backend := NewBackend()

	const w, h = 4000, 3000
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			off := y*img.Stride + x*4
			img.Pix[off] = uint8((x + y) & 0xff)
			img.Pix[off+1] = uint8((x * 3) & 0xff)
			img.Pix[off+2] = uint8((y * 5) & 0xff)
			img.Pix[off+3] = 255
		}
	}
	jpgPath := filepath.Join(dir, "thumbhash_4000x3000.jpg")
	writeWithUTIAndProps(b, jpgPath, img, "public.jpeg", 0)

	b.ReportAllocs()
	b.ResetTimer()
	for b.Loop() {
		if h, err := GenerateThumbHash(ctx, backend, jpgPath); err != nil || h == "" {
			b.Fatalf("GenerateThumbHash: %q err=%v", h, err)
		}
	}
}
