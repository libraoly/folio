package export_test

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"folio/internal/export"
	"folio/internal/media"
)

func makeGradientImage(w, h int, hasAlpha bool) media.DecodedImage {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			a := uint8(255)
			if hasAlpha && x < w/4 && y < h/4 {
				a = 128
			}
			img.SetNRGBA(x, y, color.NRGBA{
				R: uint8(40 + (x*140)/max(1, w)), // #nosec G115 -- bounded in [40, 180].
				G: uint8(55 + (y*120)/max(1, h)), // #nosec G115 -- bounded in [55, 175].
				B: 95,
				A: a,
			})
		}
	}
	return media.DecodedImage{Image: img, HasAlpha: hasAlpha}
}

func makeWhiteCircleLogo(size int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	cx := float64(size) / 2.0
	cy := float64(size) / 2.0
	r := float64(size) * 0.36
	for y := range size {
		for x := range size {
			dx := float64(x) + 0.5 - cx
			dy := float64(y) + 0.5 - cy
			dist := math.Hypot(dx, dy)
			if dist <= r {
				alpha := uint8(255)
				if dist > r-1.5 {
					alpha = uint8(max(0, min(255, int(math.Round((r-dist)/1.5*255)))))
				}
				img.SetNRGBA(x, y, color.NRGBA{R: 255, G: 255, B: 255, A: alpha})
			}
		}
	}
	return img
}

func countNonBackgroundPixels(img *image.NRGBA, rect image.Rectangle, bg color.NRGBA) int {
	count := 0
	for y := rect.Min.Y; y < rect.Max.Y; y++ {
		for x := rect.Min.X; x < rect.Max.X; x++ {
			c := img.NRGBAAt(x, y)
			if absDiff(c.R, bg.R) > 3 || absDiff(c.G, bg.G) > 3 || absDiff(c.B, bg.B) > 3 {
				count++
			}
		}
	}
	return count
}

func absDiff(a, b uint8) int {
	if a > b {
		return int(a - b)
	}
	return int(b - a)
}

func TestFormatExifForFrameDeduplicationAndOmission(t *testing.T) {
	fl := 23.0
	fl35 := 35
	fl35Val := int64(fl35)
	ap := 1.4
	iso := int64(400)
	bias := -0.3
	zeroBias := 0.0
	ts := time.Date(2026, 10, 15, 14, 30, 0, 0, time.Local)

	formatted := export.FormatExifForFrame(export.ExifMetadata{
		Make:            "FUJIFILM",
		Model:           "FUJIFILM X-T5",
		LensModel:       "XF23mmF1.4 R LM WR",
		FocalLengthMM:   &fl,
		FocalLength35MM: &fl35Val,
		Aperture:        &ap,
		ShutterSpeed:    "1/250",
		ISO:             &iso,
		ExposureBias:    &bias,
		CapturedAt:      &ts,
	}, "京都秋色", export.FrameFields{
		Camera:   true,
		Lens:     true,
		Settings: true,
		Date:     true,
		Title:    true,
	})

	if formatted.Camera != "FUJIFILM X-T5" {
		t.Fatalf("expected deduplicated camera FUJIFILM X-T5, got %q", formatted.Camera)
	}
	if formatted.Lens != "XF23mmF1.4 R LM WR" {
		t.Fatalf("unexpected lens %q", formatted.Lens)
	}
	if formatted.Settings != "23mm  f/1.4  1/250s  ISO 400  -0.3 EV" {
		t.Fatalf("unexpected settings %q", formatted.Settings)
	}
	if formatted.Date != "2026.10.15" || formatted.Title != "京都秋色" {
		t.Fatalf("unexpected date/title: %q / %q", formatted.Date, formatted.Title)
	}

	// Brand alias deduplication + 35mm fallback when physical focal length nil + zero EV bias omitted.
	formatted2 := export.FormatExifForFrame(export.ExifMetadata{
		Make:            "Leica Camera AG",
		Model:           "LEICA Q3",
		FocalLength35MM: &fl35Val,
		ExposureBias:    &zeroBias,
	}, "Hidden Title", export.DefaultFrameFields())
	if formatted2.Camera != "LEICA Q3" {
		t.Fatalf("expected LEICA Q3, got %q", formatted2.Camera)
	}
	if formatted2.Settings != "35mm" {
		t.Fatalf("expected 35mm fallback without 0 EV, got %q", formatted2.Settings)
	}
	if formatted2.Date != "" || formatted2.Title != "" || formatted2.Lens != "" {
		t.Fatalf("expected missing/disabled fields to stay empty, got %+v", formatted2)
	}
}

func TestTextWatermarkLatinCJKAnchorsShadowAndPortraitAutoFit(t *testing.T) {
	ctx := context.Background()
	bg := color.NRGBA{R: 30, G: 35, B: 42, A: 255}

	makeSolid := func(w, h int) media.DecodedImage {
		img := image.NewNRGBA(image.Rect(0, 0, w, h))
		for y := range h {
			for x := range w {
				img.SetNRGBA(x, y, bg)
			}
		}
		return media.DecodedImage{Image: img}
	}

	// 1. Mixed Latin + CJK multi-line watermark renders into bottom-right region.
	res, err := export.Composite(ctx, export.CompositeInput{
		Decoded: makeSolid(1200, 800),
		Options: export.Options{
			Watermark: export.WatermarkOptions{
				Mode:          export.WatermarkText,
				Text:          "© 2026 廖宇 · 京都\nFolio Darkroom",
				Font:          export.WatermarkFontSans,
				Color:         export.WatermarkColorWhite,
				Shadow:        true,
				SizePercent:   4.0,
				Anchor:        export.AnchorBottomRight,
				MarginPercent: 4.0,
				Opacity:       85,
			},
		},
	})
	if err != nil {
		t.Fatalf("Composite CJK text: %v", err)
	}
	changedBottomRight := countNonBackgroundPixels(res.Image, image.Rect(600, 450, 1200, 800), bg)
	changedTopLeft := countNonBackgroundPixels(res.Image, image.Rect(0, 0, 500, 350), bg)
	if changedBottomRight < 200 || changedTopLeft != 0 {
		t.Fatalf("expected watermark pixels in bottom-right only: br=%d tl=%d", changedBottomRight, changedTopLeft)
	}

	// 2. Every 9-grid anchor + narrow portrait auto-fit succeeds without panic or out-of-bounds.
	anchors := []export.WatermarkAnchor{
		export.AnchorTopLeft, export.AnchorTopCenter, export.AnchorTopRight,
		export.AnchorMiddleLeft, export.AnchorCenter, export.AnchorMiddleRight,
		export.AnchorBottomLeft, export.AnchorBottomCenter, export.AnchorBottomRight,
	}
	for _, anchor := range anchors {
		resA, errA := export.Composite(ctx, export.CompositeInput{
			Decoded: makeSolid(320, 640),
			Options: export.Options{
				Watermark: export.WatermarkOptions{
					Mode:          export.WatermarkText,
					Text:          "Very Long Signature Line For Narrow Portrait Auto Fit Check",
					Font:          export.WatermarkFontMono,
					Color:         export.WatermarkColorWarm,
					SizePercent:   10.0,
					Anchor:        anchor,
					MarginPercent: 5.0,
					Opacity:       90,
				},
			},
		})
		if errA != nil {
			t.Fatalf("anchor %s failed: %v", anchor, errA)
		}
		if countNonBackgroundPixels(resA.Image, resA.Image.Bounds(), bg) == 0 {
			t.Fatalf("anchor %s drew zero pixels", anchor)
		}
	}
}

func TestLogoWatermarkPremultipliedNoDarkHaloAndAspectClamp(t *testing.T) {
	ctx := context.Background()
	whiteBg := color.NRGBA{R: 255, G: 255, B: 255, A: 255}
	canvas := image.NewNRGBA(image.Rect(0, 0, 800, 600))
	for y := range 600 {
		for x := range 800 {
			canvas.SetNRGBA(x, y, whiteBg)
		}
	}

	logo := makeWhiteCircleLogo(240)
	res, err := export.Composite(ctx, export.CompositeInput{
		Decoded: media.DecodedImage{Image: canvas, HasAlpha: false},
		Options: export.Options{
			Watermark: export.WatermarkOptions{
				Mode:          export.WatermarkLogo,
				LogoPath:      "/tmp/logo.png",
				SizePercent:   18.0,
				Anchor:        export.AnchorCenter,
				MarginPercent: 4.0,
				Opacity:       100,
			},
		},
		Logo: logo,
	})
	if err != nil {
		t.Fatalf("Composite white logo on white: %v", err)
	}

	// Premultiplied scaling ensures white transparent edges never introduce dark halo pixels.
	for y := range 600 {
		for x := range 800 {
			c := res.Image.NRGBAAt(x, y)
			if c.R < 250 || c.G < 250 || c.B < 250 {
				t.Fatalf("dark halo pixel detected at (%d,%d): %+v", x, y, c)
			}
		}
	}

	// Also verify logo compositing over transparent PNG preserves transparency when no frame is used.
	alphaCanvas := makeGradientImage(600, 400, true)
	resAlpha, err := export.Composite(ctx, export.CompositeInput{
		Decoded: alphaCanvas,
		Options: export.Options{
			Watermark: export.WatermarkOptions{
				Mode:          export.WatermarkLogo,
				LogoPath:      "/tmp/logo.png",
				SizePercent:   15.0,
				Anchor:        export.AnchorTopLeft,
				MarginPercent: 3.0,
				Opacity:       70,
			},
		},
		Logo: logo,
	})
	if err != nil || !resAlpha.HasAlpha {
		t.Fatalf("expected HasAlpha=true without frame, got hasAlpha=%v err=%v", resAlpha.HasAlpha, err)
	}
}

func TestAllEXIFFrameTemplatesTonesAspectRatiosAndPreviewParity(t *testing.T) {
	ctx := context.Background()
	fl := 35.0
	ap := 2.0
	iso := int64(160)
	ts := time.Date(2026, 12, 25, 11, 0, 0, 0, time.Local)
	item := export.Item{
		Title: "冬日街景 · Winter",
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
	}

	templates := []export.FrameTemplate{
		export.FrameClassic,
		export.FrameGallery,
		export.FrameDarkroom,
		export.FrameInstant,
	}
	tones := []export.FrameTone{
		export.FrameTonePaper,
		export.FrameToneWarm,
		export.FrameToneDarkroom,
	}
	sizes := [][2]int{{900, 600}, {600, 900}, {1200, 450}}

	for _, tpl := range templates {
		for _, tone := range tones {
			for _, sz := range sizes {
				decoded := makeGradientImage(sz[0], sz[1], true)
				frameOpts := export.FrameOptions{
					Template: tpl,
					Tone:     tone,
					Fields: export.FrameFields{
						Camera:   true,
						Lens:     true,
						Settings: true,
						Date:     true,
						Title:    true,
					},
				}
				res, err := export.Composite(ctx, export.CompositeInput{
					Decoded: decoded,
					Item:    item,
					Options: export.Options{Frame: frameOpts},
				})
				if err != nil {
					t.Fatalf("frame %s/%s %dx%d failed: %v", tpl, tone, sz[0], sz[1], err)
				}
				if res.HasAlpha {
					t.Fatalf("frame %s/%s should flatten alpha onto matte paper", tpl, tone)
				}
				wantW, wantH := export.ComputeOutputDimensions(sz[0], sz[1], 100, frameOpts)
				if res.Image.Bounds().Dx() != wantW || res.Image.Bounds().Dy() != wantH {
					t.Fatalf("frame %s dims mismatch: got %dx%d want %dx%d",
						tpl, res.Image.Bounds().Dx(), res.Image.Bounds().Dy(), wantW, wantH)
				}
			}
		}

		// Preview vs Full-res ratio parity check.
		geomPreview := export.ComputeFrameGeometry(1280, 853, export.FrameOptions{Template: tpl})
		geomFull := export.ComputeFrameGeometry(3840, 2560, export.FrameOptions{Template: tpl})
		ratioPreview := float64(geomPreview.Bottom) / 853.0
		ratioFull := float64(geomFull.Bottom) / 2560.0
		if math.Abs(ratioPreview-ratioFull) > 0.005 {
			t.Fatalf("frame %s preview vs full-res bottom proportion drift: %.4f vs %.4f", tpl, ratioPreview, ratioFull)
		}
	}
}

func TestValidateCompositeOptionsValidationAndLogoExportRoundTrip(t *testing.T) {
	// Explicit 0% margin must not be overwritten, while out-of-range fails.
	wm, frame, err := export.ValidateCompositeOptions(export.WatermarkOptions{
		Mode:          export.WatermarkText,
		Text:          "Folio",
		MarginPercent: 0,
	}, export.FrameOptions{Template: export.FrameDarkroom}, false)
	if err != nil {
		t.Fatalf("ValidateCompositeOptions: %v", err)
	}
	if wm.MarginPercent != 0 || wm.Opacity != 75 || wm.SizePercent != 3.5 || wm.Anchor != export.AnchorBottomRight {
		t.Fatalf("unexpected watermark normalization: %+v", wm)
	}
	if frame.Tone != export.FrameToneDarkroom {
		t.Fatalf("expected darkroom template default tone darkroom, got %q", frame.Tone)
	}

	if _, _, err := export.ValidateCompositeOptions(export.WatermarkOptions{
		Mode:          export.WatermarkText,
		MarginPercent: 25,
	}, export.FrameOptions{}, false); err == nil {
		t.Fatal("expected out-of-range margin error")
	}

	// Verify darwin OS CJK font loads cleanly and renders mixed CJK/Latin via ExportItem.
	if runtime.GOOS == "darwin" {
		ctx := context.Background()
		backend := media.NewBackend()
		tmp := t.TempDir()
		srcPath := filepath.Join(tmp, "src.png")
		logoPath := filepath.Join(tmp, "logo.png")
		dstPath := filepath.Join(tmp, "out.jpg")

		var srcBuf bytes.Buffer
		if encErr := png.Encode(&srcBuf, makeGradientImage(640, 480, false).Image); encErr != nil {
			t.Fatalf("encode src png: %v", encErr)
		}
		if writeErr := os.WriteFile(srcPath, srcBuf.Bytes(), 0o600); writeErr != nil {
			t.Fatalf("write src: %v", writeErr)
		}
		var logoBuf bytes.Buffer
		if encErr := png.Encode(&logoBuf, makeWhiteCircleLogo(128)); encErr != nil {
			t.Fatalf("encode logo png: %v", encErr)
		}
		if writeErr := os.WriteFile(logoPath, logoBuf.Bytes(), 0o600); writeErr != nil {
			t.Fatalf("write logo: %v", writeErr)
		}

		opts, valErr := export.ValidateOptions(export.Options{
			Format:         media.FormatJPEG,
			Quality:        90,
			DestinationDir: tmp,
			Watermark: export.WatermarkOptions{
				Mode:          export.WatermarkLogo,
				LogoPath:      logoPath,
				SizePercent:   10,
				Anchor:        export.AnchorBottomRight,
				MarginPercent: 3,
				Opacity:       80,
			},
			Frame: export.FrameOptions{
				Template: export.FrameClassic,
				Tone:     export.FrameTonePaper,
				Fields:   export.DefaultFrameFields(),
			},
		}, backend.SupportedFormats())
		if valErr != nil {
			t.Fatalf("ValidateOptions: %v", valErr)
		}

		written, expErr := export.ExportItem(ctx, backend, export.Item{
			AssetID:    1,
			SourcePath: srcPath,
			Filename:   "src.png",
			Title:      "测试标题",
			Exif: export.ExifMetadata{
				Make:         "SONY",
				Model:        "ILCE-7M4",
				LensModel:    "FE 35mm F1.4 GM",
				ShutterSpeed: "1/125",
			},
		}, dstPath, opts)
		if expErr != nil || written <= 0 {
			t.Fatalf("ExportItem failed: written=%d err=%v", written, expErr)
		}
		meta, metaErr := backend.ReadMetadata(ctx, dstPath)
		if metaErr != nil {
			t.Fatalf("ReadMetadata out: %v", metaErr)
		}
		wantW, wantH := export.ComputeOutputDimensions(640, 480, 100, opts.Frame)
		if meta.Width != wantW || meta.Height != wantH {
			t.Fatalf("exported dims %dx%d != want %dx%d", meta.Width, meta.Height, wantW, wantH)
		}
	}

	// Verify scaled dimensions helper and system font discovery/compositing.
	sw, sh := export.ComputeOutputDimensions(2000, 1000, 50, export.FrameOptions{Template: export.FrameNone})
	if sw != 1000 || sh != 500 {
		t.Fatalf("expected 50%% scaled dims 1000x500, got %dx%d", sw, sh)
	}

	fonts := export.ListSystemFonts()
	if len(fonts) < 3 {
		t.Fatalf("expected at least 3 builtin fonts, got %d", len(fonts))
	}
	if fonts[0].ID != "sans" || !fonts[0].Builtin {
		t.Fatalf("expected sans builtin first, got %+v", fonts[0])
	}
	if runtime.GOOS == "darwin" {
		var sysFontID string
		for _, f := range fonts {
			if !f.Builtin && strings.HasPrefix(f.ID, "sys:") {
				sysFontID = f.ID
				break
			}
		}
		if sysFontID == "" {
			t.Fatal("expected discovered macOS system fonts")
		}
		bg := color.NRGBA{R: 25, G: 25, B: 25, A: 255}
		canvas := image.NewNRGBA(image.Rect(0, 0, 640, 400))
		for y := range 400 {
			for x := range 640 {
				canvas.SetNRGBA(x, y, bg)
			}
		}
		resSys, sysErr := export.Composite(context.Background(), export.CompositeInput{
			Decoded: media.DecodedImage{Image: canvas},
			Options: export.Options{
				Watermark: export.WatermarkOptions{
					Mode:          export.WatermarkText,
					Text:          "System Font Test",
					Font:          export.WatermarkFont(sysFontID),
					Color:         export.WatermarkColorWhite,
					SizePercent:   6.0,
					Anchor:        export.AnchorCenter,
					MarginPercent: 4.0,
					Opacity:       90,
				},
			},
		})
		if sysErr != nil {
			t.Fatalf("Composite system font: %v", sysErr)
		}
		if countNonBackgroundPixels(resSys.Image, resSys.Image.Bounds(), bg) == 0 {
			t.Fatal("expected system font watermark to draw pixels")
		}
	}
}

func countDifferentPixels(a, b *image.NRGBA, rect image.Rectangle) int {
	if a == nil || b == nil {
		return 0
	}
	inter := rect.Intersect(a.Bounds()).Intersect(b.Bounds())
	diff := 0
	for y := inter.Min.Y; y < inter.Max.Y; y++ {
		for x := inter.Min.X; x < inter.Max.X; x++ {
			ca := a.NRGBAAt(x, y)
			cb := b.NRGBAAt(x, y)
			if absDiff(ca.R, cb.R) > 3 || absDiff(ca.G, cb.G) > 3 || absDiff(ca.B, cb.B) > 3 {
				diff++
			}
		}
	}
	return diff
}

func TestFramedWatermarkRendersInsideFrameBorderOnly(t *testing.T) {
	ctx := context.Background()
	fl := 35.0
	ap := 2.0
	iso := int64(200)
	ts := time.Date(2026, 12, 25, 11, 0, 0, 0, time.Local)
	richItem := export.Item{
		Title: "冬日街景 · Winter",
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
	}
	emptyItem := export.Item{}
	logo := makeWhiteCircleLogo(160)
	// Color logo red so white-on-white frame tests detect contrast against paper background.
	redLogo := image.NewNRGBA(logo.Bounds())
	for y := range logo.Bounds().Dy() {
		for x := range logo.Bounds().Dx() {
			a := logo.NRGBAAt(x, y).A
			if a > 0 {
				redLogo.SetNRGBA(x, y, color.NRGBA{R: 185, G: 43, B: 39, A: a})
			}
		}
	}

	templates := []export.FrameTemplate{
		export.FrameClassic,
		export.FrameGallery,
		export.FrameDarkroom,
		export.FrameInstant,
	}
	tones := []export.FrameTone{
		export.FrameTonePaper,
		export.FrameToneWarm,
		export.FrameToneDarkroom,
	}
	sizes := [][2]int{{900, 600}, {600, 900}, {1200, 450}, {320, 640}}
	items := []struct {
		name   string
		item   export.Item
		fields export.FrameFields
	}{
		{
			name: "full-exif",
			item: richItem,
			fields: export.FrameFields{
				Camera:   true,
				Lens:     true,
				Settings: true,
				Date:     true,
				Title:    true,
			},
		},
		{
			name:   "no-exif",
			item:   emptyItem,
			fields: export.FrameFields{},
		},
	}
	marks := []struct {
		name string
		wm   export.WatermarkOptions
	}{
		{
			name: "text-cjk",
			wm: export.WatermarkOptions{
				Mode:        export.WatermarkText,
				Text:        "© Folio · 廖宇",
				Font:        export.WatermarkFontSans,
				Color:       export.WatermarkColorBlack,
				SizePercent: 4.5,
				Opacity:     85,
			},
		},
		{
			name: "logo",
			wm: export.WatermarkOptions{
				Mode:        export.WatermarkLogo,
				LogoPath:    "/tmp/logo.png",
				SizePercent: 10.0,
				Opacity:     90,
			},
		},
	}

	for _, sz := range sizes {
		solidPhoto := image.NewNRGBA(image.Rect(0, 0, sz[0], sz[1]))
		photoBg := color.NRGBA{R: 70, G: 95, B: 120, A: 255}
		for y := range sz[1] {
			for x := range sz[0] {
				solidPhoto.SetNRGBA(x, y, photoBg)
			}
		}
		decoded := media.DecodedImage{Image: solidPhoto}

		for _, tpl := range templates {
			for _, tone := range tones {
				for _, it := range items {
					frameOpts := export.FrameOptions{
						Template: tpl,
						Tone:     tone,
						Fields:   it.fields,
					}
					geom := export.ComputeFrameGeometry(sz[0], sz[1], frameOpts)
					photoInterior := image.Rect(
						geom.Left+2,
						geom.Top+2,
						geom.Left+sz[0]-2,
						geom.Top+sz[1]-2,
					)
					bottomBorder := image.Rect(
						0,
						geom.Top+sz[1],
						geom.Left+sz[0]+geom.Right,
						geom.Top+sz[1]+geom.Bottom,
					)

					baseRes, baseErr := export.Composite(ctx, export.CompositeInput{
						Decoded: decoded,
						Item:    it.item,
						Options: export.Options{Frame: frameOpts},
					})
					if baseErr != nil {
						t.Fatalf("base Composite %dx%d %s/%s/%s: %v", sz[0], sz[1], tpl, tone, it.name, baseErr)
					}

					for _, mk := range marks {
						res, err := export.Composite(ctx, export.CompositeInput{
							Decoded: decoded,
							Item:    it.item,
							Options: export.Options{
								Watermark: mk.wm,
								Frame:     frameOpts,
							},
							Logo: redLogo,
						})
						if err != nil {
							t.Fatalf("Composite %dx%d %s/%s/%s/%s: %v", sz[0], sz[1], tpl, tone, it.name, mk.name, err)
						}
						if res.HasAlpha {
							t.Fatalf("expected HasAlpha=false for %s", tpl)
						}
						if interiorDiff := countDifferentPixels(baseRes.Image, res.Image, photoInterior); interiorDiff != 0 {
							t.Fatalf("%dx%d %s/%s/%s/%s painted %d pixels inside photo interior",
								sz[0], sz[1], tpl, tone, it.name, mk.name, interiorDiff)
						}
						if borderDiff := countDifferentPixels(baseRes.Image, res.Image, bottomBorder); borderDiff == 0 {
							t.Fatalf("%dx%d %s/%s/%s/%s drew zero pixels in frame bottom border",
								sz[0], sz[1], tpl, tone, it.name, mk.name)
						}
					}
				}
			}
		}
	}

	// Verify darkroom frame tone automatically uses light ink even when WatermarkColorBlack is set.
	darkBase := makeGradientImage(900, 600, false)
	resDark, err := export.Composite(ctx, export.CompositeInput{
		Decoded: darkBase,
		Options: export.Options{
			Watermark: export.WatermarkOptions{
				Mode:        export.WatermarkText,
				Text:        "STUDIO FOLIO",
				Font:        export.WatermarkFontSans,
				Color:       export.WatermarkColorBlack,
				SizePercent: 6.0,
				Opacity:     100,
			},
			Frame: export.FrameOptions{
				Template: export.FrameDarkroom,
				Tone:     export.FrameToneDarkroom,
			},
		},
	})
	if err != nil {
		t.Fatalf("darkroom tone ink check: %v", err)
	}
	geom := export.ComputeFrameGeometry(900, 600, export.FrameOptions{Template: export.FrameDarkroom})
	foundLightInk := false
	for y := geom.Top + 600; y < resDark.Image.Bounds().Max.Y; y++ {
		for x := geom.Left; x < geom.Left+900; x++ {
			c := resDark.Image.NRGBAAt(x, y)
			if c.R > 180 && c.G > 180 && c.B > 180 {
				foundLightInk = true
				break
			}
		}
		if foundLightInk {
			break
		}
	}
	if !foundLightInk {
		t.Fatal("expected darkroom frame watermark text to render light ink against dark backdrop")
	}
}

func TestCompositeConcurrentRaceSafety(t *testing.T) {
	ctx := context.Background()
	base := makeGradientImage(640, 420, false)
	logo := makeWhiteCircleLogo(96)
	fl := 50.0
	ap := 1.8
	iso := int64(200)
	ts := time.Date(2026, 12, 25, 9, 0, 0, 0, time.Local)

	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			opts := export.Options{
				Watermark: export.WatermarkOptions{
					Mode:          export.WatermarkText,
					Text:          "© Folio 并发测试",
					Font:          export.WatermarkFontSans,
					Color:         export.WatermarkColorWhite,
					Shadow:        true,
					SizePercent:   4.0,
					Anchor:        export.AnchorBottomLeft,
					MarginPercent: 3.0,
					Opacity:       80,
				},
				Frame: export.FrameOptions{
					Template: export.FrameGallery,
					Tone:     export.FrameToneWarm,
					Fields:   export.DefaultFrameFields(),
				},
			}
			if idx%2 == 1 {
				opts.Watermark.Mode = export.WatermarkLogo
				opts.Watermark.LogoPath = "/tmp/logo.png"
				opts.Frame.Template = export.FrameDarkroom
				opts.Frame.Tone = export.FrameToneDarkroom
			}
			res, err := export.Composite(ctx, export.CompositeInput{
				Decoded: base,
				Item: export.Item{
					Title: "Race Test",
					Exif: export.ExifMetadata{
						Make:          "Canon",
						Model:         "EOS R5",
						LensModel:     "RF50mm F1.2 L USM",
						FocalLengthMM: &fl,
						Aperture:      &ap,
						ShutterSpeed:  "1/1000",
						ISO:           &iso,
						CapturedAt:    &ts,
					},
				},
				Options: opts,
				Logo:    logo,
				InPlace: false,
			})
			if err != nil || res.Image == nil {
				t.Errorf("concurrent Composite failed: %v", err)
			}
		}(i)
	}
	wg.Wait()
}

func BenchmarkCompositePreview1280(b *testing.B) {
	ctx := context.Background()
	decoded := makeGradientImage(1280, 853, false)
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
	b.ResetTimer()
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
	decoded := makeGradientImage(2560, 1707, false)
	logo := makeWhiteCircleLogo(256)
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
	b.ResetTimer()
	for b.Loop() {
		if _, err := export.Composite(ctx, in); err != nil {
			b.Fatal(err)
		}
	}
}
