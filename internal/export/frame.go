package export

import (
	"fmt"
	"image"
	"image/color"
	"math"
	"strconv"
	"strings"
	"time"

	"golang.org/x/image/font/sfnt"
)

// FrameGeometry describes exact pixel insets added around the photo for an EXIF border frame.
type FrameGeometry struct {
	Top    int
	Right  int
	Bottom int
	Left   int
}

// ComputeFrameGeometry calculates border insets proportional to the photo's short edge.
func ComputeFrameGeometry(photoW, photoH int, opts FrameOptions) FrameGeometry {
	if photoW <= 0 || photoH <= 0 || opts.Template == "" || opts.Template == FrameNone {
		return FrameGeometry{}
	}
	shortEdge := float64(min(photoW, photoH))
	switch opts.Template {
	case FrameClassic:
		return FrameGeometry{
			Bottom: max(12, int(math.Round(shortEdge*0.125))),
		}
	case FrameGallery:
		side := max(8, int(math.Round(shortEdge*0.055)))
		return FrameGeometry{
			Top:    side,
			Right:  side,
			Bottom: max(16, int(math.Round(shortEdge*0.145))),
			Left:   side,
		}
	case FrameDarkroom:
		side := max(6, int(math.Round(shortEdge*0.032)))
		return FrameGeometry{
			Top:    side,
			Right:  side,
			Bottom: max(14, int(math.Round(shortEdge*0.115))),
			Left:   side,
		}
	case FrameInstant:
		side := max(8, int(math.Round(shortEdge*0.048)))
		return FrameGeometry{
			Top:    side,
			Right:  side,
			Bottom: max(20, int(math.Round(shortEdge*0.185))),
			Left:   side,
		}
	default:
		return FrameGeometry{}
	}
}

// ComputeScaledDimensions returns scaled image dimensions given scalePercent (10..100).
// Values <= 0 or >= 100 keep the original dimensions without upscaling.
func ComputeScaledDimensions(srcW, srcH, scalePercent int) (w, h int) {
	if srcW <= 0 || srcH <= 0 {
		return 0, 0
	}
	if scalePercent <= 0 || scalePercent >= 100 {
		return srcW, srcH
	}
	w = max(1, int(math.Round(float64(srcW)*float64(scalePercent)/100.0)))
	h = max(1, int(math.Round(float64(srcH)*float64(scalePercent)/100.0)))
	return w, h
}

// ComputeDecodeMaxEdge returns the target max long edge for media.DecodeOptions
// given source dimensions and scalePercent (0 means full resolution).
func ComputeDecodeMaxEdge(srcW, srcH, scalePercent int) int {
	if scalePercent <= 0 || scalePercent >= 100 || srcW <= 0 || srcH <= 0 {
		return 0
	}
	w, h := ComputeScaledDimensions(srcW, srcH, scalePercent)
	return max(w, h)
}

// ComputeOutputDimensions returns the final exported pixel dimensions given source
// dimensions, scalePercent (10..100, never upscaling), and EXIF frame border geometry.
func ComputeOutputDimensions(srcW, srcH, scalePercent int, frame FrameOptions) (outW, outH int) {
	if srcW <= 0 || srcH <= 0 {
		return 0, 0
	}
	pw, ph := ComputeScaledDimensions(srcW, srcH, scalePercent)
	geom := ComputeFrameGeometry(pw, ph, frame)
	return pw + geom.Left + geom.Right, ph + geom.Top + geom.Bottom
}

type framePalette struct {
	bg        color.NRGBA
	primary   color.NRGBA
	secondary color.NRGBA
	hairline  color.NRGBA
	accent    color.NRGBA
}

func paletteForTone(tone FrameTone) framePalette {
	switch tone {
	case FrameToneWarm:
		return framePalette{
			bg:        color.NRGBA{R: 246, G: 243, B: 236, A: 255},
			primary:   color.NRGBA{R: 24, G: 23, B: 21, A: 255},
			secondary: color.NRGBA{R: 112, G: 108, B: 101, A: 255},
			hairline:  color.NRGBA{R: 20, G: 20, B: 20, A: 26},
			accent:    color.NRGBA{R: 185, G: 43, B: 39, A: 255},
		}
	case FrameToneDarkroom:
		return framePalette{
			bg:        color.NRGBA{R: 20, G: 20, B: 20, A: 255},
			primary:   color.NRGBA{R: 236, G: 236, B: 236, A: 255},
			secondary: color.NRGBA{R: 152, G: 152, B: 152, A: 255},
			hairline:  color.NRGBA{R: 255, G: 255, B: 255, A: 30},
			accent:    color.NRGBA{R: 224, G: 82, B: 77, A: 255},
		}
	default:
		return framePalette{
			bg:        color.NRGBA{R: 255, G: 255, B: 255, A: 255},
			primary:   color.NRGBA{R: 20, G: 20, B: 20, A: 255},
			secondary: color.NRGBA{R: 108, G: 108, B: 108, A: 255},
			hairline:  color.NRGBA{R: 20, G: 20, B: 20, A: 26},
			accent:    color.NRGBA{R: 185, G: 43, B: 39, A: 255},
		}
	}
}

// FormattedExif contains cleanly deduplicated and formatted strings for EXIF frame rendering.
type FormattedExif struct {
	Camera   string
	Lens     string
	Settings string
	Date     string
	Title    string
}

// FormatExifForFrame formats effective shooting metadata according to fields toggles,
// omitting missing or disabled items without stray separators.
func FormatExifForFrame(exif ExifMetadata, title string, fields FrameFields) FormattedExif {
	var out FormattedExif
	if fields.Camera {
		out.Camera = formatCameraName(exif.Make, exif.Model)
	}
	if fields.Lens {
		out.Lens = strings.TrimSpace(exif.LensModel)
	}
	if fields.Settings {
		out.Settings = formatShootingSettings(exif)
	}
	if fields.Date && exif.CapturedAt != nil && !exif.CapturedAt.IsZero() {
		out.Date = exif.CapturedAt.In(time.Local).Format("2006.01.02")
	}
	if fields.Title {
		out.Title = strings.TrimSpace(title)
	}
	return out
}

func formatCameraName(makeStr, modelStr string) string {
	mk := strings.TrimSpace(makeStr)
	md := strings.TrimSpace(modelStr)
	if mk == "" {
		return md
	}
	if md == "" {
		return mk
	}
	lowerMake := strings.ToLower(mk)
	lowerModel := strings.ToLower(md)
	if strings.HasPrefix(lowerModel, lowerMake) {
		return md
	}
	// Handle verbose legal names like "Leica Camera AG" vs "LEICA Q3" or "NIKON CORPORATION" vs "NIKON Z 8".
	if firstWord, _, _ := strings.Cut(lowerMake, " "); firstWord != "" && strings.HasPrefix(lowerModel, firstWord) {
		return md
	}
	return mk + " " + md
}

func formatShootingSettings(exif ExifMetadata) string {
	var parts []string
	if exif.FocalLengthMM != nil && !math.IsNaN(*exif.FocalLengthMM) && !math.IsInf(*exif.FocalLengthMM, 0) && *exif.FocalLengthMM > 0 {
		parts = append(parts, formatTrimmedFloat(*exif.FocalLengthMM, 1)+"mm")
	} else if exif.FocalLength35MM != nil && *exif.FocalLength35MM > 0 {
		parts = append(parts, strconv.FormatInt(*exif.FocalLength35MM, 10)+"mm")
	}
	if exif.Aperture != nil && !math.IsNaN(*exif.Aperture) && !math.IsInf(*exif.Aperture, 0) && *exif.Aperture > 0 {
		parts = append(parts, "f/"+formatTrimmedFloat(*exif.Aperture, 2))
	}
	if shutter := strings.TrimSpace(exif.ShutterSpeed); shutter != "" {
		if !strings.HasSuffix(strings.ToLower(shutter), "s") && isNumericShutter(shutter) {
			shutter += "s"
		}
		parts = append(parts, shutter)
	}
	if exif.ISO != nil && *exif.ISO > 0 {
		parts = append(parts, "ISO "+strconv.FormatInt(*exif.ISO, 10))
	}
	if exif.ExposureBias != nil && !math.IsNaN(*exif.ExposureBias) && !math.IsInf(*exif.ExposureBias, 0) && math.Abs(*exif.ExposureBias) >= 0.05 {
		rounded := math.Round(*exif.ExposureBias*10) / 10
		sign := ""
		if rounded > 0 {
			sign = "+"
		}
		parts = append(parts, fmt.Sprintf("%s%s EV", sign, formatTrimmedFloat(rounded, 1)))
	}
	return strings.Join(parts, "  ")
}

func isNumericShutter(s string) bool {
	hasDigit := false
	for _, r := range s {
		switch {
		case r >= '0' && r <= '9':
			hasDigit = true
		case r == '/' || r == '.':
		default:
			return false
		}
	}
	return hasDigit
}

func formatTrimmedFloat(v float64, decimals int) string {
	s := strconv.FormatFloat(v, 'f', decimals, 64)
	if strings.ContainsRune(s, '.') {
		s = strings.TrimRight(s, "0")
		s = strings.TrimRight(s, ".")
	}
	return s
}

func joinNonEmpty(sep string, items ...string) string {
	out := make([]string, 0, len(items))
	for _, s := range items {
		trimmed := strings.TrimSpace(s)
		if trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return strings.Join(out, sep)
}

func copyNRGBARect(dst *image.NRGBA, dstPt image.Point, src *image.NRGBA) {
	sb := src.Bounds()
	w := sb.Dx()
	h := sb.Dy()
	rowBytes := w * 4
	for y := range h {
		srcOff := (sb.Min.Y+y-src.Rect.Min.Y)*src.Stride + (sb.Min.X-src.Rect.Min.X)*4
		dstOff := (dstPt.Y+y-dst.Rect.Min.Y)*dst.Stride + (dstPt.X-dst.Rect.Min.X)*4
		copy(dst.Pix[dstOff:dstOff+rowBytes], src.Pix[srcOff:srcOff+rowBytes])
	}
}

func applyEXIFFrame(photo *image.NRGBA, hasAlpha bool, item Item, opts FrameOptions, wm WatermarkOptions, logo *image.NRGBA, logoCache *ScaledLogoCache) *image.NRGBA {
	if photo == nil || opts.Template == "" || opts.Template == FrameNone {
		return photo
	}
	pb := photo.Bounds()
	pw := pb.Dx()
	ph := pb.Dy()
	if pw <= 0 || ph <= 0 {
		return photo
	}

	geom := ComputeFrameGeometry(pw, ph, opts)
	outW := pw + geom.Left + geom.Right
	outH := ph + geom.Top + geom.Bottom
	pal := paletteForTone(opts.Tone)

	canvas := image.NewNRGBA(image.Rect(0, 0, outW, outH))
	photoRect := image.Rect(geom.Left, geom.Top, geom.Left+pw, geom.Top+ph)
	if !hasAlpha {
		// Fill only the four outer border strips and SIMD-copy opaque photo rows directly.
		fillNRGBA(canvas, image.Rect(0, 0, outW, geom.Top), pal.bg)
		fillNRGBA(canvas, image.Rect(0, photoRect.Max.Y, outW, outH), pal.bg)
		fillNRGBA(canvas, image.Rect(0, geom.Top, geom.Left, photoRect.Max.Y), pal.bg)
		fillNRGBA(canvas, image.Rect(photoRect.Max.X, geom.Top, outW, photoRect.Max.Y), pal.bg)
		copyNRGBARect(canvas, photoRect.Min, photo)
	} else {
		fillNRGBA(canvas, canvas.Bounds(), pal.bg)
		blendOverNRGBA(canvas, photoRect.Min, photo, 1.0)
	}

	meta := FormatExifForFrame(item.Exif, item.Title, opts.Fields)
	mark := buildFrameMark(wm, logo, logoCache, pal)
	switch opts.Template {
	case FrameClassic:
		renderClassicFrame(canvas, photoRect, geom, pal, meta, mark)
	case FrameGallery:
		renderGalleryFrame(canvas, photoRect, geom, pal, meta, mark)
	case FrameDarkroom:
		renderDarkroomFrame(canvas, photoRect, geom, pal, meta, mark)
	case FrameInstant:
		renderInstantFrame(canvas, photoRect, geom, pal, meta, mark)
	}
	return canvas
}

type frameMark struct {
	mode      WatermarkMode
	text      string
	font      *sfnt.Font
	col       color.NRGBA
	logo      *image.NRGBA
	logoCache *ScaledLogoCache
	opacity   float64
	sizeScale float64
}

func (m frameMark) active() bool {
	return m.mode == WatermarkText || m.mode == WatermarkLogo
}

func buildFrameMark(wm WatermarkOptions, logo *image.NRGBA, logoCache *ScaledLogoCache, pal framePalette) frameMark {
	if wm.Opacity <= 0 || wm.Mode == "" || wm.Mode == WatermarkNone {
		return frameMark{}
	}
	opacity := min(100, max(0, wm.Opacity))
	switch wm.Mode {
	case WatermarkText:
		lines := splitWatermarkLines(wm.Text)
		if len(lines) == 0 {
			return frameMark{}
		}
		sizePct := wm.SizePercent
		if sizePct <= 0 {
			sizePct = 3.5
		}
		var sizeScale float64
		if sizePct <= 3.5 {
			sizeScale = 0.60 + 0.40*((sizePct-1.0)/2.5)
		} else {
			sizeScale = 1.0 + 0.85*((sizePct-3.5)/11.5)
		}
		sizeScale = max(0.50, min(2.0, sizeScale))
		return frameMark{
			mode:      WatermarkText,
			text:      strings.Join(lines, " · "),
			font:      watermarkPrimaryFont(wm.Font),
			col:       color.NRGBA{R: pal.primary.R, G: pal.primary.G, B: pal.primary.B, A: clampUint8((opacity*255 + 50) / 100)},
			sizeScale: sizeScale,
		}
	case WatermarkLogo:
		if logo == nil || logo.Bounds().Empty() {
			return frameMark{}
		}
		sizePct := wm.SizePercent
		if sizePct <= 0 {
			sizePct = 8.0
		}
		var sizeScale float64
		if sizePct <= 8.0 {
			sizeScale = 0.55 + 0.45*((sizePct-2.0)/6.0)
		} else {
			sizeScale = 1.0 + 0.85*((sizePct-8.0)/32.0)
		}
		sizeScale = max(0.45, min(2.0, sizeScale))
		return frameMark{
			mode:      WatermarkLogo,
			logo:      logo,
			logoCache: logoCache,
			opacity:   float64(opacity) / 100.0,
			sizeScale: sizeScale,
		}
	default:
		return frameMark{}
	}
}

type fittedLine struct {
	text    string
	sizePx  float64
	metrics textLineMetrics
}

func fitSingleLine(r *textRenderer, font *sfnt.Font, sizePx, minSizePx, trackingEm float64, text string, maxWidth float64) fittedLine {
	if text == "" || font == nil || maxWidth <= 0 || sizePx <= 0 {
		return fittedLine{}
	}
	m := r.measureLine(font, sizePx, trackingEm, text)
	curSize := sizePx
	if m.width > maxWidth && m.width > 0 {
		curSize = max(minSizePx, sizePx*(maxWidth/m.width))
		m = r.measureLine(font, curSize, trackingEm, text)
	}
	fitted := text
	if m.width > maxWidth {
		fitted, m = r.fitTextWithEllipsis(font, curSize, trackingEm, text, maxWidth)
	}
	if fitted == "" {
		return fittedLine{}
	}
	return fittedLine{text: fitted, sizePx: curSize, metrics: m}
}

func fitFrameLogo(logo *image.NRGBA, targetH, maxW, maxH float64) (outW, outH int) {
	if logo == nil || logo.Bounds().Empty() || maxW <= 0 || maxH <= 0 {
		return 0, 0
	}
	lb := logo.Bounds()
	lw := float64(lb.Dx())
	lh := float64(lb.Dy())
	if lw <= 0 || lh <= 0 {
		return 0, 0
	}
	h := min(max(4.0, targetH), maxH)
	w := h * lw / lh
	if w > maxW {
		scale := maxW / w
		w *= scale
		h *= scale
	}
	outW = int(math.Round(w))
	outH = int(math.Round(h))
	if outW < 1 || outH < 1 {
		return 0, 0
	}
	return outW, outH
}

type preparedFrameMark struct {
	mode       WatermarkMode
	line       fittedLine
	font       *sfnt.Font
	col        color.NRGBA
	trackingEm float64
	logo       *image.NRGBA
	logoCache  *ScaledLogoCache
	opacity    float64
	logoW      int
	logoH      int
	width      float64
	height     float64
}

func (p preparedFrameMark) valid() bool {
	return (p.mode == WatermarkText || p.mode == WatermarkLogo) && p.width > 0 && p.height > 0
}

func prepareFrameMark(
	r *textRenderer,
	mark frameMark,
	baseTextSize float64,
	minTextSize float64,
	maxTextSize float64,
	baseLogoH float64,
	maxLogoH float64,
	maxW float64,
) preparedFrameMark {
	if !mark.active() || maxW <= 0 {
		return preparedFrameMark{}
	}
	switch mark.mode {
	case WatermarkText:
		targetSize := min(maxTextSize, max(minTextSize, baseTextSize*mark.sizeScale))
		line := fitSingleLine(r, mark.font, targetSize, minTextSize, 0.01, mark.text, maxW)
		if line.text == "" {
			return preparedFrameMark{}
		}
		h := line.metrics.ascent + line.metrics.descent
		if h <= 0 {
			h = line.sizePx
		}
		return preparedFrameMark{
			mode:       WatermarkText,
			line:       line,
			font:       mark.font,
			col:        mark.col,
			trackingEm: 0.01,
			width:      line.metrics.width,
			height:     h,
		}
	case WatermarkLogo:
		targetH := min(maxLogoH, max(4.0, baseLogoH*mark.sizeScale))
		outW, outH := fitFrameLogo(mark.logo, targetH, maxW, maxLogoH)
		if outW <= 0 || outH <= 0 {
			return preparedFrameMark{}
		}
		return preparedFrameMark{
			mode:      WatermarkLogo,
			logo:      mark.logo,
			logoCache: mark.logoCache,
			opacity:   mark.opacity,
			logoW:     outW,
			logoH:     outH,
			width:     float64(outW),
			height:    float64(outH),
		}
	default:
		return preparedFrameMark{}
	}
}

func (p preparedFrameMark) draw(r *textRenderer, canvas *image.NRGBA, align int, anchorX, centerY float64) {
	if !p.valid() {
		return
	}
	switch p.mode {
	case WatermarkText:
		x := anchorX
		switch align {
		case 1:
			x = anchorX - p.width/2.0
		case 2:
			x = anchorX - p.width
		}
		baselineY := centerY + (p.line.metrics.ascent-p.line.metrics.descent)/2.0
		if p.line.metrics.ascent <= 0 {
			baselineY = centerY + p.line.sizePx*0.34
		}
		r.drawLine(canvas, p.font, p.line.sizePx, p.trackingEm, x, baselineY, p.line.text, p.col)
	case WatermarkLogo:
		var scaled *image.NRGBA
		if p.logoCache != nil {
			scaled = p.logoCache.Scale(p.logoW, p.logoH)
		} else {
			scaled = scaleNRGBA(p.logo, p.logoW, p.logoH)
		}
		if scaled == nil {
			return
		}
		px := anchorX
		switch align {
		case 1:
			px = anchorX - float64(p.logoW)/2.0
		case 2:
			px = anchorX - float64(p.logoW)
		}
		py := int(math.Round(centerY - float64(p.logoH)/2.0))
		blendOverNRGBA(canvas, image.Pt(int(math.Round(px)), py), scaled, p.opacity)
	}
}

func drawCenteredFittedText(
	r *textRenderer,
	canvas *image.NRGBA,
	font *sfnt.Font,
	sizePx float64,
	minSizePx float64,
	trackingEm float64,
	text string,
	maxWidth float64,
	centerX float64,
	baselineY float64,
	col color.NRGBA,
) {
	fl := fitSingleLine(r, font, sizePx, minSizePx, trackingEm, text, maxWidth)
	if fl.text == "" {
		return
	}
	r.drawLine(canvas, font, fl.sizePx, trackingEm, centerX-fl.metrics.width/2.0, baselineY, fl.text, col)
}

type twoLineStackSpec struct {
	topLine  fittedLine
	botLine  fittedLine
	topFont  *sfnt.Font
	botFont  *sfnt.Font
	topSize  float64
	botSize  float64
	topTrack float64
	botTrack float64
	width    float64
}

func fitTwoLineStack(
	r *textRenderer,
	topText, botText string,
	topFont, botFont *sfnt.Font,
	topSize, botSize, minTop, minBot, topTracking, botTracking, budget float64,
) twoLineStackSpec {
	spec := twoLineStackSpec{
		topFont:  topFont,
		botFont:  botFont,
		topSize:  topSize,
		botSize:  botSize,
		topTrack: topTracking,
		botTrack: botTracking,
	}
	if topText != "" {
		spec.topLine = fitSingleLine(r, topFont, topSize, minTop, topTracking, topText, budget)
		spec.width = max(spec.width, spec.topLine.metrics.width)
	}
	if botText != "" {
		spec.botLine = fitSingleLine(r, botFont, botSize, minBot, botTracking, botText, budget)
		spec.width = max(spec.width, spec.botLine.metrics.width)
	}
	return spec
}

func (s twoLineStackSpec) draw(
	r *textRenderer,
	canvas *image.NRGBA,
	barTop, barH float64,
	pal framePalette,
	anchorX float64,
	alignRight bool,
) {
	drawPreFit := func(fl fittedLine, f *sfnt.Font, track, by float64, col color.NRGBA) {
		if fl.text == "" {
			return
		}
		x := anchorX
		if alignRight {
			x = anchorX - fl.metrics.width
		}
		r.drawLine(canvas, f, fl.sizePx, track, x, by, fl.text, col)
	}

	hasTop := s.topLine.text != ""
	hasBot := s.botLine.text != ""
	switch {
	case hasTop && hasBot:
		gap := s.topSize * 0.42
		topY := barTop + barH/2.0 - gap*0.32
		botY := topY + s.botSize + gap*0.70
		drawPreFit(s.topLine, s.topFont, s.topTrack, topY, pal.primary)
		drawPreFit(s.botLine, s.botFont, s.botTrack, botY, pal.secondary)
	case hasTop:
		baselineY := barTop + barH/2.0 + s.topSize*0.35
		drawPreFit(s.topLine, s.topFont, s.topTrack, baselineY, pal.primary)
	case hasBot:
		baselineY := barTop + barH/2.0 + s.botSize*0.35
		drawPreFit(s.botLine, s.botFont, s.botTrack, baselineY, pal.secondary)
	}
}

func drawTwoLineStack(
	r *textRenderer,
	canvas *image.NRGBA,
	barTop, barH float64,
	pal framePalette,
	topText, botText string,
	topFont, botFont *sfnt.Font,
	topSize, botSize, minTop, minBot, topTracking, botTracking, budget, anchorX float64,
	alignRight bool,
) {
	fitTwoLineStack(r, topText, botText, topFont, botFont, topSize, botSize, minTop, minBot, topTracking, botTracking, budget).
		draw(r, canvas, barTop, barH, pal, anchorX, alignRight)
}

func renderClassicFrame(canvas *image.NRGBA, photoRect image.Rectangle, geom FrameGeometry, pal framePalette, meta FormattedExif, mark frameMark) {
	fonts := loadEmbeddedFonts()
	r := acquireTextRenderer()
	defer releaseTextRenderer(r)

	barH := float64(geom.Bottom)
	barTop := float64(photoRect.Max.Y)
	barCenterY := barTop + barH/2.0
	padX := max(14.0, math.Round(barH*0.28))
	availTotalW := max(1.0, float64(canvas.Bounds().Dx())-2*padX)

	leftTop := meta.Camera
	leftBot := meta.Lens
	if leftTop == "" && meta.Title != "" && meta.Date == "" && meta.Settings != "" {
		leftTop = meta.Title
	}
	rightTop := meta.Settings
	rightBot := joinNonEmpty(" · ", meta.Title, meta.Date)
	if leftTop == meta.Title {
		rightBot = meta.Date
	}

	hasLeft := leftTop != "" || leftBot != ""
	hasRight := rightTop != "" || rightBot != ""
	hasMark := mark.active()
	if !hasLeft && !hasRight && !hasMark {
		return
	}

	primarySize := max(7.0, barH*0.185)
	secondarySize := max(6.0, barH*0.145)
	minPrimary := max(5.5, primarySize*0.65)
	minSecondary := max(5.0, secondarySize*0.65)
	leftX := padX
	rightX := float64(canvas.Bounds().Dx()) - padX

	markTextBase := max(6.5, barH*0.175)
	markTextMin := max(5.0, markTextBase*0.60)
	markTextMax := max(8.0, barH*0.32)
	markLogoBase := max(8.0, barH*0.38)
	markLogoMax := max(10.0, barH*0.60)

	if hasMark {
		switch {
		case !hasLeft && !hasRight:
			pm := prepareFrameMark(
				r, mark,
				markTextBase*1.08, markTextMin, markTextMax*1.08,
				markLogoBase*1.12, markLogoMax*1.12,
				availTotalW*0.72,
			)
			pm.draw(r, canvas, 1, float64(canvas.Bounds().Dx())/2.0, barCenterY)
			return
		case hasLeft && !hasRight:
			gap := max(12.0, barH*0.18)
			leftBudget := (availTotalW - gap) * 0.56
			leftStack := fitTwoLineStack(r, leftTop, leftBot, fonts.bold, fonts.regular, primarySize, secondarySize, minPrimary, minSecondary, 0.01, 0.01, leftBudget)
			leftStack.draw(r, canvas, barTop, barH, pal, leftX, false)
			markMaxW := min(availTotalW*0.44, max(0, availTotalW-leftStack.width-gap))
			pm := prepareFrameMark(r, mark, markTextBase, markTextMin, markTextMax, markLogoBase, markLogoMax, markMaxW)
			pm.draw(r, canvas, 2, rightX, barCenterY)
			return
		case !hasLeft && hasRight:
			gap := max(12.0, barH*0.18)
			rightBudget := (availTotalW - gap) * 0.56
			rightStack := fitTwoLineStack(r, rightTop, rightBot, fonts.monoBold, fonts.mono, primarySize*0.94, secondarySize*0.96, minPrimary, minSecondary, 0.01, 0.01, rightBudget)
			rightStack.draw(r, canvas, barTop, barH, pal, rightX, true)
			markMaxW := min(availTotalW*0.44, max(0, availTotalW-rightStack.width-gap))
			pm := prepareFrameMark(r, mark, markTextBase, markTextMin, markTextMax, markLogoBase, markLogoMax, markMaxW)
			pm.draw(r, canvas, 0, leftX, barCenterY)
			return
		default:
			gap := max(10.0, barH*0.16)
			divGap := max(8.0, math.Round(barH*0.14))
			divW := max(1, int(math.Round(barH*0.015)))
			usable := max(1.0, availTotalW-gap-2*divGap-float64(divW))
			leftBudget := usable * 0.38
			rightBudget := usable * 0.42
			leftStack := fitTwoLineStack(r, leftTop, leftBot, fonts.bold, fonts.regular, primarySize, secondarySize, minPrimary, minSecondary, 0.01, 0.01, leftBudget)
			rightStack := fitTwoLineStack(r, rightTop, rightBot, fonts.monoBold, fonts.mono, primarySize*0.94, secondarySize*0.96, minPrimary, minSecondary, 0.01, 0.01, rightBudget)

			leftStack.draw(r, canvas, barTop, barH, pal, leftX, false)
			rightStack.draw(r, canvas, barTop, barH, pal, rightX, true)

			remaining := availTotalW - leftStack.width - rightStack.width - gap - 2*divGap - float64(divW)
			markMaxW := min(usable*0.32, remaining)
			pm := prepareFrameMark(r, mark, markTextBase, markTextMin, markTextMax, markLogoBase, markLogoMax, markMaxW)
			if pm.valid() {
				divH := max(6, int(math.Round(barH*0.42)))
				divY := photoRect.Max.Y + (geom.Bottom-divH)/2
				divX := int(math.Round(rightX-rightStack.width-divGap)) - divW
				drawSolidRect(canvas, image.Rect(divX, divY, divX+divW, divY+divH), pal.hairline)
				pm.draw(r, canvas, 2, float64(divX)-divGap, barCenterY)
			}
			return
		}
	}

	leftBudget := availTotalW
	rightBudget := availTotalW
	if hasLeft && hasRight {
		gap := max(12.0, barH*0.18)
		leftBudget = (availTotalW - gap) * 0.48
		rightBudget = (availTotalW - gap) * 0.52
	}

	drawTwoLineStack(r, canvas, barTop, barH, pal, leftTop, leftBot, fonts.bold, fonts.regular, primarySize, secondarySize, minPrimary, minSecondary, 0.01, 0.01, leftBudget, leftX, false)
	drawTwoLineStack(r, canvas, barTop, barH, pal, rightTop, rightBot, fonts.monoBold, fonts.mono, primarySize*0.94, secondarySize*0.96, minPrimary, minSecondary, 0.01, 0.01, rightBudget, rightX, true)
}

func renderGalleryFrame(canvas *image.NRGBA, photoRect image.Rectangle, geom FrameGeometry, pal framePalette, meta FormattedExif, mark frameMark) {
	drawHairlineRect(canvas, photoRect, max(1, geom.Left/40), pal.hairline)

	fonts := loadEmbeddedFonts()
	r := acquireTextRenderer()
	defer releaseTextRenderer(r)

	barH := float64(geom.Bottom)
	barTop := float64(photoRect.Max.Y)
	centerX := float64(canvas.Bounds().Dx()) / 2.0
	maxW := max(1.0, float64(photoRect.Dx()))

	var line1, line2 string
	var line1Tracking float64
	if meta.Title != "" {
		line1 = meta.Title
		line1Tracking = 0.02
		line2 = joinNonEmpty(" · ", meta.Camera, meta.Lens, meta.Settings, meta.Date)
	} else {
		line1 = strings.ToUpper(meta.Camera)
		line1Tracking = 0.08
		line2 = joinNonEmpty(" · ", meta.Lens, meta.Settings, meta.Date)
	}

	hasExif := line1 != "" || line2 != ""
	hasMark := mark.active()
	if !hasExif && !hasMark {
		return
	}

	if hasMark {
		if !hasExif {
			pm := prepareFrameMark(
				r, mark,
				max(7.0, barH*0.18), max(5.5, barH*0.11), max(9.0, barH*0.34),
				max(10.0, barH*0.34), max(12.0, barH*0.56),
				maxW*0.72,
			)
			pm.draw(r, canvas, 1, centerX, barTop+barH/2.0)
			return
		}

		line1Size := max(6.5, barH*0.15)
		line2Size := max(5.5, barH*0.115)
		min1 := max(5.0, line1Size*0.65)
		min2 := max(4.5, line2Size*0.65)
		fLine1 := fitSingleLine(r, fonts.medium, line1Size, min1, line1Tracking, line1, maxW)
		fLine2 := fitSingleLine(r, fonts.mono, line2Size, min2, 0.02, line2, maxW)
		exifLines := 0
		if fLine1.text != "" {
			exifLines++
		}
		if fLine2.text != "" {
			exifLines++
		}

		var pm preparedFrameMark
		switch mark.mode {
		case WatermarkLogo:
			baseLogo := barH * 0.30
			maxLogo := barH * 0.44
			if exifLines == 2 {
				baseLogo = barH * 0.24
				maxLogo = barH * 0.34
			}
			pm = prepareFrameMark(r, mark, 0, 0, 0, max(7.0, baseLogo), max(9.0, maxLogo), maxW*0.52)
		case WatermarkText:
			baseText := barH * 0.16
			maxText := barH * 0.27
			if exifLines == 2 {
				baseText = barH * 0.135
				maxText = barH * 0.21
			}
			pm = prepareFrameMark(r, mark, max(5.5, baseText), max(4.5, baseText*0.65), max(7.5, maxText), 0, 0, maxW*0.78)
		}

		type stackItem struct {
			kind string
			h    float64
		}
		var items []stackItem
		addExif := func() {
			if fLine1.text != "" {
				h := fLine1.metrics.ascent + fLine1.metrics.descent
				if h <= 0 {
					h = fLine1.sizePx
				}
				items = append(items, stackItem{kind: "line1", h: h})
			}
			if fLine2.text != "" {
				h := fLine2.metrics.ascent + fLine2.metrics.descent
				if h <= 0 {
					h = fLine2.sizePx
				}
				items = append(items, stackItem{kind: "line2", h: h})
			}
		}

		if pm.valid() && pm.mode == WatermarkLogo {
			items = append(items, stackItem{kind: "mark", h: pm.height})
			addExif()
		} else {
			addExif()
			if pm.valid() {
				items = append(items, stackItem{kind: "mark", h: pm.height})
			}
		}

		totalH := 0.0
		gaps := make([]float64, max(0, len(items)-1))
		for i, it := range items {
			totalH += it.h
			if i+1 < len(items) {
				next := items[i+1]
				var g float64
				switch {
				case it.kind == "mark":
					g = barH * 0.085
				case next.kind == "mark":
					g = barH * 0.10
				default:
					g = fLine1.sizePx * 0.45
				}
				gaps[i] = g
				totalH += g
			}
		}

		startY := max(barTop+barH*0.06, barTop+(barH-totalH)/2.0)
		curY := startY
		for i, it := range items {
			centerY := curY + it.h/2.0
			switch it.kind {
			case "mark":
				pm.draw(r, canvas, 1, centerX, centerY)
			case "line1":
				by := curY + fLine1.metrics.ascent
				if fLine1.metrics.ascent <= 0 {
					by = centerY + fLine1.sizePx*0.34
				}
				r.drawLine(canvas, fonts.medium, fLine1.sizePx, line1Tracking, centerX-fLine1.metrics.width/2.0, by, fLine1.text, pal.primary)
			case "line2":
				by := curY + fLine2.metrics.ascent
				if fLine2.metrics.ascent <= 0 {
					by = centerY + fLine2.sizePx*0.34
				}
				r.drawLine(canvas, fonts.mono, fLine2.sizePx, 0.02, centerX-fLine2.metrics.width/2.0, by, fLine2.text, pal.secondary)
			}
			curY += it.h
			if i < len(gaps) {
				curY += gaps[i]
			}
		}
		return
	}

	line1Size := max(7.0, barH*0.165)
	line2Size := max(6.0, barH*0.125)
	min1 := max(5.5, line1Size*0.65)
	min2 := max(5.0, line2Size*0.65)

	switch {
	case line1 != "" && line2 != "":
		gap := line1Size * 0.55
		y1 := barTop + barH*0.44
		y2 := y1 + line2Size + gap
		drawCenteredFittedText(r, canvas, fonts.medium, line1Size, min1, line1Tracking, line1, maxW, centerX, y1, pal.primary)
		drawCenteredFittedText(r, canvas, fonts.mono, line2Size, min2, 0.02, line2, maxW, centerX, y2, pal.secondary)
	case line1 != "":
		y := barTop + barH*0.50 + line1Size*0.34
		drawCenteredFittedText(r, canvas, fonts.medium, line1Size, min1, line1Tracking, line1, maxW, centerX, y, pal.primary)
	default:
		y := barTop + barH*0.50 + line2Size*0.34
		drawCenteredFittedText(r, canvas, fonts.mono, line2Size, min2, 0.02, line2, maxW, centerX, y, pal.secondary)
	}
}

func renderDarkroomFrame(canvas *image.NRGBA, photoRect image.Rectangle, geom FrameGeometry, pal framePalette, meta FormattedExif, mark frameMark) {
	drawHairlineRect(canvas, photoRect, max(1, geom.Left/36), pal.hairline)

	fonts := loadEmbeddedFonts()
	r := acquireTextRenderer()
	defer releaseTextRenderer(r)

	barH := float64(geom.Bottom)
	barTop := float64(photoRect.Max.Y)
	barCenterY := barTop + barH/2.0
	leftEdge := float64(photoRect.Min.X)
	rightEdge := float64(photoRect.Max.X)
	availW := max(1.0, float64(photoRect.Dx()))

	leftTop := strings.ToUpper(joinNonEmpty("  /  ", meta.Camera, meta.Title))
	leftBot := meta.Lens
	rightTop := meta.Settings
	rightBot := meta.Date

	hasLeft := leftTop != "" || leftBot != ""
	hasRight := rightTop != "" || rightBot != ""
	hasMark := mark.active()
	if !hasLeft && !hasRight && !hasMark {
		return
	}

	// Vermilion vertical darkroom index bar aligned to left photo border.
	if hasLeft || (!hasLeft && hasRight && hasMark) {
		barW := max(2, int(math.Round(barH*0.032)))
		indexH := max(8, int(math.Round(barH*0.36)))
		indexY := photoRect.Max.Y + (geom.Bottom-indexH)/2
		drawSolidRect(canvas, image.Rect(photoRect.Min.X, indexY, photoRect.Min.X+barW, indexY+indexH), pal.accent)
		leftEdge += float64(barW) + max(8.0, math.Round(barH*0.14))
		availW = max(1.0, rightEdge-leftEdge)
	}

	primarySize := max(6.5, barH*0.17)
	secondarySize := max(5.5, barH*0.14)
	min1 := max(5.0, primarySize*0.65)
	min2 := max(5.0, secondarySize*0.65)

	markTextBase := max(6.0, barH*0.165)
	markTextMin := max(4.5, markTextBase*0.60)
	markTextMax := max(7.5, barH*0.30)
	markLogoBase := max(8.0, barH*0.36)
	markLogoMax := max(10.0, barH*0.58)

	if hasMark {
		switch {
		case !hasLeft && !hasRight:
			pm := prepareFrameMark(
				r, mark,
				markTextBase*1.08, markTextMin, markTextMax*1.08,
				markLogoBase*1.12, markLogoMax*1.12,
				availW*0.72,
			)
			pm.draw(r, canvas, 1, float64(photoRect.Min.X)+float64(photoRect.Dx())/2.0, barCenterY)
			return
		case hasLeft && !hasRight:
			gap := max(12.0, barH*0.18)
			leftBudget := (availW - gap) * 0.56
			leftStack := fitTwoLineStack(r, leftTop, leftBot, fonts.bold, fonts.mono, primarySize, secondarySize, min1, min2, 0.06, 0.01, leftBudget)
			leftStack.draw(r, canvas, barTop, barH, pal, leftEdge, false)
			markMaxW := min(availW*0.44, max(0, availW-leftStack.width-gap))
			pm := prepareFrameMark(r, mark, markTextBase, markTextMin, markTextMax, markLogoBase, markLogoMax, markMaxW)
			pm.draw(r, canvas, 2, rightEdge, barCenterY)
			return
		case !hasLeft && hasRight:
			gap := max(12.0, barH*0.18)
			rightBudget := (availW - gap) * 0.56
			rightStack := fitTwoLineStack(r, rightTop, rightBot, fonts.monoBold, fonts.mono, primarySize*0.95, secondarySize, min1, min2, 0.01, 0.02, rightBudget)
			rightStack.draw(r, canvas, barTop, barH, pal, rightEdge, true)
			markMaxW := min(availW*0.44, max(0, availW-rightStack.width-gap))
			pm := prepareFrameMark(r, mark, markTextBase, markTextMin, markTextMax, markLogoBase, markLogoMax, markMaxW)
			pm.draw(r, canvas, 0, leftEdge, barCenterY)
			return
		default:
			gap := max(10.0, barH*0.16)
			divGap := max(8.0, math.Round(barH*0.14))
			divW := max(1, int(math.Round(barH*0.015)))
			usable := max(1.0, availW-gap-2*divGap-float64(divW))
			leftBudget := usable * 0.38
			rightBudget := usable * 0.42
			leftStack := fitTwoLineStack(r, leftTop, leftBot, fonts.bold, fonts.mono, primarySize, secondarySize, min1, min2, 0.06, 0.01, leftBudget)
			rightStack := fitTwoLineStack(r, rightTop, rightBot, fonts.monoBold, fonts.mono, primarySize*0.95, secondarySize, min1, min2, 0.01, 0.02, rightBudget)

			leftStack.draw(r, canvas, barTop, barH, pal, leftEdge, false)
			rightStack.draw(r, canvas, barTop, barH, pal, rightEdge, true)

			remaining := availW - leftStack.width - rightStack.width - gap - 2*divGap - float64(divW)
			markMaxW := min(usable*0.32, remaining)
			pm := prepareFrameMark(r, mark, markTextBase, markTextMin, markTextMax, markLogoBase, markLogoMax, markMaxW)
			if pm.valid() {
				divH := max(6, int(math.Round(barH*0.42)))
				divY := photoRect.Max.Y + (geom.Bottom-divH)/2
				divX := int(math.Round(rightEdge-rightStack.width-divGap)) - divW
				drawSolidRect(canvas, image.Rect(divX, divY, divX+divW, divY+divH), pal.hairline)
				pm.draw(r, canvas, 2, float64(divX)-divGap, barCenterY)
			}
			return
		}
	}

	leftBudget := availW
	rightBudget := availW
	if hasLeft && hasRight {
		gap := max(12.0, barH*0.18)
		leftBudget = (availW - gap) * 0.50
		rightBudget = (availW - gap) * 0.50
	}

	drawTwoLineStack(r, canvas, barTop, barH, pal, leftTop, leftBot, fonts.bold, fonts.mono, primarySize, secondarySize, min1, min2, 0.06, 0.01, leftBudget, leftEdge, false)
	drawTwoLineStack(r, canvas, barTop, barH, pal, rightTop, rightBot, fonts.monoBold, fonts.mono, primarySize*0.95, secondarySize, min1, min2, 0.01, 0.02, rightBudget, rightEdge, true)
}

func renderInstantFrame(canvas *image.NRGBA, photoRect image.Rectangle, geom FrameGeometry, pal framePalette, meta FormattedExif, mark frameMark) {
	drawHairlineRect(canvas, photoRect, max(1, geom.Left/36), pal.hairline)

	fonts := loadEmbeddedFonts()
	r := acquireTextRenderer()
	defer releaseTextRenderer(r)

	barH := float64(geom.Bottom)
	barTop := float64(photoRect.Max.Y)
	centerX := float64(canvas.Bounds().Dx()) / 2.0
	maxW := max(1.0, float64(photoRect.Dx()))

	if mark.active() {
		exifLine := joinNonEmpty(" · ", meta.Title, meta.Camera, meta.Lens, meta.Settings, meta.Date)
		if exifLine == "" {
			pm := prepareFrameMark(
				r, mark,
				max(7.5, barH*0.185), max(5.5, barH*0.115), max(10.0, barH*0.34),
				max(12.0, barH*0.34), max(14.0, barH*0.56),
				maxW*0.78,
			)
			pm.draw(r, canvas, 1, centerX, barTop+barH*0.49)
			return
		}

		pm := prepareFrameMark(
			r, mark,
			max(7.5, barH*0.17), max(5.0, barH*0.11), max(10.0, barH*0.28),
			max(10.0, barH*0.28), max(12.0, barH*0.44),
			maxW*0.78,
		)
		exifSize := max(5.5, barH*0.098)
		exifMin := max(4.5, exifSize*0.65)
		fExif := fitSingleLine(r, fonts.mono, exifSize, exifMin, 0.02, exifLine, maxW)
		exifH := 0.0
		if fExif.text != "" {
			exifH = fExif.metrics.ascent + fExif.metrics.descent
			if exifH <= 0 {
				exifH = fExif.sizePx
			}
		}

		if !pm.valid() {
			if fExif.text != "" {
				y := barTop + barH*0.49 + fExif.sizePx*0.35
				r.drawLine(canvas, fonts.mono, fExif.sizePx, 0.02, centerX-fExif.metrics.width/2.0, y, fExif.text, pal.secondary)
			}
			return
		}

		gap := 0.0
		if fExif.text != "" {
			gap = barH * 0.10
		}
		totalH := pm.height + gap + exifH
		startY := max(barTop+barH*0.06, barTop+barH*0.49-totalH/2.0)
		pm.draw(r, canvas, 1, centerX, startY+pm.height/2.0)
		if fExif.text != "" {
			exifTop := startY + pm.height + gap
			by := exifTop + fExif.metrics.ascent
			if fExif.metrics.ascent <= 0 {
				by = exifTop + exifH/2.0 + fExif.sizePx*0.34
			}
			r.drawLine(canvas, fonts.mono, fExif.sizePx, 0.02, centerX-fExif.metrics.width/2.0, by, fExif.text, pal.secondary)
		}
		return
	}

	var primaryText, secondaryText string
	var primaryFont *sfnt.Font
	if meta.Title != "" {
		primaryText = meta.Title
		primaryFont = fonts.italic
		secondaryText = joinNonEmpty(" · ", meta.Camera, meta.Lens, meta.Settings, meta.Date)
	} else {
		primaryText = meta.Camera
		primaryFont = fonts.medium
		secondaryText = joinNonEmpty(" · ", meta.Lens, meta.Settings, meta.Date)
	}

	if primaryText == "" && secondaryText == "" {
		return
	}

	primarySize := max(7.5, barH*0.16)
	secondarySize := max(6.0, barH*0.105)
	min1 := max(5.5, primarySize*0.65)
	min2 := max(5.0, secondarySize*0.65)

	switch {
	case primaryText != "" && secondaryText != "":
		gap := primarySize * 0.60
		y1 := barTop + barH*0.44
		y2 := y1 + secondarySize + gap
		drawCenteredFittedText(r, canvas, primaryFont, primarySize, min1, 0.01, primaryText, maxW, centerX, y1, pal.primary)
		drawCenteredFittedText(r, canvas, fonts.mono, secondarySize, min2, 0.02, secondaryText, maxW, centerX, y2, pal.secondary)
	case primaryText != "":
		y := barTop + barH*0.48 + primarySize*0.35
		drawCenteredFittedText(r, canvas, primaryFont, primarySize, min1, 0.01, primaryText, maxW, centerX, y, pal.primary)
	default:
		y := barTop + barH*0.48 + secondarySize*0.35
		drawCenteredFittedText(r, canvas, fonts.mono, secondarySize, min2, 0.02, secondaryText, maxW, centerX, y, pal.secondary)
	}
}
