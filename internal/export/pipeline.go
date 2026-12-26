package export

import (
	"context"
	"errors"
	"fmt"
	"image"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"unicode/utf8"

	"folio/internal/media"
)

const (
	minScalePercent = 10
	maxScalePercent = 100
)

// DefaultQuality returns the default lossy encoder quality for format (0 for lossless PNG).
func DefaultQuality(format media.Format) int {
	switch format {
	case media.FormatJPEG:
		return 90
	case media.FormatHEIC, media.FormatWebP:
		return 85
	default:
		return 0
	}
}

// ValidateOptions normalizes defaults and validates export options against supported formats.
func ValidateOptions(opts Options, supported []media.Format) (Options, error) {
	normFmt, ok := media.ParseFormat(string(opts.Format))
	if !ok || !slices.Contains(supported, normFmt) {
		return Options{}, fmt.Errorf("%w: %q", ErrUnsupportedFormat, opts.Format)
	}
	opts.Format = normFmt

	if normFmt == media.FormatPNG {
		opts.Quality = 0
	} else {
		if opts.Quality == 0 {
			opts.Quality = DefaultQuality(normFmt)
		}
		if opts.Quality < 1 || opts.Quality > 100 {
			return Options{}, fmt.Errorf("%w: %d (must be 1..100)", ErrInvalidQuality, opts.Quality)
		}
	}

	if opts.ScalePercent == 0 {
		opts.ScalePercent = maxScalePercent
	}
	if opts.ScalePercent < minScalePercent || opts.ScalePercent > maxScalePercent {
		return Options{}, fmt.Errorf("%w: %d", ErrInvalidScale, opts.ScalePercent)
	}

	if err := ValidateTemplate(opts.FilenameTemplate); err != nil {
		return Options{}, err
	}
	if strings.TrimSpace(opts.FilenameTemplate) == "" {
		opts.FilenameTemplate = defaultFilenameTemplate
	} else {
		opts.FilenameTemplate = strings.TrimSpace(opts.FilenameTemplate)
	}

	switch opts.CollisionPolicy {
	case "", CollisionSuffix:
		opts.CollisionPolicy = CollisionSuffix
	case CollisionOverwrite, CollisionSkip:
	default:
		return Options{}, fmt.Errorf("%w: unknown collision policy %q", ErrInvalidDestination, opts.CollisionPolicy)
	}

	dest := strings.TrimSpace(opts.DestinationDir)
	if dest == "" {
		return Options{}, fmt.Errorf("%w: destination folder is required", ErrInvalidDestination)
	}
	absDest, err := filepath.Abs(dest)
	if err != nil {
		return Options{}, fmt.Errorf("%w: %w", ErrInvalidDestination, err)
	}
	opts.DestinationDir = filepath.Clean(absDest)

	wm, frame, err := ValidateCompositeOptions(opts.Watermark, opts.Frame, true)
	if err != nil {
		return Options{}, err
	}
	opts.Watermark = wm
	opts.Frame = frame

	return opts, nil
}

// ValidateCompositeOptions normalizes and validates watermark and EXIF frame settings.
func ValidateCompositeOptions(wm WatermarkOptions, frame FrameOptions, verifyLogoPath bool) (WatermarkOptions, FrameOptions, error) {
	return validateCompositeOptions(wm, frame, verifyLogoPath, true)
}

// ValidateCompositeOptionsSyntax normalizes and validates watermark and EXIF frame settings
// using syntactic font-ID validation without triggering an OS system font scan.
func ValidateCompositeOptionsSyntax(wm WatermarkOptions, frame FrameOptions) (WatermarkOptions, FrameOptions, error) {
	return validateCompositeOptions(wm, frame, false, false)
}

func validateCompositeOptions(wm WatermarkOptions, frame FrameOptions, verifyLogoPath bool, verifySystemFonts bool) (WatermarkOptions, FrameOptions, error) {
	wm, err := normalizeAndValidateWatermark(wm, verifyLogoPath, verifySystemFonts)
	if err != nil {
		return WatermarkOptions{}, FrameOptions{}, err
	}
	frame, err = normalizeAndValidateFrame(frame)
	if err != nil {
		return WatermarkOptions{}, FrameOptions{}, err
	}
	return wm, frame, nil
}

func normalizeAndValidateWatermark(wm WatermarkOptions, verifyLogoPath bool, verifySystemFonts bool) (WatermarkOptions, error) {
	switch strings.ToLower(strings.TrimSpace(string(wm.Mode))) {
	case "", string(WatermarkNone):
		wm.Mode = WatermarkNone
	case string(WatermarkText):
		wm.Mode = WatermarkText
	case string(WatermarkLogo):
		wm.Mode = WatermarkLogo
	default:
		return WatermarkOptions{}, fmt.Errorf("%w: unknown watermark mode %q", ErrInvalidWatermark, wm.Mode)
	}

	if math.IsNaN(wm.SizePercent) || math.IsInf(wm.SizePercent, 0) {
		return WatermarkOptions{}, fmt.Errorf("%w: invalid watermark size", ErrInvalidWatermark)
	}
	if math.IsNaN(wm.MarginPercent) || math.IsInf(wm.MarginPercent, 0) {
		return WatermarkOptions{}, fmt.Errorf("%w: invalid watermark margin", ErrInvalidWatermark)
	}

	switch strings.ToLower(strings.TrimSpace(string(wm.Anchor))) {
	case "":
		wm.Anchor = AnchorBottomRight
	case string(AnchorTopLeft), string(AnchorTopCenter), string(AnchorTopRight),
		string(AnchorMiddleLeft), string(AnchorCenter), string(AnchorMiddleRight),
		string(AnchorBottomLeft), string(AnchorBottomCenter), string(AnchorBottomRight):
		wm.Anchor = WatermarkAnchor(strings.ToLower(strings.TrimSpace(string(wm.Anchor))))
	default:
		return WatermarkOptions{}, fmt.Errorf("%w: unknown anchor %q", ErrInvalidWatermark, wm.Anchor)
	}

	rawFont := strings.TrimSpace(string(wm.Font))
	lowerFont := strings.ToLower(rawFont)
	switch lowerFont {
	case "":
		wm.Font = WatermarkFontSans
	case string(WatermarkFontSans), string(WatermarkFontMono), string(WatermarkFontItalic):
		wm.Font = WatermarkFont(lowerFont)
	default:
		candidate := WatermarkFont(rawFont)
		validFont := IsWellFormedWatermarkFontID(candidate)
		if verifySystemFonts {
			validFont = IsValidWatermarkFont(candidate)
		}
		if !validFont {
			return WatermarkOptions{}, fmt.Errorf("%w: unknown font %q", ErrInvalidWatermark, wm.Font)
		}
		wm.Font = candidate
	}

	switch strings.ToLower(strings.TrimSpace(string(wm.Color))) {
	case "":
		wm.Color = WatermarkColorWhite
	case string(WatermarkColorWhite), string(WatermarkColorBlack), string(WatermarkColorWarm), string(WatermarkColorSilver):
		wm.Color = WatermarkColor(strings.ToLower(strings.TrimSpace(string(wm.Color))))
	default:
		return WatermarkOptions{}, fmt.Errorf("%w: unknown color %q", ErrInvalidWatermark, wm.Color)
	}

	wm.Text = strings.ReplaceAll(wm.Text, "\r\n", "\n")
	wm.Text = strings.ReplaceAll(wm.Text, "\r", "\n")
	if utf8.RuneCountInString(wm.Text) > maxWatermarkTextRunes {
		return WatermarkOptions{}, fmt.Errorf("%w: watermark text exceeds %d characters", ErrInvalidWatermark, maxWatermarkTextRunes)
	}

	if wm.MarginPercent < 0 || wm.MarginPercent > 15 {
		return WatermarkOptions{}, fmt.Errorf("%w: margin must be between 0%% and 15%%", ErrInvalidWatermark)
	}

	if wm.Mode == WatermarkNone {
		return wm, nil
	}

	if wm.Opacity == 0 {
		if wm.Mode == WatermarkLogo {
			wm.Opacity = 80
		} else {
			wm.Opacity = 75
		}
	}
	if wm.Opacity < 0 || wm.Opacity > 100 {
		return WatermarkOptions{}, fmt.Errorf("%w: opacity must be between 0 and 100", ErrInvalidWatermark)
	}

	switch wm.Mode {
	case WatermarkText:
		if wm.SizePercent == 0 {
			wm.SizePercent = 3.5
		}
		if wm.SizePercent < 1.0 || wm.SizePercent > 15.0 {
			return WatermarkOptions{}, fmt.Errorf("%w: text watermark size must be between 1%% and 15%%", ErrInvalidWatermark)
		}
	case WatermarkLogo:
		if wm.SizePercent == 0 {
			wm.SizePercent = 8.0
		}
		if wm.SizePercent < 2.0 || wm.SizePercent > 40.0 {
			return WatermarkOptions{}, fmt.Errorf("%w: logo watermark size must be between 2%% and 40%%", ErrInvalidWatermark)
		}
		wm.LogoPath = strings.TrimSpace(wm.LogoPath)
		if verifyLogoPath {
			if wm.LogoPath == "" {
				return WatermarkOptions{}, fmt.Errorf("%w: choose a PNG watermark logo file", ErrInvalidWatermarkLogo)
			}
			cleanLogo := filepath.Clean(wm.LogoPath)
			if !filepath.IsAbs(cleanLogo) {
				return WatermarkOptions{}, fmt.Errorf("%w: watermark logo path must be absolute", ErrInvalidWatermarkLogo)
			}
			info, err := os.Stat(cleanLogo)
			if err != nil {
				return WatermarkOptions{}, fmt.Errorf("%w: %w", ErrInvalidWatermarkLogo, err)
			}
			if info.IsDir() {
				return WatermarkOptions{}, fmt.Errorf("%w: watermark logo path is a directory", ErrInvalidWatermarkLogo)
			}
			if info.Size() <= 0 || info.Size() > maxWatermarkLogoBytes {
				return WatermarkOptions{}, fmt.Errorf("%w: watermark logo must be under 20 MiB", ErrInvalidWatermarkLogo)
			}
			wm.LogoPath = cleanLogo
		}
	}

	return wm, nil
}

func normalizeAndValidateFrame(frame FrameOptions) (FrameOptions, error) {
	switch strings.ToLower(strings.TrimSpace(string(frame.Template))) {
	case "", string(FrameNone):
		frame.Template = FrameNone
	case string(FrameClassic), string(FrameGallery), string(FrameDarkroom), string(FrameInstant):
		frame.Template = FrameTemplate(strings.ToLower(strings.TrimSpace(string(frame.Template))))
	default:
		return FrameOptions{}, fmt.Errorf("%w: unknown frame template %q", ErrInvalidFrame, frame.Template)
	}

	switch strings.ToLower(strings.TrimSpace(string(frame.Tone))) {
	case "":
		if frame.Template == FrameDarkroom {
			frame.Tone = FrameToneDarkroom
		} else {
			frame.Tone = FrameTonePaper
		}
	case string(FrameTonePaper), string(FrameToneWarm), string(FrameToneDarkroom):
		frame.Tone = FrameTone(strings.ToLower(strings.TrimSpace(string(frame.Tone))))
	default:
		return FrameOptions{}, fmt.Errorf("%w: unknown frame tone %q", ErrInvalidFrame, frame.Tone)
	}

	return frame, nil
}

// CheckDestinationWritable verifies dir exists as a directory and allows creating files.
func CheckDestinationWritable(dir string) error {
	clean := filepath.Clean(strings.TrimSpace(dir))
	if clean == "" || !filepath.IsAbs(clean) {
		return fmt.Errorf("%w: destination folder is required", ErrInvalidDestination)
	}
	info, err := os.Stat(clean)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("%w: folder does not exist", ErrInvalidDestination)
		}
		return fmt.Errorf("%w: %w", ErrDestinationNotWritable, err)
	}
	if !info.IsDir() {
		return fmt.Errorf("%w: selected path is not a folder", ErrInvalidDestination)
	}

	probe, err := os.CreateTemp(clean, ".folio-write-probe-*")
	if err != nil {
		return fmt.Errorf("%w: %w", ErrDestinationNotWritable, err)
	}
	probeName := probe.Name()
	// Best-effort cleanup of the write-probe temp file; writability was verified at CreateTemp.
	_ = probe.Close()
	_ = os.Remove(probeName)
	return nil
}

// ExportItem decodes item.SourcePath to sRGB (never upscaling), applies any configured
// watermark and EXIF frame, strips all metadata, encodes into opts.Format, and writes atomically to dstPath.
func ExportItem(ctx context.Context, backend media.Backend, item Item, dstPath string, opts Options) (int64, error) {
	return ExportItemWithLogo(ctx, backend, item, dstPath, opts, nil)
}

// ExportItemWithLogo exports item using an optional pre-decoded watermark logo image.
func ExportItemWithLogo(
	ctx context.Context,
	backend media.Backend,
	item Item,
	dstPath string,
	opts Options,
	preloadedLogo *image.NRGBA,
) (int64, error) {
	return ExportItemWithLogoCache(ctx, backend, item, dstPath, opts, preloadedLogo, nil)
}

// ExportItemWithLogoCache exports item using an optional pre-decoded watermark logo and scaled-logo cache.
func ExportItemWithLogoCache(
	ctx context.Context,
	backend media.Backend,
	item Item,
	dstPath string,
	opts Options,
	preloadedLogo *image.NRGBA,
	logoCache *ScaledLogoCache,
) (int64, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	if backend == nil {
		return 0, errors.New("media backend unavailable")
	}

	logo := preloadedLogo
	if opts.Watermark.Mode == WatermarkLogo && logo == nil && opts.Watermark.LogoPath != "" {
		var logoErr error
		logo, logoErr = DecodeWatermarkLogo(ctx, backend, opts.Watermark.LogoPath, 4096)
		if logoErr != nil {
			return 0, logoErr
		}
	}

	decodeMaxEdge := ComputeDecodeMaxEdge(item.Width, item.Height, opts.ScalePercent)
	decoded, err := backend.Decode(ctx, item.SourcePath, media.DecodeOptions{MaxEdge: decodeMaxEdge})
	if err != nil {
		return 0, err
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	if decoded.Image == nil {
		return 0, fmt.Errorf("decode %s returned nil image", item.Filename)
	}
	if opts.ScalePercent > 0 && opts.ScalePercent < 100 && decodeMaxEdge == 0 {
		b := decoded.Image.Bounds()
		tw, th := ComputeScaledDimensions(b.Dx(), b.Dy(), opts.ScalePercent)
		if tw > 0 && th > 0 && (tw != b.Dx() || th != b.Dy()) {
			if scaled := scaleNRGBA(decoded.Image, tw, th); scaled != nil {
				decoded.Image = scaled
			}
		}
	}

	composited, err := Composite(ctx, CompositeInput{
		Decoded:   decoded,
		Item:      item,
		Options:   opts,
		Logo:      logo,
		LogoCache: logoCache,
		InPlace:   true,
	})
	if composited.Image != decoded.Image {
		decoded.Image = nil
	}
	if err != nil {
		return 0, err
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}

	encoded, err := media.EncodeDecoded(backend, media.DecodedImage{
		Image:    composited.Image,
		HasAlpha: composited.HasAlpha,
	}, media.EncodeOptions{
		Format:  opts.Format,
		Quality: opts.Quality,
	})
	decoded.Image = nil
	composited.Image = nil
	if err != nil {
		return 0, err
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}

	if err := writeExportAtomic(ctx, dstPath, encoded); err != nil {
		return 0, err
	}
	return int64(len(encoded)), nil
}

func writeExportAtomic(ctx context.Context, dstPath string, data []byte) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(dstPath), ".folio-export-*.tmp")
	if err != nil {
		return fmt.Errorf("create temp export file: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			// Best-effort removal of incomplete temp export file on error or cancellation.
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(data); err != nil {
		// Preserve primary write error; defer cleans up temp file.
		_ = tmp.Close()
		return fmt.Errorf("write export file: %w", err)
	}
	if err := tmp.Chmod(0o644); err != nil {
		// Preserve primary chmod error; defer cleans up temp file.
		_ = tmp.Close()
		return fmt.Errorf("chmod export file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close export file: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, dstPath); err != nil {
		return fmt.Errorf("finalize export file: %w", err)
	}
	cleanup = false
	return nil
}
