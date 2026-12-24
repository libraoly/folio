package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"sync"
	"sync/atomic"
)

func generatePNGSamples(ctx context.Context, outDir string, skipLarge bool, state *RunState) []SampleItem {
	dir := filepath.Join(outDir, "01-lr-ps-png")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return []SampleItem{{Category: "png", Path: "01-lr-ps-png", Status: "failed", Error: err.Error()}}
	}

	p3ICC, _ := ReadSystemICC("Display P3.icc")
	adobeICC, _ := ReadSystemICC("AdobeRGB1998.icc")
	rommICC, _ := ReadSystemICC("ROMM RGB.icc")

	fullExif, _ := BuildExifTIFF(fullShootingExif())
	xmpPacket := BuildXMPPacket(XMPMetadata{
		Make:             "Leica",
		Model:            "M11",
		LensModel:        "APO-Summicron-M 50mm f/2 ASPH.",
		DateTimeOriginal: "2026:10:01 18:20:00",
		BodySerial:       "LEICA-BODY-001",
		LensSerial:       "LEICA-LENS-002",
	})

	var items []SampleItem

	if !skipLarge {
		rel := "01-lr-ps-png/lr_16bit_display_p3_large.png"
		specH := specHash(synthRecipeVersion, rel, "4000x3000", "Display P3")
		item := ensure16BitPNG(
			ctx,
			"png",
			rel,
			filepath.Join(outDir, filepath.FromSlash(rel)),
			4000, 3000,
			p3ICC, "Display P3",
			fullExif,
			true,
			LabelSpec{
				Badge: "16-BIT PNG",
				Title: "DISPLAY P3 LARGE",
				Lines: []string{
					"4000x3000 48-BIT RGB | ICC: DISPLAY P3",
					"EXIF: 15 FIELDS + NEGATIVE GPS",
					"LR/PS LARGE FILE & COLOR CONVERSION",
				},
			},
			specH,
			state,
		)
		item.Title = "16-bit Display P3 Large PNG (4000x3000)"
		item.Purpose = "Verify 30-100 MB LR/PS 16-bit Display P3 PNG decode, sRGB conversion & peak RSS"
		items = append(items, item)
	}

	for _, spec := range []struct {
		name    string
		title   string
		purpose string
		icc     []byte
		iccName string
		label   LabelSpec
	}{
		{
			name:    "lr_16bit_adobergb.png",
			title:   "16-bit AdobeRGB PNG (2400x1600)",
			purpose: "Verify 16-bit AdobeRGB (1998) PNG -> sRGB conversion",
			icc:     adobeICC,
			iccName: "Adobe RGB (1998)",
			label: LabelSpec{
				Badge: "16-BIT PNG",
				Title: "ADOBE RGB 1998",
				Lines: []string{"2400x1600 48-BIT RGB | EXIF", "ICC: AdobeRGB1998 -> sRGB TEST"},
			},
		},
		{
			name:    "lr_16bit_prophoto.png",
			title:   "16-bit ProPhoto / ROMM RGB PNG (2400x1600)",
			purpose: "Verify 16-bit ProPhoto (ROMM RGB) PNG -> sRGB conversion",
			icc:     rommICC,
			iccName: "ProPhoto RGB",
			label: LabelSpec{
				Badge: "16-BIT PNG",
				Title: "PROPHOTO RGB",
				Lines: []string{"2400x1600 48-BIT RGB | EXIF", "ICC: ROMM RGB -> sRGB TEST"},
			},
		},
	} {
		rel := "01-lr-ps-png/" + spec.name
		specH := specHash(synthRecipeVersion, rel, "2400x1600", spec.iccName)
		item := ensure16BitPNG(
			ctx,
			"png",
			rel,
			filepath.Join(outDir, filepath.FromSlash(rel)),
			2400, 1600,
			spec.icc, spec.iccName,
			fullExif,
			false,
			spec.label,
			specH,
			state,
		)
		item.Title = spec.title
		item.Purpose = spec.purpose
		items = append(items, item)
	}

	// Translucent PS export PNG (straight alpha circles + opaque border).
	alphaRel := "01-lr-ps-png/ps_alpha_translucent.png"
	itAlpha := ensureSynthesizedFile("png", alphaRel, outDir, specHash(synthRecipeVersion, alphaRel), state, func() ([]byte, error) {
		img := drawTranslucentArtwork(1600, 1200)
		DrawLabelNRGBA(img, LabelSpec{
			Badge: "ALPHA PNG",
			Title: "TRANSLUCENT 0-255",
			Lines: []string{"1600x1200 STRAIGHT ALPHA", "THUMBS -> .PNG | NO DOUBLE ALPHA"},
		})
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		return injectOptionalICCP(buf.Bytes(), "Display P3", p3ICC)
	})
	itAlpha.Title = "Translucent Alpha PNG (1600x1200)"
	itAlpha.Purpose = "Verify unpremultiply alpha without dark fringe and PNG thumbnail caching"
	items = append(items, itAlpha)

	// 8-bit PNG variant 1: eXIf chunk only.
	exifRel := "01-lr-ps-png/png_exif_chunk.png"
	itExif := ensureSynthesizedFile("png", exifRel, outDir, specHash(synthRecipeVersion, exifRel), state, func() ([]byte, error) {
		img := drawColorRamp(1600, 1200, 0xE0, 0x52, 0x4D)
		DrawLabelNRGBA(img, LabelSpec{
			Badge: "PNG METADATA",
			Title: "PNG eXIf CHUNK",
			Lines: []string{"1600x1200 | Display P3", "FUJIFILM X-T5 | 15-FIELD EXIF"},
		})
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		var chunks []PNGChunk
		if len(p3ICC) > 0 {
			c, err := MakeICCPChunk("Display P3", p3ICC)
			if err != nil {
				return nil, err
			}
			chunks = append(chunks, c)
		}
		chunks = append(chunks, MakeEXIfChunk(fullExif))
		return InjectPNGChunks(buf.Bytes(), chunks)
	})
	itExif.Title = "PNG with eXIf Chunk"
	itExif.Purpose = "Verify ImageIO EXIF extraction from PNG eXIf chunk"
	items = append(items, itExif)

	// 8-bit PNG variant 2: iTXt XMP only (no eXIf chunk) to exercise ImageIO XMP fallback.
	xmpRel := "01-lr-ps-png/png_xmp_itxt_only.png"
	itXMP := ensureSynthesizedFile("png", xmpRel, outDir, specHash(synthRecipeVersion, xmpRel), state, func() ([]byte, error) {
		img := drawColorRamp(1600, 1200, 0x2F, 0x6F, 0xA8)
		DrawLabelNRGBA(img, LabelSpec{
			Badge: "PNG METADATA",
			Title: "iTXt XMP ONLY",
			Lines: []string{"1600x1200 | NO eXIf CHUNK", "LEICA M11 | XMP FALLBACK TEST"},
		})
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		var chunks []PNGChunk
		if len(p3ICC) > 0 {
			c, err := MakeICCPChunk("Display P3", p3ICC)
			if err != nil {
				return nil, err
			}
			chunks = append(chunks, c)
		}
		chunks = append(chunks, MakeXMPITXtChunk(xmpPacket))
		return InjectPNGChunks(buf.Bytes(), chunks)
	})
	itXMP.Title = "PNG with iTXt XMP Only"
	itXMP.Purpose = "Verify mergeXMPFallback reads camera/lens/serials from PNG iTXt XMP"
	items = append(items, itXMP)

	// 8-bit PNG variant 3: zero EXIF/XMP metadata (only optional iCCP).
	noneRel := "01-lr-ps-png/png_no_metadata.png"
	itNone := ensureSynthesizedFile("png", noneRel, outDir, specHash(synthRecipeVersion, noneRel), state, func() ([]byte, error) {
		img := drawColorRamp(1600, 1200, 0x5B, 0x8A, 0x66)
		DrawLabelNRGBA(img, LabelSpec{
			Badge: "PNG METADATA",
			Title: "NO EXIF / NO XMP",
			Lines: []string{"1600x1200 | Display P3", "S2 MANUAL EXIF OVERRIDE TEST"},
		})
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		return injectOptionalICCP(buf.Bytes(), "Display P3", p3ICC)
	})
	itNone.Title = "PNG without EXIF/XMP"
	itNone.Purpose = "Verify mtime_ns captured_at fallback and S2 manual EXIF overrides"
	items = append(items, itNone)

	return items
}

func generateDarwinHEICAndTIFFExtras(ctx context.Context, outDir string, state *RunState) []SampleItem {
	dir := filepath.Join(outDir, "03-heic-webp-tiff")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return []SampleItem{{Category: "heic-webp-tiff", Path: "03-heic-webp-tiff", Status: "failed", Error: err.Error()}}
	}

	if !HasSips() {
		return []SampleItem{{
			Category: "heic-webp-tiff",
			Path:     "03-heic-webp-tiff/synth_darwin_extras",
			Source:   "sips",
			Status:   "skipped",
			Error:    "sips unavailable on non-macOS host",
		}}
	}

	specs := []struct {
		rel     string
		title   string
		purpose string
		format  string
	}{
		{"03-heic-webp-tiff/synth_8bit.heic", "Synthesized 8-bit HEIC", "Verify standard 8-bit HEIC decode & thumbnail", "heic"},
		{"03-heic-webp-tiff/synth_8bit_srgb.tiff", "Synthesized 8-bit sRGB TIFF", "Verify 8-bit TIFF decode & thumbnail", "tiff"},
		{"03-heic-webp-tiff/synth_16bit_p3.tiff", "Synthesized 16-bit Display P3 TIFF", "Verify 16-bit wide-gamut TIFF sRGB color conversion", "tiff"},
	}

	// Check skip eligibility before building any temporary seed files.
	items := make([]SampleItem, 0, len(specs))
	needIdx := make([]int, 0, len(specs))
	for i, sp := range specs {
		dst := filepath.Join(outDir, filepath.FromSlash(sp.rel))
		specH := specHash(synthRecipeVersion, sp.rel, sp.format)
		if skipped, ok := state.ShouldSkipSynth(sp.rel, dst, specH, false); ok {
			skipped.Category = "heic-webp-tiff"
			skipped.Title = sp.title
			skipped.Source = "sips"
			skipped.Purpose = sp.purpose
			items = append(items, skipped)
			continue
		}
		needIdx = append(needIdx, i)
	}
	if len(needIdx) == 0 {
		return items
	}

	seedDir, err := os.MkdirTemp("", "folio-sips-seed-*")
	if err != nil {
		return []SampleItem{{Category: "heic-webp-tiff", Path: "03-heic-webp-tiff", Status: "failed", Error: err.Error()}}
	}
	defer func() {
		_ = os.RemoveAll(seedDir)
	}()

	srgbICC, _ := ReadSystemICC("sRGB Profile.icc")
	p3ICC, _ := ReadSystemICC("Display P3.icc")

	buildSeed := func(rel string) (string, error) {
		switch rel {
		case "03-heic-webp-tiff/synth_8bit.heic":
			p := filepath.Join(seedDir, "seed_heic.jpg")
			b, e := encodeSolidGradientJPEG(1600, 1200, 0x33, 0x88, 0xCC, ExifData{Orientation: 1}, srgbICC, &LabelSpec{
				Badge: "SYNTH HEIC",
				Title: "8-BIT sRGB HEIC",
				Lines: []string{"1600x1200 | GENERATED BY SIPS", "STANDARD 8-BIT HEIC DECODE"},
			})
			if e != nil {
				return "", e
			}
			return p, os.WriteFile(p, b, 0o600)
		case "03-heic-webp-tiff/synth_8bit_srgb.tiff":
			p := filepath.Join(seedDir, "seed_tiff8.jpg")
			b, e := encodeSolidGradientJPEG(1600, 1200, 0x55, 0x77, 0xAA, ExifData{Orientation: 1}, srgbICC, &LabelSpec{
				Badge: "SYNTH TIFF",
				Title: "8-BIT sRGB TIFF",
				Lines: []string{"1600x1200 | GENERATED BY SIPS", "STANDARD 8-BIT TIFF DECODE"},
			})
			if e != nil {
				return "", e
			}
			return p, os.WriteFile(p, b, 0o600)
		default:
			p := filepath.Join(seedDir, "seed16.png")
			var chunks16 []PNGChunk
			if len(p3ICC) > 0 {
				if c, cErr := MakeICCPChunk("Display P3", p3ICC); cErr == nil {
					chunks16 = append(chunks16, c)
				}
			}
			overlay16 := BuildLabelOverlay16(1200, 900, LabelSpec{
				Badge: "SYNTH TIFF",
				Title: "16-BIT P3 TIFF",
				Lines: []string{"1200x900 16-BIT | DISPLAY P3", "WIDE GAMUT TIFF DECODE TEST"},
			})
			f16, fErr := os.Create(p) // #nosec G304 -- temp seed path.
			if fErr != nil {
				return "", fErr
			}
			encErr := Encode16BitRGBPNG(f16, 1200, 900, func(x, y int) (uint16, uint16, uint16) {
				r := uint16((x * 65535) / 1200) // #nosec G115 -- x < 1200.
				g := uint16((y * 65535) / 900)  // #nosec G115 -- y < 900.
				return overlay16.Composite16(x, y, r, g, 32768)
			}, chunks16)
			closeErr := f16.Close()
			if encErr != nil {
				return "", encErr
			}
			return p, closeErr
		}
	}

	for _, i := range needIdx {
		sp := specs[i]
		dst := filepath.Join(outDir, filepath.FromSlash(sp.rel))
		specH := specHash(synthRecipeVersion, sp.rel, sp.format)
		existedBefore := FileExistsOnDisk(dst)
		srcPath, seedErr := buildSeed(sp.rel)
		if seedErr != nil {
			items = append(items, SampleItem{
				Category: "heic-webp-tiff", Path: sp.rel, Title: sp.title, Source: "sips", Purpose: sp.purpose, SpecHash: specH, Status: "failed", Error: seedErr.Error(),
			})
			continue
		}
		if convErr := ConvertWithSips(ctx, srcPath, dst, sp.format); convErr != nil {
			items = append(items, SampleItem{
				Category: "heic-webp-tiff", Path: sp.rel, Title: sp.title, Source: "sips", Purpose: sp.purpose, SpecHash: specH, Status: "failed", Error: convErr.Error(),
			})
			continue
		}
		sz, sha, _ := statAndSHA256(dst)
		items = append(items, SampleItem{
			Category: "heic-webp-tiff",
			Path:     sp.rel,
			Title:    sp.title,
			Source:   "sips",
			Purpose:  sp.purpose,
			SpecHash: specH,
			Status:   ActionStatus(existedBefore, "created"),
			Size:     sz,
			SHA256:   sha,
		})
	}
	return items
}

func generateColorAndAlphaSamples(ctx context.Context, outDir string, state *RunState) []SampleItem {
	dir := filepath.Join(outDir, "04-color-and-alpha")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return []SampleItem{{Category: "color", Path: "04-color-and-alpha", Status: "failed", Error: err.Error()}}
	}

	srgbICC, _ := ReadSystemICC("sRGB Profile.icc")
	p3ICC, _ := ReadSystemICC("Display P3.icc")

	var items []SampleItem

	alphaRel := "04-color-and-alpha/alpha_gradient_edges.png"
	itAlpha := ensureSynthesizedFile("color", alphaRel, outDir, specHash(synthRecipeVersion, alphaRel), state, func() ([]byte, error) {
		const w, h = 1200, 800
		img := image.NewNRGBA(image.Rect(0, 0, w, h))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				dx := float64(x-w/2) / float64(w/2)
				dy := float64(y-h/2) / float64(h/2)
				dist := math.Hypot(dx, dy)
				alpha := 0.0
				if dist < 0.92 {
					alpha = math.Min(1.0, (0.92-dist)/0.35)
				}
				r := uint8(230 * (1.0 - float64(x)/float64(w)))
				g := uint8(200 * (float64(y) / float64(h)))
				b := uint8(240 * (float64(x) / float64(w)))
				img.SetNRGBA(x, y, color.NRGBA{R: r, G: g, B: b, A: uint8(math.Round(alpha * 255))})
			}
		}
		DrawLabelNRGBA(img, LabelSpec{
			Badge: "ALPHA EDGE",
			Title: "ALPHA GRADIENT",
			Lines: []string{"1200x800 | NO BLACK FRINGE TEST"},
		})
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		return buf.Bytes(), nil
	})
	itAlpha.Title = "Alpha Gradient Edges PNG"
	itAlpha.Purpose = "Verify unpremultiplied alpha preserves bright translucent edges without black halo"
	items = append(items, itAlpha)

	grayRel := "04-color-and-alpha/color_grayscale.png"
	itGray := ensureSynthesizedFile("color", grayRel, outDir, specHash(synthRecipeVersion, grayRel), state, func() ([]byte, error) {
		const w, h = 1200, 800
		img := image.NewGray(image.Rect(0, 0, w, h))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				v := uint8((x * 255) / w) // #nosec G115 -- x < w, result in [0,255].
				if (x/80+y/80)%2 == 0 {
					v = uint8(255 - int(v)) // #nosec G115 -- bounded in [0,255].
				}
				img.SetGray(x, y, color.Gray{Y: v})
			}
		}
		DrawLabelGray(img, LabelSpec{
			Badge: "GRAYSCALE",
			Title: "8-BIT MONOCHROME",
			Lines: []string{"1200x800 | GRAYSCALE PNG"},
		})
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		return buf.Bytes(), nil
	})
	itGray.Title = "8-bit Grayscale PNG"
	itGray.Purpose = "Verify true grayscale color model decodes cleanly to sRGB"
	items = append(items, itGray)

	untaggedRel := "04-color-and-alpha/color_no_icc_untagged.jpg"
	itUntagged := ensureSynthesizedFile("color", untaggedRel, outDir, specHash(synthRecipeVersion, untaggedRel), state, func() ([]byte, error) {
		return encodeSolidGradientJPEG(1200, 800, 0xCC, 0x66, 0x22, ExifData{Orientation: 1}, nil, &LabelSpec{
			Badge: "NO ICC",
			Title: "UNTAGGED JPEG",
			Lines: []string{"1200x800 | NO ICC PROFILE"},
		})
	})
	itUntagged.Title = "Untagged JPEG (No ICC Profile)"
	itUntagged.Purpose = "Verify images without embedded ICC fallback cleanly to sRGB"
	items = append(items, itUntagged)

	directRel := "04-color-and-alpha/jpeg_srgb_direct_copy.jpg"
	itDirect := ensureSynthesizedFile("color", directRel, outDir, specHash(synthRecipeVersion, directRel), state, func() ([]byte, error) {
		return encodeSolidGradientJPEG(1600, 1066, 0x22, 0x88, 0x55, ExifData{Orientation: 1}, srgbICC, &LabelSpec{
			Badge: "FAST PATH",
			Title: "sRGB DIRECT COPY",
			Lines: []string{"1600x1066 <=2560px | ORIENT=1"},
		})
	})
	itDirect.Title = "sRGB Upright JPEG <=2560px"
	itDirect.Purpose = "Verify S2 Lightbox preview direct-copy fast path without re-encoding"
	items = append(items, itDirect)

	p3Rel := "04-color-and-alpha/jpeg_p3_reencode.jpg"
	itP3Big := ensureSynthesizedFile("color", p3Rel, outDir, specHash(synthRecipeVersion, p3Rel), state, func() ([]byte, error) {
		return encodeSolidGradientJPEG(3200, 2133, 0xEE, 0x33, 0x22, ExifData{Orientation: 1}, p3ICC, &LabelSpec{
			Badge: "RE-ENCODE",
			Title: "P3 >2560PX JPEG",
			Lines: []string{"3200x2133 DISPLAY P3 -> 2560PX sRGB"},
		})
	})
	itP3Big.Title = "Large Display P3 JPEG (3200x2133)"
	itP3Big.Purpose = "Verify S2 Lightbox downscales >2560px wide-gamut JPEG to sRGB"
	items = append(items, itP3Big)

	cmykRel := "04-color-and-alpha/color_cmyk.jpg"
	cmykDst := filepath.Join(outDir, filepath.FromSlash(cmykRel))
	cmykPurpose := "Verify CMYK JPEG converts cleanly to sRGB display"
	cmykSpecH := specHash(synthRecipeVersion, cmykRel, "cmyk")
	if cmykICC, ok := SystemICCPath("Generic CMYK Profile.icc"); ok && HasSips() {
		if skipped, skip := state.ShouldSkipSynth(cmykRel, cmykDst, cmykSpecH, false); skip {
			skipped.Category = "color"
			skipped.Title = "CMYK JPEG (Generic CMYK Profile)"
			skipped.Source = "sips"
			skipped.Purpose = cmykPurpose
			items = append(items, skipped)
			return items
		}
		existedBefore := FileExistsOnDisk(cmykDst)
		seedDir, mkErr := os.MkdirTemp("", "folio-cmyk-seed-*")
		if mkErr != nil {
			items = append(items, SampleItem{Category: "color", Path: cmykRel, Title: "CMYK JPEG", Source: "sips", Purpose: cmykPurpose, SpecHash: cmykSpecH, Status: "failed", Error: mkErr.Error()})
			return items
		}
		defer func() {
			_ = os.RemoveAll(seedDir)
		}()
		seedBytes, encErr := encodeSolidGradientJPEG(1600, 1066, 0x33, 0x66, 0x99, ExifData{Orientation: 1}, srgbICC, &LabelSpec{
			Badge: "COLOR SPACE",
			Title: "CMYK JPEG",
			Lines: []string{"1600x1066 | GENERIC CMYK PROFILE"},
		})
		if encErr != nil {
			items = append(items, SampleItem{Category: "color", Path: cmykRel, Title: "CMYK JPEG", Source: "sips", Purpose: cmykPurpose, SpecHash: cmykSpecH, Status: "failed", Error: encErr.Error()})
			return items
		}
		seedPath := filepath.Join(seedDir, "cmyk_seed.jpg")
		if wErr := os.WriteFile(seedPath, seedBytes, 0o600); wErr != nil {
			items = append(items, SampleItem{Category: "color", Path: cmykRel, Title: "CMYK JPEG", Source: "sips", Purpose: cmykPurpose, SpecHash: cmykSpecH, Status: "failed", Error: wErr.Error()})
			return items
		}
		if err := ConvertProfileWithSips(ctx, seedPath, cmykDst, cmykICC); err != nil {
			items = append(items, SampleItem{Category: "color", Path: cmykRel, Title: "CMYK JPEG", Source: "sips", Purpose: cmykPurpose, SpecHash: cmykSpecH, Status: "failed", Error: err.Error()})
		} else {
			sz, sha, _ := statAndSHA256(cmykDst)
			items = append(items, SampleItem{
				Category: "color",
				Path:     cmykRel,
				Title:    "CMYK JPEG (Generic CMYK Profile)",
				Source:   "sips",
				Purpose:  cmykPurpose,
				SpecHash: cmykSpecH,
				Status:   ActionStatus(existedBefore, "created"),
				Size:     sz,
				SHA256:   sha,
			})
		}
	} else {
		items = append(items, SampleItem{
			Category: "color",
			Path:     cmykRel,
			Title:    "CMYK JPEG",
			Source:   "sips",
			Purpose:  cmykPurpose,
			SpecHash: cmykSpecH,
			Status:   "skipped",
			Error:    "Generic CMYK Profile.icc or sips unavailable",
		})
	}

	return items
}

func generateFallbackOrientations1To8(outDir string, state *RunState) []SampleItem {
	dir := filepath.Join(outDir, "05-orientation-1-8")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return []SampleItem{{Category: "orientation", Path: "05-orientation-1-8", Status: "failed", Error: err.Error()}}
	}

	items := make([]SampleItem, 0, 8)
	for orient := 1; orient <= 8; orient++ {
		rel := fmt.Sprintf("05-orientation-1-8/synth_orient_%d.jpg", orient)
		o := orient
		it := ensureSynthesizedFile("orientation", rel, outDir, specHash(synthRecipeVersion, rel, strconv.Itoa(o)), state, func() ([]byte, error) {
			upright := drawOrientationGlyphF(800, 520, o)
			raw := inverseTransformForOrientation(upright, o)
			var jpgBuf bytes.Buffer
			if err := jpeg.Encode(&jpgBuf, raw, &jpeg.Options{Quality: 90}); err != nil {
				return nil, err
			}
			exifTIFF, err := BuildExifTIFF(ExifData{
				Make:        "Folio Test",
				Model:       fmt.Sprintf("Orient-%d", o),
				Orientation: uint16(o), // #nosec G115 -- o in [1,8].
			})
			if err != nil {
				return nil, err
			}
			return InjectJPEGSegments(jpgBuf.Bytes(), exifTIFF, nil)
		})
		it.Title = fmt.Sprintf("Synthesized EXIF Orientation %d", o)
		it.Purpose = "Verify EXIF orientation transform & dimension swap"
		items = append(items, it)
	}
	return items
}

func generateExifAndCJKSamples(outDir string, state *RunState) []SampleItem {
	dir := filepath.Join(outDir, "06-exif-and-cjk")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return []SampleItem{{Category: "exif", Path: "06-exif-and-cjk", Status: "failed", Error: err.Error()}}
	}

	p3ICC, _ := ReadSystemICC("Display P3.icc")
	srgbICC, _ := ReadSystemICC("sRGB Profile.icc")

	fullData := fullShootingExif()
	slowLensData := ExifData{
		Make:               "Leica",
		Model:              "M11",
		DateTime:           "2025:02:14 21:15:30",
		Orientation:        1,
		ExposureNum:        5,
		ExposureDen:        2,
		FNumberNum:         8,
		FNumberDen:         1,
		ISO:                64,
		DateTimeOriginal:   "2025:02:14 21:15:30",
		OffsetTimeOriginal: "+08:00",
		HasExposureBias:    true,
		ExposureBiasNum:    1,
		ExposureBiasDen:    3,
		FocalLengthNum:     50,
		FocalLengthDen:     1,
		FocalLength35mm:    50,
		BodySerial:         "BODY-M11-9988",
		LensModel:          "APO-Summicron-M 50mm f/2 ASPH. Limited Heritage Special Edition with Optical Metal Hood",
		LensSerial:         "LENS-APO-7766",
		HasGPS:             true,
		GPSLat:             35.0116,
		GPSLon:             135.7681,
		HasGPSAlt:          true,
		GPSAlt:             42.0,
	}

	var items []SampleItem

	fullRel := "06-exif-and-cjk/exif_full_15fields_neg_gps.jpg"
	itFull := ensureSynthesizedFile("exif", fullRel, outDir, specHash(synthRecipeVersion, fullRel), state, func() ([]byte, error) {
		return encodeSolidGradientJPEG(1600, 1066, 0xA8, 0x42, 0x35, fullData, srgbICC, &LabelSpec{
			Badge: "EXIF 15 FIELDS",
			Title: "FUJIFILM X-T5 + NEG GPS",
			Lines: []string{
				"23mm (35mm) f/1.4  1/4000s  ISO 400",
				"GPS: -33.86S  -70.65W  -12.5m | +09:00",
				"BODY-12345 / LENS-98765",
			},
		})
	})
	itFull.Title = "Full 15-field EXIF + Negative GPS + Serials"
	itFull.Purpose = "Verify all 15 EXIF/GPS/serial fields, negative S/W/altitude & S5 privacy stripping"
	items = append(items, itFull)

	slowRel := "06-exif-and-cjk/exif_slow_shutter_long_lens.jpg"
	itSlow := ensureSynthesizedFile("exif", slowRel, outDir, specHash(synthRecipeVersion, slowRel), state, func() ([]byte, error) {
		return encodeSolidGradientJPEG(1600, 1066, 0x22, 0x33, 0x55, slowLensData, srgbICC, &LabelSpec{
			Badge: "LONG LENS + SLOW",
			Title: "LEICA M11 | 2.5s f/8",
			Lines: []string{
				"50mm  ISO 64  +0.33 EV  2025-02-14",
				"LONG LENS TRUNCATION & TOOLTIP TEST",
			},
		})
	})
	itSlow.Title = "Slow Shutter (2.5s) + Ultra-Long Lens Name"
	itSlow.Purpose = "Verify Inspector single-line lens truncation, tooltip & slow shutter formatting"
	items = append(items, itSlow)

	cjkLongRel := "06-exif-and-cjk/L1040892_京都秋日_精修终版_Final.png"
	itCJKLong := ensureSynthesizedFile("exif", cjkLongRel, outDir, specHash(synthRecipeVersion, cjkLongRel), state, func() ([]byte, error) {
		img := drawColorRamp(1200, 800, 0xC8, 0x5A, 0x32)
		DrawLabelNRGBA(img, LabelSpec{
			Badge: "CJK LONG NAME",
			Title: "L1040892...FINAL.PNG",
			Lines: []string{"1200x800 | MIDDLE TRUNCATE", "FTS5 TRIGRAM CJK SEARCH TEST"},
		})
		var buf bytes.Buffer
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		exifTIFF, err := BuildExifTIFF(slowLensData)
		if err != nil {
			return nil, err
		}
		var chunks []PNGChunk
		if len(p3ICC) > 0 {
			if c, cErr := MakeICCPChunk("Display P3", p3ICC); cErr == nil {
				chunks = append(chunks, c)
			}
		}
		chunks = append(chunks, MakeEXIfChunk(exifTIFF))
		return InjectPNGChunks(buf.Bytes(), chunks)
	})
	itCJKLong.Title = "Long Mixed CJK Filename (PNG)"
	itCJKLong.Purpose = "Verify DESIGN.md middle truncation and >=3 char CJK FTS5 trigram search"
	items = append(items, itCJKLong)

	cjkShortRel := "06-exif-and-cjk/胶片_京.jpg"
	itCJKShort := ensureSynthesizedFile("exif", cjkShortRel, outDir, specHash(synthRecipeVersion, cjkShortRel), state, func() ([]byte, error) {
		return encodeSolidGradientJPEG(1200, 800, 0x55, 0x77, 0x44, fullData, srgbICC, &LabelSpec{
			Badge: "CJK <3 RUNES",
			Title: "SHORT CJK LIKE TEST",
			Lines: []string{"1200x800 | 1-2 CHAR LIKE FALLBACK"},
		})
	})
	itCJKShort.Title = "Short 2-Char CJK Filename"
	itCJKShort.Purpose = "Verify <3 rune CJK parameterized LIKE search fallback (e.g. 京 / 胶片)"
	items = append(items, itCJKShort)

	specialSpecs := []struct {
		name  string
		title string
		line  string
	}{
		{"fts_OR_50%_kebab-case_under_score.jpg", "FTS5 / LIKE ESCAPE #1", "TOKENS: OR  50%  -  _"},
	}
	if runtime.GOOS != "windows" {
		specialSpecs = append(specialSpecs, struct {
			name  string
			title string
			line  string
		}{`fts_quote"star*backslash\.jpg`, "FTS5 / LIKE ESCAPE #2", `CHARS: "  *  \`})
	}
	for _, sp := range specialSpecs {
		rel := "06-exif-and-cjk/" + sp.name
		s := sp
		it := ensureSynthesizedFile("exif", rel, outDir, specHash(synthRecipeVersion, rel), state, func() ([]byte, error) {
			return encodeSolidGradientJPEG(1000, 750, 0x66, 0x55, 0x88, fullData, srgbICC, &LabelSpec{
				Badge: "SEARCH ESCAPE",
				Title: s.title,
				Lines: []string{s.line},
			})
		})
		it.Title = s.title
		it.Purpose = "Verify FTS5/SQL special operators (- * \" OR % _ \\) search safely without SQL errors"
		items = append(items, it)
	}

	return items
}

func generateLayoutEdgeSamples(outDir string, state *RunState) []SampleItem {
	dir := filepath.Join(outDir, "07-gallery-layouts")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return []SampleItem{{Category: "gallery", Path: "07-gallery-layouts", Status: "failed", Error: err.Error()}}
	}

	srgbICC, _ := ReadSystemICC("sRGB Profile.icc")
	specs := []struct {
		name    string
		title   string
		purpose string
		w, h    int
		r, g, b uint8
		label   LabelSpec
	}{
		{
			name:    "extreme_pano_5to1.jpg",
			title:   "Extreme Panorama 5:1 (4000x800)",
			purpose: "Verify justifiedLayout MAX_ASPECT=3.5 clamp on ultra-wide panoramas",
			w:       4000,
			h:       800,
			r:       0x35,
			g:       0x60,
			b:       0x90,
			label: LabelSpec{
				Badge: "ASPECT >3.5",
				Title: "PANORAMA 5:1 (4000x800)",
				Lines: []string{"JUSTIFIED LAYOUT MAX_ASPECT CLAMP TEST"},
			},
		},
		{
			name:    "extreme_tall_1to4.jpg",
			title:   "Extreme Tall 1:4 (600x2400)",
			purpose: "Verify justifiedLayout MIN_ASPECT=0.35 clamp on ultra-tall strips",
			w:       600,
			h:       2400,
			r:       0x80,
			g:       0x45,
			b:       0x65,
			label: LabelSpec{
				Badge:   "ASPECT <0.35",
				Title:   "TALL 1:4",
				Lines:   []string{"600x2400", "MIN_ASPECT 0.35", "LAYOUT CLAMP"},
				Compact: true,
			},
		},
		{
			name:    "small_under_800px.jpg",
			title:   "Small Source <800px (640x420)",
			purpose: "Verify thumbnail/preview/export never-upscale rule on small images",
			w:       640,
			h:       420,
			r:       0x40,
			g:       0x90,
			b:       0x70,
			label: LabelSpec{
				Badge:   "SMALL <800PX",
				Title:   "640x420 NO UPSCALE",
				Lines:   []string{"GRID & LIGHTBOX NEVER UPSCALE", "SOURCE <= 800PX CHECK"},
				Compact: true,
			},
		},
		{
			name:    "tone_dark_night.jpg",
			title:   "Low-Key Dark Scene (1600x1066)",
			purpose: "Verify neutral darkroom (#111111) border & selection contrast on dark frames",
			w:       1600,
			h:       1066,
			r:       0x16,
			g:       0x18,
			b:       0x1D,
			label: LabelSpec{
				Badge: "LOW-KEY TONE",
				Title: "DARK NIGHT #111111",
				Lines: []string{"1600x1066 | DARKROOM CANVAS CONTRAST"},
			},
		},
		{
			name:    "tone_highkey_snow.jpg",
			title:   "High-Key Snow Scene (1600x1066)",
			purpose: "Verify neutral paper light (#F5F5F5) border & selection contrast on bright frames",
			w:       1600,
			h:       1066,
			r:       0xEC,
			g:       0xEE,
			b:       0xF0,
			label: LabelSpec{
				Badge:     "HIGH-KEY TONE",
				Title:     "BRIGHT SNOW #F5F5F5",
				Lines:     []string{"1600x1066 | PAPER LIGHT CANVAS CONTRAST"},
				LightCard: true,
			},
		},
	}

	items := make([]SampleItem, 0, len(specs))
	for _, sp := range specs {
		rel := "07-gallery-layouts/" + sp.name
		s := sp
		it := ensureSynthesizedFile("gallery", rel, outDir, specHash(synthRecipeVersion, rel, strconv.Itoa(s.w), strconv.Itoa(s.h)), state, func() ([]byte, error) {
			return encodeSolidGradientJPEG(s.w, s.h, s.r, s.g, s.b, ExifData{Orientation: 1}, srgbICC, &s.label)
		})
		it.Title = s.title
		it.Purpose = s.purpose
		items = append(items, it)
	}
	return items
}

func generateCorruptAndIgnoredSamples(outDir string, state *RunState) []SampleItem {
	dir := filepath.Join(outDir, "08-corrupt-ignored")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return []SampleItem{{Category: "corrupt", Path: "08-corrupt-ignored", Status: "failed", Error: err.Error()}}
	}

	var items []SampleItem

	validJPG, err := encodeSolidGradientJPEG(800, 600, 0x77, 0x88, 0x99, ExifData{Orientation: 1}, nil, &LabelSpec{
		Badge: "IGNORED TEST",
		Title: "VALID PAYLOAD",
		Lines: []string{"SHOULD BE IGNORED BY SCANNER"},
	})
	if err != nil {
		return []SampleItem{{Category: "corrupt", Path: "08-corrupt-ignored", Status: "failed", Error: err.Error()}}
	}
	truncLen := min(512, len(validJPG))

	rawFiles := []struct {
		rel       string
		title     string
		purpose   string
		allowZero bool
		data      []byte
	}{
		{"08-corrupt-ignored/corrupt_truncated.jpg", "Truncated JPEG (512 bytes)", "Verify scanner tolerates corrupt JPEG without aborting scan", false, validJPG[:truncLen]},
		{"08-corrupt-ignored/corrupt_zero_byte.png", "Zero-Byte PNG", "Verify scanner & thumbhash_failed_rev tolerate 0-byte image", true, []byte{}},
		{"08-corrupt-ignored/corrupt_bad_header.png", "Invalid Header PNG", "Verify corrupt header records failure without infinite retry", false, []byte("NOT_A_REAL_PNG_HEADER_CORRUPT_DATA_0123456789")},
		{"08-corrupt-ignored/ignored_notes.txt", "Non-Image Text File", "Verify unsupported extensions are ignored during scan", false, []byte("Non-image text file for Folio scanner ignore test.\n")},
		{"08-corrupt-ignored/.DS_Store", "macOS .DS_Store", "Verify ShouldIgnore skips .DS_Store", false, []byte{0x00, 0x00, 0x00, 0x01, 'B', 'u', 'd', '1'}},
		{"08-corrupt-ignored/._ghost_photo.jpg", "AppleDouble ._ File", "Verify ShouldIgnore skips ._* resource fork sidecars", false, validJPG},
		{"08-corrupt-ignored/.git/ignored_in_git.jpg", "File inside .git/", "Verify ShouldIgnore skips .git directory tree", false, validJPG},
	}

	for _, rf := range rawFiles {
		dst := filepath.Join(outDir, filepath.FromSlash(rf.rel))
		it := ensureRawBytes("corrupt", rf.rel, dst, rf.data, rf.allowZero, specHash(synthRecipeVersion, rf.rel), state)
		it.Title = rf.title
		it.Purpose = rf.purpose
		items = append(items, it)
	}

	emptyRel := "08-corrupt-ignored/empty-subdir"
	emptySub := filepath.Join(dir, "empty-subdir")
	emptySpecH := specHash(synthRecipeVersion, emptyRel)
	emptyItem := SampleItem{
		Category: "corrupt",
		Path:     emptyRel,
		Title:    "Empty Directory",
		Source:   "local",
		Purpose:  "Verify scanner handles empty subdirectories cleanly",
		SpecHash: emptySpecH,
	}
	if info, statErr := os.Stat(emptySub); statErr == nil && info.IsDir() && state.Policy != PolicyOverwrite {
		emptyItem.Status = "skipped"
	} else {
		existed := FileExistsOnDisk(emptySub)
		if mkErr := os.MkdirAll(emptySub, 0o750); mkErr != nil {
			emptyItem.Status = "failed"
			emptyItem.Error = mkErr.Error()
		} else {
			emptyItem.Status = ActionStatus(existed, "created")
		}
	}
	items = append(items, emptyItem)

	symRel := "08-corrupt-ignored/symlink_to_valid.jpg"
	symDst := filepath.Join(outDir, filepath.FromSlash(symRel))
	symTarget := filepath.Join("..", "06-exif-and-cjk", "胶片_京.jpg")
	symSpecH := specHash(synthRecipeVersion, symRel, symTarget)
	symItem := SampleItem{
		Category: "corrupt",
		Path:     symRel,
		Title:    "Symlink to Valid Image",
		Source:   symTarget,
		Purpose:  "Verify ShouldIgnore skips symbolic links",
		SpecHash: symSpecH,
	}
	curTarget, readlinkErr := os.Readlink(symDst)
	existed := FileExistsOnDisk(symDst)
	switch {
	case state.Policy == PolicySkip && existed:
		symItem.Status = "skipped"
	case state.Policy == PolicySync && readlinkErr == nil && curTarget == symTarget:
		symItem.Status = "skipped"
	default:
		if existed {
			_ = os.Remove(symDst)
		}
		if symErr := os.Symlink(symTarget, symDst); symErr != nil {
			symItem.Status = "failed"
			symItem.Error = symErr.Error()
		} else {
			symItem.Status = ActionStatus(existed, "created")
		}
	}
	items = append(items, symItem)

	return items
}

func generateStressSamples(ctx context.Context, outDir string, count int, workers int, state *RunState) []SampleItem {
	if count <= 0 {
		return nil
	}
	dir := filepath.Join(outDir, "09-stress-1000")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return []SampleItem{{Category: "stress", Path: "09-stress-1000", Status: "failed", Error: err.Error()}}
	}

	if workers <= 0 {
		workers = runtime.NumCPU()
	}

	type dim struct{ w, h int }
	dims := []dim{{900, 600}, {600, 900}, {800, 600}, {700, 700}, {960, 540}}

	items := make([]SampleItem, count)
	var next atomic.Int64
	var wg sync.WaitGroup

	for w := 0; w < workers; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				if ctx.Err() != nil {
					return
				}
				idx := int(next.Add(1)) - 1
				if idx >= count {
					return
				}
				d := dims[idx%len(dims)]
				rel := fmt.Sprintf("09-stress-1000/stress_%04d.jpg", idx+1)
				dst := filepath.Join(outDir, filepath.FromSlash(rel))
				title := fmt.Sprintf("Stress Sample #%04d (%dx%d)", idx+1, d.w, d.h)
				purpose := "Verify high-volume scan, virtual grid scroll & thumbnail LRU eviction"
				specH := specHash(synthRecipeVersion, rel, strconv.Itoa(d.w), strconv.Itoa(d.h))

				if skipped, ok := state.ShouldSkipSynth(rel, dst, specH, false); ok {
					skipped.Category = "stress"
					skipped.Title = title
					skipped.Source = "synth"
					skipped.Purpose = purpose
					items[idx] = skipped
					continue
				}

				existedBefore := FileExistsOnDisk(dst)
				r := uint8((idx * 37) % 256) // #nosec G115 -- modulo 256.
				g := uint8((idx * 73) % 256) // #nosec G115 -- modulo 256.
				b := uint8((idx * 19) % 256) // #nosec G115 -- modulo 256.
				jpgBytes, err := encodeSolidGradientJPEG(d.w, d.h, r, g, b, ExifData{
					Make:        "Folio Stress",
					Model:       fmt.Sprintf("Unit-%04d", idx+1),
					Orientation: 1,
				}, nil, &LabelSpec{
					Badge:   "STRESS TEST",
					Title:   fmt.Sprintf("#%04d", idx+1),
					Lines:   []string{fmt.Sprintf("%dx%d | UNIQUE XXHASH", d.w, d.h)},
					Compact: true,
				})
				if err != nil {
					items[idx] = SampleItem{Category: "stress", Path: rel, Title: title, Source: "synth", Purpose: purpose, SpecHash: specH, Status: "failed", Error: err.Error()}
					continue
				}
				sz, sha, err := writeBytesIdempotent(dst, jpgBytes, true)
				if err != nil {
					items[idx] = SampleItem{Category: "stress", Path: rel, Title: title, Source: "synth", Purpose: purpose, SpecHash: specH, Status: "failed", Error: err.Error()}
					continue
				}
				items[idx] = SampleItem{
					Category: "stress",
					Path:     rel,
					Title:    title,
					Source:   "synth",
					Purpose:  purpose,
					SpecHash: specH,
					Status:   ActionStatus(existedBefore, "created"),
					Size:     sz,
					SHA256:   sha,
				}
			}
		}()
	}
	wg.Wait()

	for i := range items {
		if items[i].Path == "" {
			items[i] = SampleItem{
				Category: "stress",
				Path:     fmt.Sprintf("09-stress-1000/stress_%04d.jpg", i+1),
				Source:   "synth",
				Status:   "failed",
				Error:    context.Canceled.Error(),
			}
		}
	}
	return items
}

func generateWatermarkAssets(outDir string, state *RunState) []SampleItem {
	dir := filepath.Join(outDir, "_assets-not-indexed")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return []SampleItem{{Category: "watermarks", Path: "_assets-not-indexed", Status: "failed", Error: err.Error()}}
	}

	var items []SampleItem
	lRel := "_assets-not-indexed/watermark_light.png"
	itLight := ensureSynthesizedFile("watermarks", lRel, outDir, specHash(synthRecipeVersion, lRel), state, func() ([]byte, error) {
		return encodeWatermarkBannerPNG(800, 240, color.NRGBA{R: 250, G: 250, B: 250, A: 225})
	})
	itLight.Title = "Light Text Watermark PNG"
	itLight.Purpose = "S6 export overlay for dark photos (short-edge percentage scaling)"
	items = append(items, itLight)

	dRel := "_assets-not-indexed/watermark_dark.png"
	itDark := ensureSynthesizedFile("watermarks", dRel, outDir, specHash(synthRecipeVersion, dRel), state, func() ([]byte, error) {
		return encodeWatermarkBannerPNG(800, 240, color.NRGBA{R: 22, G: 22, B: 24, A: 225})
	})
	itDark.Title = "Dark Text Watermark PNG"
	itDark.Purpose = "S6 export overlay for bright photos (short-edge percentage scaling)"
	items = append(items, itDark)

	sRel := "_assets-not-indexed/watermark_stamp.png"
	itStamp := ensureSynthesizedFile("watermarks", sRel, outDir, specHash(synthRecipeVersion, sRel), state, func() ([]byte, error) {
		return encodeStampPNG(320)
	})
	itStamp.Title = "Vermilion Seal Stamp PNG"
	itStamp.Purpose = "S6 export square seal watermark test"
	items = append(items, itStamp)

	return items
}

func generateExternalVolumeDMG(ctx context.Context, outDir string, state *RunState) []SampleItem {
	rel := "_external-volume/folio-external-test.dmg"
	dmgPath := filepath.Join(outDir, filepath.FromSlash(rel))
	title := "APFS Removable Volume Test Image"
	purpose := "Simulate external SSD mount/unmount for offline root and Relocate verification"
	specH := specHash(synthRecipeVersion, rel)

	if !HasHdiutil() {
		return []SampleItem{{
			Category: "dmg",
			Path:     rel,
			Title:    title,
			Source:   "hdiutil",
			Purpose:  purpose,
			SpecHash: specH,
			Status:   "skipped",
			Error:    "hdiutil unavailable on non-macOS host",
		}}
	}

	if skipped, ok := state.ShouldSkipSynth(rel, dmgPath, specH, false); ok {
		_ = writeDMGGuide(filepath.Dir(dmgPath), dmgPath)
		skipped.Category = "dmg"
		skipped.Title = title
		skipped.Source = "hdiutil"
		skipped.Purpose = purpose
		return []SampleItem{skipped}
	}

	existedBefore := FileExistsOnDisk(dmgPath)

	seedDir, err := os.MkdirTemp("", "folio-ext-seeds-*")
	if err != nil {
		return []SampleItem{{Category: "dmg", Path: rel, Title: title, Source: "hdiutil", Purpose: purpose, SpecHash: specH, Status: "failed", Error: err.Error()}}
	}
	defer func() {
		_ = os.RemoveAll(seedDir)
	}()

	var seeds []string
	for i := 1; i <= 3; i++ {
		p := filepath.Join(seedDir, fmt.Sprintf("EXT_VOLUME_%02d.jpg", i))
		b, encErr := encodeSolidGradientJPEG(1200, 800, uint8(40*i), uint8(100+30*i), uint8(200-30*i), ExifData{ // #nosec G115 -- i in [1,3].
			Make:             "Folio External",
			Model:            fmt.Sprintf("VolumeTest-%d", i),
			DateTimeOriginal: "2026:12:01 10:00:00",
			Orientation:      1,
		}, nil, &LabelSpec{
			Badge: "EXTERNAL DMG",
			Title: fmt.Sprintf("VOLUME PHOTO #%02d", i),
			Lines: []string{"1200x800 | EJECT FOR OFFLINE TEST"},
		})
		if encErr != nil {
			return []SampleItem{{Category: "dmg", Path: rel, Title: title, Source: "hdiutil", Purpose: purpose, SpecHash: specH, Status: "failed", Error: encErr.Error()}}
		}
		if wErr := os.WriteFile(p, b, 0o600); wErr != nil {
			return []SampleItem{{Category: "dmg", Path: rel, Title: title, Source: "hdiutil", Purpose: purpose, SpecHash: specH, Status: "failed", Error: wErr.Error()}}
		}
		seeds = append(seeds, p)
	}

	if err := CreateExternalVolumeDMG(ctx, dmgPath, seeds); err != nil {
		return []SampleItem{{Category: "dmg", Path: rel, Title: title, Source: "hdiutil", Purpose: purpose, SpecHash: specH, Status: "failed", Error: err.Error()}}
	}
	if err := writeDMGGuide(filepath.Dir(dmgPath), dmgPath); err != nil {
		return []SampleItem{{Category: "dmg", Path: rel, Title: title, Source: "hdiutil", Purpose: purpose, SpecHash: specH, Status: "failed", Error: err.Error()}}
	}
	sz, sha, _ := statAndSHA256(dmgPath)
	return []SampleItem{{
		Category: "dmg",
		Path:     rel,
		Title:    title,
		Source:   "hdiutil",
		Purpose:  purpose,
		SpecHash: specH,
		Status:   ActionStatus(existedBefore, "created"),
		Size:     sz,
		SHA256:   sha,
	}}
}

func writeDMGGuide(dir, dmgPath string) error {
	guide := fmt.Sprintf(`Mount external test volume:
  hdiutil attach %q

Then add /Volumes/FolioExternalTest in Folio and scan.
Simulate drive unplug (offline state) and Relocate testing:
  hdiutil detach "/Volumes/FolioExternalTest"
`, dmgPath)
	_, _, err := writeBytesIdempotent(filepath.Join(dir, "MOUNT_GUIDE.txt"), []byte(guide), true)
	return err
}

func ensure16BitPNG(
	ctx context.Context,
	category, relPath, dst string,
	w, h int,
	icc []byte,
	iccName string,
	exifTIFF []byte,
	withGrain bool,
	label LabelSpec,
	specH string,
	state *RunState,
) SampleItem {
	if skipped, ok := state.ShouldSkipSynth(relPath, dst, specH, false); ok {
		skipped.Category = category
		skipped.Source = "synth-16bit"
		return skipped
	}
	if err := ctx.Err(); err != nil {
		return SampleItem{Category: category, Path: relPath, Source: "synth-16bit", SpecHash: specH, Status: "failed", Error: err.Error()}
	}

	existedBefore := FileExistsOnDisk(dst)

	var chunks []PNGChunk
	if len(icc) > 0 {
		c, err := MakeICCPChunk(iccName, icc)
		if err != nil {
			return SampleItem{Category: category, Path: relPath, Source: "synth-16bit", SpecHash: specH, Status: "failed", Error: err.Error()}
		}
		chunks = append(chunks, c)
	}
	if len(exifTIFF) > 0 {
		chunks = append(chunks, MakeEXIfChunk(exifTIFF))
	}

	overlay := BuildLabelOverlay16(w, h, label)

	tmp, err := os.CreateTemp(filepath.Dir(dst), ".tmp-png16-*")
	if err != nil {
		return SampleItem{Category: category, Path: relPath, Source: "synth-16bit", SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	var seed uint64 = 0x9E3779B97F4A7C15
	err = Encode16BitRGBPNG(tmp, w, h, func(x, y int) (uint16, uint16, uint16) {
		r := (x * 65535) / w
		g := (y * 65535) / h
		b := ((w - x + y) * 65535) / (w + h)
		if withGrain {
			seed ^= seed << 13
			seed ^= seed >> 7
			seed ^= seed << 17
			noise := int(seed&0x1FFF) - 0x1000
			r = clampUint16Int(r + noise)
			g = clampUint16Int(g + noise)
			b = clampUint16Int(b + noise)
		}
		return overlay.Composite16(x, y, uint16(r), uint16(g), uint16(b)) // #nosec G115 -- clamped to [0,65535].
	}, chunks)
	if err != nil {
		_ = tmp.Close()
		return SampleItem{Category: category, Path: relPath, Source: "synth-16bit", SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return SampleItem{Category: category, Path: relPath, Source: "synth-16bit", SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return SampleItem{Category: category, Path: relPath, Source: "synth-16bit", SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	if err := tmp.Close(); err != nil {
		return SampleItem{Category: category, Path: relPath, Source: "synth-16bit", SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	if err := os.Rename(tmpName, dst); err != nil {
		return SampleItem{Category: category, Path: relPath, Source: "synth-16bit", SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	cleanup = false

	sz, sha, _ := statAndSHA256(dst)
	return SampleItem{
		Category: category,
		Path:     relPath,
		Source:   "synth-16bit",
		SpecHash: specH,
		Status:   ActionStatus(existedBefore, "created"),
		Size:     sz,
		SHA256:   sha,
	}
}

func ensureSynthesizedFile(
	category, relPath, outDir, specH string,
	state *RunState,
	buildFn func() ([]byte, error),
) SampleItem {
	dst := filepath.Join(outDir, filepath.FromSlash(relPath))
	if skipped, ok := state.ShouldSkipSynth(relPath, dst, specH, false); ok {
		skipped.Category = category
		skipped.Source = "synth"
		return skipped
	}
	existedBefore := FileExistsOnDisk(dst)
	data, err := buildFn()
	if err != nil {
		return SampleItem{Category: category, Path: relPath, Source: "synth", SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	sz, sha, err := writeBytesIdempotent(dst, data, true)
	if err != nil {
		return SampleItem{Category: category, Path: relPath, Source: "synth", SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	return SampleItem{
		Category: category,
		Path:     relPath,
		Source:   "synth",
		SpecHash: specH,
		Status:   ActionStatus(existedBefore, "created"),
		Size:     sz,
		SHA256:   sha,
	}
}

func ensureRawBytes(category, relPath, dst string, data []byte, allowZero bool, specH string, state *RunState) SampleItem {
	if skipped, ok := state.ShouldSkipSynth(relPath, dst, specH, allowZero); ok {
		skipped.Category = category
		skipped.Source = "synth"
		return skipped
	}
	existedBefore := FileExistsOnDisk(dst)
	sz, sha, err := writeBytesIdempotent(dst, data, true)
	if err != nil {
		return SampleItem{Category: category, Path: relPath, Source: "synth", SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	return SampleItem{
		Category: category,
		Path:     relPath,
		Source:   "synth",
		SpecHash: specH,
		Status:   ActionStatus(existedBefore, "created"),
		Size:     sz,
		SHA256:   sha,
	}
}

func writeBytesIdempotent(dst string, data []byte, overwrite bool) (int64, string, error) {
	if !overwrite {
		if sz, sha, err := statAndSHA256(dst); err == nil {
			return sz, sha, nil
		}
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o750); err != nil {
		return 0, "", err
	}
	tmp, err := os.CreateTemp(filepath.Dir(dst), ".tmp-write-*")
	if err != nil {
		return 0, "", err
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return 0, "", err
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return 0, "", err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return 0, "", err
	}
	if err := tmp.Close(); err != nil {
		return 0, "", err
	}
	if err := os.Rename(tmpName, dst); err != nil {
		return 0, "", err
	}
	cleanup = false

	sum := sha256.Sum256(data)
	return int64(len(data)), hex.EncodeToString(sum[:]), nil
}

func fullShootingExif() ExifData {
	return ExifData{
		Make:               "Fujifilm",
		Model:              "X-T5",
		DateTime:           "2026:11:08 14:30:05",
		Orientation:        1,
		ExposureNum:        1,
		ExposureDen:        4000,
		FNumberNum:         14,
		FNumberDen:         10,
		ISO:                400,
		DateTimeOriginal:   "2026:11:08 14:30:05",
		OffsetTimeOriginal: "+09:00",
		HasExposureBias:    true,
		ExposureBiasNum:    -67,
		ExposureBiasDen:    100,
		FocalLengthNum:     23,
		FocalLengthDen:     1,
		FocalLength35mm:    35,
		BodySerial:         "BODY-12345",
		LensModel:          "XF23mmF1.4 R LM WR",
		LensSerial:         "LENS-98765",
		HasGPS:             true,
		GPSLat:             -33.8568,
		GPSLon:             -70.6483,
		HasGPSAlt:          true,
		GPSAlt:             -12.5,
	}
}

func encodeSolidGradientJPEG(w, h int, baseR, baseG, baseB uint8, exif ExifData, icc []byte, label *LabelSpec) ([]byte, error) {
	img := drawColorRamp(w, h, baseR, baseG, baseB)
	if label != nil {
		DrawLabelNRGBA(img, *label)
	}
	var jpgBuf bytes.Buffer
	if err := jpeg.Encode(&jpgBuf, img, &jpeg.Options{Quality: 88}); err != nil {
		return nil, err
	}
	exifTIFF, err := BuildExifTIFF(exif)
	if err != nil {
		return nil, err
	}
	return InjectJPEGSegments(jpgBuf.Bytes(), exifTIFF, icc)
}

func drawColorRamp(w, h int, baseR, baseG, baseB uint8) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		off := y * img.Stride
		yf := (y * 64) / max(1, h)
		for x := 0; x < w; x++ {
			xf := (x * 64) / max(1, w)
			img.Pix[off] = clampByte(int(baseR) + xf - 32)
			img.Pix[off+1] = clampByte(int(baseG) + yf - 32)
			img.Pix[off+2] = clampByte(int(baseB) + ((xf + yf) / 2) - 32)
			img.Pix[off+3] = 255
			off += 4
		}
	}
	return img
}

func drawTranslucentArtwork(w, h int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	cx, cy := float64(w)/2, float64(h)/2
	radius := float64(min(w, h)) * 0.42
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			if x < 16 || y < 16 || x >= w-16 || y >= h-16 {
				img.SetNRGBA(x, y, color.NRGBA{R: 34, G: 34, B: 38, A: 255})
				continue
			}
			d := math.Hypot(float64(x)-cx, float64(y)-cy)
			if d <= radius {
				ratio := 1.0 - d/radius
				a := uint8(math.Round(40 + 200*ratio))
				img.SetNRGBA(x, y, color.NRGBA{
					R: uint8(math.Round(224 * ratio)),
					G: uint8(math.Round(82 + 120*(1-ratio))),
					B: uint8(math.Round(77 + 160*(1-ratio))),
					A: a,
				})
			}
		}
	}
	return img
}

func drawOrientationGlyphF(w, h, orient int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := color.NRGBA{R: 24, G: 24, B: 28, A: 255}
			if y < 24 {
				c = color.NRGBA{R: 46, G: 180, B: 110, A: 255}
			} else if x < 24 {
				c = color.NRGBA{R: 60, G: 130, B: 220, A: 255}
			}
			fx := float64(x) / float64(w)
			fy := float64(y) / float64(h)
			inStem := fx >= 0.35 && fx <= 0.43 && fy >= 0.20 && fy <= 0.80
			inTop := fx >= 0.35 && fx <= 0.68 && fy >= 0.20 && fy <= 0.30
			inMid := fx >= 0.35 && fx <= 0.58 && fy >= 0.45 && fy <= 0.54
			if inStem || inTop || inMid {
				c = color.NRGBA{R: 224, G: 82, B: 77, A: 255}
			}
			img.SetNRGBA(x, y, c)
		}
	}
	DrawTextNRGBA(img, fmt.Sprintf("ORIENT %d", orient), 44, 44, 4, color.NRGBA{R: 245, G: 245, B: 245, A: 255})
	DrawTextNRGBA(img, fmt.Sprintf("%dx%d UPRIGHT", w, h), 44, 86, 2, color.NRGBA{R: 185, G: 185, B: 192, A: 255})
	return img
}

func inverseTransformForOrientation(upright *image.NRGBA, orient int) *image.NRGBA {
	w := upright.Bounds().Dx()
	h := upright.Bounds().Dy()
	if orient >= 5 {
		raw := image.NewNRGBA(image.Rect(0, 0, h, w))
		for y := 0; y < h; y++ {
			for x := 0; x < w; x++ {
				px := upright.NRGBAAt(x, y)
				switch orient {
				case 5:
					raw.SetNRGBA(y, x, px)
				case 6:
					raw.SetNRGBA(y, w-1-x, px)
				case 7:
					raw.SetNRGBA(h-1-y, w-1-x, px)
				case 8:
					raw.SetNRGBA(h-1-y, x, px)
				}
			}
		}
		return raw
	}

	raw := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			px := upright.NRGBAAt(x, y)
			switch orient {
			case 1:
				raw.SetNRGBA(x, y, px)
			case 2:
				raw.SetNRGBA(w-1-x, y, px)
			case 3:
				raw.SetNRGBA(w-1-x, h-1-y, px)
			case 4:
				raw.SetNRGBA(x, h-1-y, px)
			}
		}
	}
	return raw
}

func encodeWatermarkBannerPNG(w, h int, fg color.NRGBA) ([]byte, error) {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	strokeRectNRGBA(img, image.Rect(16, 16, w-16, h-16), 4, fg)
	title := "FOLIO STUDIO"
	sub := "FINE ART ARCHIVE"
	tScale := 7
	sScale := 3
	tx := (w - textWidthPx(title, tScale)) / 2
	sx := (w - textWidthPx(sub, sScale)) / 2
	DrawTextNRGBA(img, title, tx, 64, tScale, fg)
	DrawTextNRGBA(img, sub, sx, 146, sScale, color.NRGBA{R: fg.R, G: fg.G, B: fg.B, A: uint8((int(fg.A) * 3) / 4)}) // #nosec G115 -- scaled alpha <= 255.
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func encodeStampPNG(size int) ([]byte, error) {
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	red := color.NRGBA{R: 185, G: 43, B: 39, A: 235}
	strokeRectNRGBA(img, image.Rect(18, 18, size-18, size-18), 10, red)
	strokeRectNRGBA(img, image.Rect(34, 34, size-34, size-34), 3, red)
	w1 := "FOLIO"
	w2 := "PRINT"
	s := 7
	DrawTextNRGBA(img, w1, (size-textWidthPx(w1, s))/2, 84, s, red)
	DrawTextNRGBA(img, w2, (size-textWidthPx(w2, s))/2, 168, s, red)
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func injectOptionalICCP(pngBytes []byte, name string, icc []byte) ([]byte, error) {
	if len(icc) == 0 {
		return pngBytes, nil
	}
	chunk, err := MakeICCPChunk(name, icc)
	if err != nil {
		return nil, err
	}
	return InjectPNGChunks(pngBytes, []PNGChunk{chunk})
}

func clampByte(v int) uint8 {
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return uint8(v) // #nosec G115 -- clamped to [0,255].
}

func clampUint16Int(v int) int {
	if v < 0 {
		return 0
	}
	if v > 65535 {
		return 65535
	}
	return v
}
