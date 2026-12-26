package export_bench_test

import (
	"bytes"
	"context"
	"image"
	"image/jpeg"
	"testing"
	"time"

	"folio/internal/export"
	"folio/tests/testkit"
)

func makeBenchmarkNRGBA(w, h int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			off := y*img.Stride + x*4
			img.Pix[off] = uint8((x + y) & 0xff)
			img.Pix[off+1] = uint8((x * 2) & 0xff)
			img.Pix[off+2] = uint8((y * 3) & 0xff)
			img.Pix[off+3] = uint8(192 + ((x + y) & 0x3f))
		}
	}
	return img
}

func BenchmarkScaleNRGBA(b *testing.B) {
	src2560 := makeBenchmarkNRGBA(2560, 1707)
	src4000 := makeBenchmarkNRGBA(4000, 3000)

	b.Run("Downscale_2560_to_1280", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			out := export.ScaleNRGBA(src2560, 1280, 853)
			if out == nil || out.Bounds().Dx() != 1280 {
				b.Fatalf("unexpected scaled output: %v", out)
			}
		}
	})

	b.Run("Downscale_4000_to_600", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			out := export.ScaleNRGBA(src4000, 600, 450)
			if out == nil || out.Bounds().Dx() != 600 {
				b.Fatalf("unexpected scaled output: %v", out)
			}
		}
	})
}

func BenchmarkListSystemFonts(b *testing.B) {
	b.ReportAllocs()
	for b.Loop() {
		list := export.ScanSystemFonts()
		if len(list) == 0 {
			b.Fatalf("unexpected system font scan result: len=%d", len(list))
		}
	}
}

func BenchmarkCompositePreview1280(b *testing.B) {
	ctx := context.Background()
	decoded := testkit.MakeGradientImage(1280, 853, false)
	fl := 35.0
	ap := 1.4
	iso := int64(400)
	ts := time.Date(2026, 12, 25, 10, 0, 0, 0, time.Local)
	in := export.CompositeInput{
		Decoded: decoded,
		Item: export.Item{
			Title: "Kyoto Autumn",
			Exif: export.ExifMetadata{
				Make:          "FUJIFILM",
				Model:         "X-T5",
				LensModel:     "XF23mmF1.4 R LM WR",
				FocalLengthMM: &fl,
				Aperture:      &ap,
				ShutterSpeed:  "1/250",
				ISO:           &iso,
				CapturedAt:    &ts,
			},
		},
		Options: export.Options{
			Watermark: export.WatermarkOptions{
				Mode:          export.WatermarkText,
				Text:          "© 2026 Folio · 京都",
				Font:          export.WatermarkFontSans,
				Color:         export.WatermarkColorWhite,
				Shadow:        true,
				SizePercent:   3.5,
				Anchor:        export.AnchorBottomRight,
				MarginPercent: 4.0,
				Opacity:       75,
			},
			Frame: export.FrameOptions{
				Template: export.FrameClassic,
				Tone:     export.FrameTonePaper,
				Fields:   export.DefaultFrameFields(),
			},
		},
		InPlace: false,
	}

	// Warm font caches before timing.
	if _, err := export.Composite(ctx, in); err != nil {
		b.Fatal(err)
	}

	b.ReportAllocs()
	for b.Loop() {
		res, err := export.Composite(ctx, in)
		if err != nil {
			b.Fatal(err)
		}
		var buf bytes.Buffer
		rgba := &image.RGBA{
			Pix:    res.Image.Pix,
			Stride: res.Image.Stride,
			Rect:   res.Image.Rect,
		}
		if err := jpeg.Encode(&buf, rgba, &jpeg.Options{Quality: 85}); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkCompositeExport2560(b *testing.B) {
	ctx := context.Background()
	decoded := testkit.MakeGradientImage(2560, 1707, false)
	logo := testkit.MakeWhiteCircleLogo(256)
	fl := 35.0
	ap := 2.0
	iso := int64(200)
	ts := time.Date(2026, 12, 25, 10, 0, 0, 0, time.Local)
	in := export.CompositeInput{
		Decoded: decoded,
		Item: export.Item{
			Title: "Kyoto Autumn",
			Exif: export.ExifMetadata{
				Make:          "LEICA",
				Model:         "LEICA Q3",
				LensModel:     "SUMMILUX 1:1.7/28 ASPH.",
				FocalLengthMM: &fl,
				Aperture:      &ap,
				ShutterSpeed:  "1/500",
				ISO:           &iso,
				CapturedAt:    &ts,
			},
		},
		Options: export.Options{
			Watermark: export.WatermarkOptions{
				Mode:          export.WatermarkLogo,
				LogoPath:      "/tmp/logo.png",
				SizePercent:   8.0,
				Anchor:        export.AnchorBottomRight,
				MarginPercent: 4.0,
				Opacity:       80,
			},
			Frame: export.FrameOptions{
				Template: export.FrameGallery,
				Tone:     export.FrameToneWarm,
				Fields:   export.DefaultFrameFields(),
			},
		},
		Logo:    logo,
		InPlace: true,
	}

	if _, err := export.Composite(ctx, in); err != nil {
		b.Fatal(err)
	}

	b.ReportAllocs()
	for b.Loop() {
		if _, err := export.Composite(ctx, in); err != nil {
			b.Fatal(err)
		}
	}
}
