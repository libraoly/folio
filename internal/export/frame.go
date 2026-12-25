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

func applyEXIFFrame(photo *image.NRGBA, item Item, opts FrameOptions) *image.NRGBA {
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
	fillNRGBA(canvas, canvas.Bounds(), pal.bg)

	// Composite photo onto solid matte backdrop so transparent PNGs flatten cleanly.
	photoRect := image.Rect(geom.Left, geom.Top, geom.Left+pw, geom.Top+ph)
	blendOverNRGBA(canvas, photoRect.Min, photo, 1.0)

	meta := FormatExifForFrame(item.Exif, item.Title, opts.Fields)
	switch opts.Template {
	case FrameClassic:
		renderClassicFrame(canvas, photoRect, geom, pal, meta)
	case FrameGallery:
		renderGalleryFrame(canvas, photoRect, geom, pal, meta)
	case FrameDarkroom:
		renderDarkroomFrame(canvas, photoRect, geom, pal, meta)
	case FrameInstant:
		renderInstantFrame(canvas, photoRect, geom, pal, meta)
	}
	return canvas
}

func drawFittedText(
	r *textRenderer,
	canvas *image.NRGBA,
	font *sfnt.Font,
	sizePx float64,
	minSizePx float64,
	trackingEm float64,
	text string,
	maxWidth float64,
	alignRight bool,
	anchorX float64,
	baselineY float64,
	col color.NRGBA,
) {
	if text == "" || maxWidth <= 0 || sizePx <= 0 {
		return
	}
	m := r.measureLine(font, sizePx, trackingEm, text)
	curSize := sizePx
	if m.width > maxWidth && m.width > 0 {
		scaled := max(minSizePx, sizePx*(maxWidth/m.width))
		curSize = scaled
		m = r.measureLine(font, curSize, trackingEm, text)
	}
	fitted := text
	if m.width > maxWidth {
		fitted, m = r.fitTextWithEllipsis(font, curSize, trackingEm, text, maxWidth)
	}
	if fitted == "" {
		return
	}
	x := anchorX
	if alignRight {
		x = anchorX - m.width
	}
	r.drawLine(canvas, font, curSize, trackingEm, x, baselineY, fitted, col)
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
	if text == "" || maxWidth <= 0 || sizePx <= 0 {
		return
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
		return
	}
	r.drawLine(canvas, font, curSize, trackingEm, centerX-m.width/2.0, baselineY, fitted, col)
}

func renderClassicFrame(canvas *image.NRGBA, photoRect image.Rectangle, geom FrameGeometry, pal framePalette, meta FormattedExif) {
	fonts := loadEmbeddedFonts()
	r := acquireTextRenderer()
	defer releaseTextRenderer(r)

	barH := float64(geom.Bottom)
	barTop := float64(photoRect.Max.Y)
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
	if !hasLeft && !hasRight {
		return
	}

	leftBudget := availTotalW
	rightBudget := availTotalW
	if hasLeft && hasRight {
		gap := max(12.0, barH*0.18)
		leftBudget = (availTotalW - gap) * 0.48
		rightBudget = (availTotalW - gap) * 0.52
	}

	primarySize := max(7.0, barH*0.185)
	secondarySize := max(6.0, barH*0.145)
	minPrimary := max(5.5, primarySize*0.65)
	minSecondary := max(5.0, secondarySize*0.65)
	leftX := padX
	rightX := float64(canvas.Bounds().Dx()) - padX

	drawStack := func(topText, botText string, topFont, botFont *sfnt.Font, topSize, botSize, budget, anchorX float64, alignRight bool) {
		switch {
		case topText != "" && botText != "":
			gap := topSize * 0.42
			topY := barTop + barH/2.0 - gap*0.35
			botY := topY + botSize + gap*0.70
			drawFittedText(r, canvas, topFont, topSize, minPrimary, 0.01, topText, budget, alignRight, anchorX, topY, pal.primary)
			drawFittedText(r, canvas, botFont, botSize, minSecondary, 0.01, botText, budget, alignRight, anchorX, botY, pal.secondary)
		case topText != "":
			baselineY := barTop + barH/2.0 + topSize*0.35
			drawFittedText(r, canvas, topFont, topSize, minPrimary, 0.01, topText, budget, alignRight, anchorX, baselineY, pal.primary)
		case botText != "":
			baselineY := barTop + barH/2.0 + botSize*0.35
			drawFittedText(r, canvas, botFont, botSize, minSecondary, 0.01, botText, budget, alignRight, anchorX, baselineY, pal.secondary)
		}
	}

	drawStack(leftTop, leftBot, fonts.bold, fonts.regular, primarySize, secondarySize, leftBudget, leftX, false)
	drawStack(rightTop, rightBot, fonts.monoBold, fonts.mono, primarySize*0.94, secondarySize*0.96, rightBudget, rightX, true)
}

func renderGalleryFrame(canvas *image.NRGBA, photoRect image.Rectangle, geom FrameGeometry, pal framePalette, meta FormattedExif) {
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

	if line1 == "" && line2 == "" {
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

func renderDarkroomFrame(canvas *image.NRGBA, photoRect image.Rectangle, geom FrameGeometry, pal framePalette, meta FormattedExif) {
	drawHairlineRect(canvas, photoRect, max(1, geom.Left/36), pal.hairline)

	fonts := loadEmbeddedFonts()
	r := acquireTextRenderer()
	defer releaseTextRenderer(r)

	barH := float64(geom.Bottom)
	barTop := float64(photoRect.Max.Y)
	leftEdge := float64(photoRect.Min.X)
	rightEdge := float64(photoRect.Max.X)
	availW := max(1.0, float64(photoRect.Dx()))

	leftTop := strings.ToUpper(joinNonEmpty("  /  ", meta.Camera, meta.Title))
	leftBot := meta.Lens
	rightTop := meta.Settings
	rightBot := meta.Date

	hasLeft := leftTop != "" || leftBot != ""
	hasRight := rightTop != "" || rightBot != ""
	if !hasLeft && !hasRight {
		return
	}

	// Vermilion vertical darkroom index bar aligned to left photo border.
	barW := max(2, int(math.Round(barH*0.032)))
	indexH := max(8, int(math.Round(barH*0.36)))
	indexY := photoRect.Max.Y + (geom.Bottom-indexH)/2
	if hasLeft {
		drawSolidRect(canvas, image.Rect(photoRect.Min.X, indexY, photoRect.Min.X+barW, indexY+indexH), pal.accent)
		leftEdge += float64(barW) + max(8.0, math.Round(barH*0.14))
		availW = max(1.0, rightEdge-leftEdge)
	}

	leftBudget := availW
	rightBudget := availW
	if hasLeft && hasRight {
		gap := max(12.0, barH*0.18)
		leftBudget = (availW - gap) * 0.50
		rightBudget = (availW - gap) * 0.50
	}

	primarySize := max(6.5, barH*0.17)
	secondarySize := max(5.5, barH*0.14)
	min1 := max(5.0, primarySize*0.65)
	min2 := max(5.0, secondarySize*0.65)

	switch {
	case leftTop != "" && leftBot != "":
		gap := primarySize * 0.42
		y1 := barTop + barH/2.0 - gap*0.30
		y2 := y1 + secondarySize + gap*0.72
		drawFittedText(r, canvas, fonts.bold, primarySize, min1, 0.06, leftTop, leftBudget, false, leftEdge, y1, pal.primary)
		drawFittedText(r, canvas, fonts.mono, secondarySize, min2, 0.01, leftBot, leftBudget, false, leftEdge, y2, pal.secondary)
	case leftTop != "":
		y := barTop + barH/2.0 + primarySize*0.35
		drawFittedText(r, canvas, fonts.bold, primarySize, min1, 0.06, leftTop, leftBudget, false, leftEdge, y, pal.primary)
	case leftBot != "":
		y := barTop + barH/2.0 + secondarySize*0.35
		drawFittedText(r, canvas, fonts.mono, secondarySize, min2, 0.01, leftBot, leftBudget, false, leftEdge, y, pal.secondary)
	}

	switch {
	case rightTop != "" && rightBot != "":
		gap := primarySize * 0.42
		y1 := barTop + barH/2.0 - gap*0.30
		y2 := y1 + secondarySize + gap*0.72
		drawFittedText(r, canvas, fonts.monoBold, primarySize*0.95, min1, 0.01, rightTop, rightBudget, true, rightEdge, y1, pal.primary)
		drawFittedText(r, canvas, fonts.mono, secondarySize, min2, 0.02, rightBot, rightBudget, true, rightEdge, y2, pal.secondary)
	case rightTop != "":
		y := barTop + barH/2.0 + primarySize*0.35
		drawFittedText(r, canvas, fonts.monoBold, primarySize*0.95, min1, 0.01, rightTop, rightBudget, true, rightEdge, y, pal.primary)
	case rightBot != "":
		y := barTop + barH/2.0 + secondarySize*0.35
		drawFittedText(r, canvas, fonts.mono, secondarySize, min2, 0.02, rightBot, rightBudget, true, rightEdge, y, pal.secondary)
	}
}

func renderInstantFrame(canvas *image.NRGBA, photoRect image.Rectangle, geom FrameGeometry, pal framePalette, meta FormattedExif) {
	drawHairlineRect(canvas, photoRect, max(1, geom.Left/36), pal.hairline)

	fonts := loadEmbeddedFonts()
	r := acquireTextRenderer()
	defer releaseTextRenderer(r)

	barH := float64(geom.Bottom)
	barTop := float64(photoRect.Max.Y)
	centerX := float64(canvas.Bounds().Dx()) / 2.0
	maxW := max(1.0, float64(photoRect.Dx()))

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
