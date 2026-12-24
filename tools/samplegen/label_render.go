package main

import (
	"image"
	"image/color"
	"strings"
)

// LabelSpec configures an optical darkroom spec card rendered onto a sample image.
type LabelSpec struct {
	Badge     string
	Title     string
	Lines     []string
	LightCard bool
	Compact   bool
}

// LabelLayer holds a pre-rendered RGBA card cropped to its bounding rectangle
// so 16-bit PNG encoding can composite it per-pixel without allocating a full-frame buffer.
type LabelLayer struct {
	Rect image.Rectangle
	Img  *image.NRGBA
}

// Composite16 blends the label pixel at (x, y) over a 16-bit RGB background pixel.
func (l *LabelLayer) Composite16(x, y int, r, g, b uint16) (uint16, uint16, uint16) {
	if l == nil || l.Img == nil || !image.Pt(x, y).In(l.Rect) {
		return r, g, b
	}
	px := l.Img.NRGBAAt(x-l.Rect.Min.X, y-l.Rect.Min.Y)
	if px.A == 0 {
		return r, g, b
	}
	if px.A == 255 {
		return uint16(px.R) * 257, uint16(px.G) * 257, uint16(px.B) * 257
	}
	a := uint32(px.A)
	inv := 255 - a
	or := (uint32(r)*inv + uint32(px.R)*257*a) / 255
	og := (uint32(g)*inv + uint32(px.G)*257*a) / 255
	ob := (uint32(b)*inv + uint32(px.B)*257*a) / 255
	return uint16(min(65535, int(or))), uint16(min(65535, int(og))), uint16(min(65535, int(ob))) // #nosec G115 -- clamped <= 65535.
}

type cardLayout struct {
	cardRect   image.Rectangle
	padX       int
	padY       int
	accentH    int
	badgeScale int
	titleScale int
	lineScale  int
	badgeRect  image.Rectangle
	badgeTextX int
	badgeTextY int
	titleX     int
	titleY     int
	linesStart int
	lineStep   int
}

func computeCardLayout(w, h int, spec LabelSpec) (cardLayout, bool) {
	if w < 120 || h < 80 {
		return cardLayout{}, false
	}

	maxCardW := (w * 88) / 100
	maxCardH := (h * 76) / 100
	if spec.Compact {
		maxCardW = (w * 92) / 100
		maxCardH = (h * 84) / 100
	}

	shortEdge := min(w, h)
	baseScale := max(1, shortEdge/160)
	if spec.Compact {
		baseScale = max(1, shortEdge/210)
	}
	if baseScale > 9 {
		baseScale = 9
	}

	titleScale := baseScale + max(1, baseScale/2)
	if spec.Compact {
		titleScale = max(1, baseScale)
	}
	badgeScale := max(1, (baseScale*3)/4)
	lineScale := max(1, (baseScale*4)/5)
	if spec.Compact && lineScale > 2 {
		lineScale = 2
	}

	// Shrink scales until every line fits inside maxCardW.
	for titleScale > 1 && textWidthPx(spec.Title, titleScale)+max(24, titleScale*8) > maxCardW {
		titleScale--
	}
	maxLineChars := 0
	for _, ln := range spec.Lines {
		if len(ln) > maxLineChars {
			maxLineChars = len(ln)
		}
	}
	for lineScale > 1 && maxLineChars > 0 && textWidthPx(strings.Repeat("M", maxLineChars), lineScale)+max(24, lineScale*8) > maxCardW {
		lineScale--
	}
	for badgeScale > 1 && spec.Badge != "" && textWidthPx(spec.Badge, badgeScale)+max(24, badgeScale*10) > maxCardW {
		badgeScale--
	}

	padX := max(12, titleScale*5)
	padY := max(10, titleScale*4)
	accentH := max(2, titleScale)

	var contentW int
	if spec.Badge != "" {
		bw := textWidthPx(spec.Badge, badgeScale) + badgeScale*6
		contentW = max(contentW, bw)
	}
	if spec.Title != "" {
		contentW = max(contentW, textWidthPx(spec.Title, titleScale))
	}
	for _, ln := range spec.Lines {
		contentW = max(contentW, textWidthPx(ln, lineScale))
	}

	cardW := min(maxCardW, contentW+padX*2)
	cardW = max(cardW, min(maxCardW, shortEdge/2))

	badgeH := 0
	badgeGap := 0
	if spec.Badge != "" {
		badgeH = 7*badgeScale + badgeScale*4
		badgeGap = max(6, titleScale*2)
	}
	titleH := 0
	titleGap := 0
	if spec.Title != "" {
		titleH = 7 * titleScale
		if len(spec.Lines) > 0 {
			titleGap = max(6, titleScale*2)
		}
	}
	lineH := 7 * lineScale
	lineStep := lineH + max(4, lineScale*3)
	linesH := 0
	if len(spec.Lines) > 0 {
		linesH = len(spec.Lines)*lineH + (len(spec.Lines)-1)*max(4, lineScale*3)
	}

	cardH := accentH + padY*2 + badgeH + badgeGap + titleH + titleGap + linesH
	if cardH > maxCardH && lineScale > 1 {
		lineScale = max(1, lineScale-1)
		lineH = 7 * lineScale
		lineStep = lineH + max(3, lineScale*2)
		if len(spec.Lines) > 0 {
			linesH = len(spec.Lines)*lineH + (len(spec.Lines)-1)*max(3, lineScale*2)
		}
		cardH = accentH + padY*2 + badgeH + badgeGap + titleH + titleGap + linesH
	}
	cardH = min(maxCardH, cardH)

	x0 := (w - cardW) / 2
	y0 := (h - cardH) / 2
	cardRect := image.Rect(x0, y0, x0+cardW, y0+cardH)

	curY := y0 + accentH + padY
	var badgeRect image.Rectangle
	var badgeTextX, badgeTextY int
	if spec.Badge != "" {
		bw := min(cardW-padX*2, textWidthPx(spec.Badge, badgeScale)+badgeScale*6)
		badgeRect = image.Rect(x0+padX, curY, x0+padX+bw, curY+badgeH)
		badgeTextX = x0 + padX + badgeScale*3
		badgeTextY = curY + badgeScale*2
		curY += badgeH + badgeGap
	}

	titleX := x0 + padX
	titleY := curY
	if spec.Title != "" {
		curY += titleH + titleGap
	}

	return cardLayout{
		cardRect:   cardRect,
		padX:       padX,
		padY:       padY,
		accentH:    accentH,
		badgeScale: badgeScale,
		titleScale: titleScale,
		lineScale:  lineScale,
		badgeRect:  badgeRect,
		badgeTextX: badgeTextX,
		badgeTextY: badgeTextY,
		titleX:     titleX,
		titleY:     titleY,
		linesStart: curY,
		lineStep:   lineStep,
	}, true
}

// DrawLabelNRGBA renders a Folio-style darkroom spec card onto an 8-bit NRGBA image.
func DrawLabelNRGBA(img *image.NRGBA, spec LabelSpec) {
	if img == nil {
		return
	}
	b := img.Bounds()
	layout, ok := computeCardLayout(b.Dx(), b.Dy(), spec)
	if !ok {
		return
	}
	drawCardIntoNRGBA(img, b.Min.X, b.Min.Y, layout, spec)
}

// BuildLabelOverlay16 renders only the card bounding box for memory-efficient 16-bit compositing.
func BuildLabelOverlay16(w, h int, spec LabelSpec) *LabelLayer {
	layout, ok := computeCardLayout(w, h, spec)
	if !ok {
		return nil
	}
	layerImg := image.NewNRGBA(image.Rect(0, 0, layout.cardRect.Dx(), layout.cardRect.Dy()))
	drawCardIntoNRGBA(layerImg, layout.cardRect.Min.X, layout.cardRect.Min.Y, layout, spec)
	return &LabelLayer{
		Rect: layout.cardRect,
		Img:  layerImg,
	}
}

func drawCardIntoNRGBA(dst *image.NRGBA, offX, offY int, layout cardLayout, spec LabelSpec) {
	bg := color.NRGBA{R: 18, G: 18, B: 20, A: 214}
	border := color.NRGBA{R: 255, G: 255, B: 255, A: 38}
	accent := color.NRGBA{R: 224, G: 82, B: 77, A: 255}
	badgeBg := color.NRGBA{R: 224, G: 82, B: 77, A: 235}
	badgeFg := color.NRGBA{R: 255, G: 255, B: 255, A: 255}
	titleFg := color.NRGBA{R: 245, G: 245, B: 245, A: 255}
	lineFg := color.NRGBA{R: 196, G: 196, B: 202, A: 255}

	if spec.LightCard {
		bg = color.NRGBA{R: 255, G: 255, B: 255, A: 230}
		border = color.NRGBA{R: 17, G: 17, B: 17, A: 42}
		accent = color.NRGBA{R: 185, G: 43, B: 39, A: 255}
		badgeBg = color.NRGBA{R: 185, G: 43, B: 39, A: 240}
		badgeFg = color.NRGBA{R: 255, G: 255, B: 255, A: 255}
		titleFg = color.NRGBA{R: 17, G: 17, B: 17, A: 255}
		lineFg = color.NRGBA{R: 68, G: 68, B: 74, A: 255}
	}

	cr := layout.cardRect.Sub(image.Pt(offX, offY))
	fillRectBlendNRGBA(dst, cr, bg)
	strokeRectNRGBA(dst, cr, max(1, layout.accentH/2), border)
	accentRect := image.Rect(cr.Min.X, cr.Min.Y, cr.Max.X, min(cr.Max.Y, cr.Min.Y+layout.accentH))
	fillRectBlendNRGBA(dst, accentRect, accent)

	if spec.Badge != "" {
		br := layout.badgeRect.Sub(image.Pt(offX, offY))
		fillRectBlendNRGBA(dst, br, badgeBg)
		DrawTextNRGBA(dst, spec.Badge, layout.badgeTextX-offX, layout.badgeTextY-offY, layout.badgeScale, badgeFg)
	}
	if spec.Title != "" {
		DrawTextNRGBA(dst, spec.Title, layout.titleX-offX, layout.titleY-offY, layout.titleScale, titleFg)
	}
	for i, ln := range spec.Lines {
		ly := layout.linesStart + i*layout.lineStep - offY
		if ly+7*layout.lineScale > cr.Max.Y-layout.padY/2 {
			break
		}
		DrawTextNRGBA(dst, ln, layout.titleX-offX, ly, layout.lineScale, lineFg)
	}
}

// DrawLabelGray renders a high-contrast monochrome spec card onto an 8-bit Grayscale image.
func DrawLabelGray(img *image.Gray, spec LabelSpec) {
	if img == nil {
		return
	}
	b := img.Bounds()
	layout, ok := computeCardLayout(b.Dx(), b.Dy(), spec)
	if !ok {
		return
	}

	cr := layout.cardRect
	for y := cr.Min.Y; y < cr.Max.Y; y++ {
		for x := cr.Min.X; x < cr.Max.X; x++ {
			cur := img.GrayAt(x, y).Y
			blended := uint8((int(cur)*45 + 18*210) / 255) // #nosec G115 -- bounded in [0,255].
			if y < cr.Min.Y+layout.accentH {
				blended = 215
			} else if x == cr.Min.X || x == cr.Max.X-1 || y == cr.Max.Y-1 {
				blended = 110
			}
			img.SetGray(x, y, color.Gray{Y: blended})
		}
	}

	if spec.Badge != "" {
		for y := layout.badgeRect.Min.Y; y < layout.badgeRect.Max.Y; y++ {
			for x := layout.badgeRect.Min.X; x < layout.badgeRect.Max.X; x++ {
				img.SetGray(x, y, color.Gray{Y: 220})
			}
		}
		drawTextGray(img, spec.Badge, layout.badgeTextX, layout.badgeTextY, layout.badgeScale, 17)
	}
	if spec.Title != "" {
		drawTextGray(img, spec.Title, layout.titleX, layout.titleY, layout.titleScale, 248)
	}
	for i, ln := range spec.Lines {
		ly := layout.linesStart + i*layout.lineStep
		if ly+7*layout.lineScale > cr.Max.Y-layout.padY/2 {
			break
		}
		drawTextGray(img, ln, layout.titleX, ly, layout.lineScale, 200)
	}
}

// DrawTextNRGBA draws crisp bitmap text at (x, y) with pixel magnification scale.
func DrawTextNRGBA(img *image.NRGBA, text string, x, y, scale int, col color.NRGBA) {
	if img == nil || scale <= 0 || text == "" {
		return
	}
	b := img.Bounds()
	cursorX := x
	for _, r := range text {
		glyph := glyphForRune(r)
		for row := 0; row < 7; row++ {
			bits := glyph[row]
			for colIdx := 0; colIdx < 5; colIdx++ {
				if (bits>>(4-colIdx))&1 == 0 {
					continue
				}
				px0 := cursorX + colIdx*scale
				py0 := y + row*scale
				for sy := 0; sy < scale; sy++ {
					py := py0 + sy
					if py < b.Min.Y || py >= b.Max.Y {
						continue
					}
					for sx := 0; sx < scale; sx++ {
						px := px0 + sx
						if px < b.Min.X || px >= b.Max.X {
							continue
						}
						blendPixelNRGBA(img, px, py, col)
					}
				}
			}
		}
		cursorX += 6 * scale
	}
}

func drawTextGray(img *image.Gray, text string, x, y, scale int, shade uint8) {
	if img == nil || scale <= 0 || text == "" {
		return
	}
	b := img.Bounds()
	cursorX := x
	for _, r := range text {
		glyph := glyphForRune(r)
		for row := 0; row < 7; row++ {
			bits := glyph[row]
			for colIdx := 0; colIdx < 5; colIdx++ {
				if (bits>>(4-colIdx))&1 == 0 {
					continue
				}
				px0 := cursorX + colIdx*scale
				py0 := y + row*scale
				for sy := 0; sy < scale; sy++ {
					py := py0 + sy
					if py < b.Min.Y || py >= b.Max.Y {
						continue
					}
					for sx := 0; sx < scale; sx++ {
						px := px0 + sx
						if px < b.Min.X || px >= b.Max.X {
							continue
						}
						img.SetGray(px, py, color.Gray{Y: shade})
					}
				}
			}
		}
		cursorX += 6 * scale
	}
}

func textWidthPx(text string, scale int) int {
	n := len([]rune(text))
	if n == 0 || scale <= 0 {
		return 0
	}
	return (n*6 - 1) * scale
}

func fillRectBlendNRGBA(img *image.NRGBA, rect image.Rectangle, col color.NRGBA) {
	clipped := rect.Intersect(img.Bounds())
	for y := clipped.Min.Y; y < clipped.Max.Y; y++ {
		for x := clipped.Min.X; x < clipped.Max.X; x++ {
			blendPixelNRGBA(img, x, y, col)
		}
	}
}

func strokeRectNRGBA(img *image.NRGBA, rect image.Rectangle, thickness int, col color.NRGBA) {
	if thickness < 1 {
		thickness = 1
	}
	clipped := rect.Intersect(img.Bounds())
	for y := clipped.Min.Y; y < clipped.Max.Y; y++ {
		for x := clipped.Min.X; x < clipped.Max.X; x++ {
			if x-rect.Min.X < thickness || rect.Max.X-1-x < thickness ||
				y-rect.Min.Y < thickness || rect.Max.Y-1-y < thickness {
				blendPixelNRGBA(img, x, y, col)
			}
		}
	}
}

func blendPixelNRGBA(img *image.NRGBA, x, y int, src color.NRGBA) {
	if src.A == 0 {
		return
	}
	if src.A == 255 {
		img.SetNRGBA(x, y, src)
		return
	}
	dst := img.NRGBAAt(x, y)
	if dst.A == 0 {
		img.SetNRGBA(x, y, src)
		return
	}
	sa := uint32(src.A)
	da := uint32(dst.A)
	outA := sa + (da*(255-sa))/255
	if outA == 0 {
		return
	}
	r := (uint32(src.R)*sa + uint32(dst.R)*da*(255-sa)/255) / outA
	g := (uint32(src.G)*sa + uint32(dst.G)*da*(255-sa)/255) / outA
	b := (uint32(src.B)*sa + uint32(dst.B)*da*(255-sa)/255) / outA
	img.SetNRGBA(x, y, color.NRGBA{
		R: uint8(min(255, int(r))),    // #nosec G115 -- clamped <= 255.
		G: uint8(min(255, int(g))),    // #nosec G115 -- clamped <= 255.
		B: uint8(min(255, int(b))),    // #nosec G115 -- clamped <= 255.
		A: uint8(min(255, int(outA))), // #nosec G115 -- clamped <= 255.
	})
}

func glyphForRune(r rune) [7]uint8 {
	if g, ok := font5x7[r]; ok {
		return g
	}
	if r >= 'a' && r <= 'z' {
		if g, ok := font5x7[r-'a'+'A']; ok {
			return g
		}
	}
	return font5x7['?']
}

// 5x7 crisp bitmap font (each row uses lowest 5 bits MSB-left: 0b10000 = left col).
var font5x7 = map[rune][7]uint8{
	' ':  {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00},
	'!':  {0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04},
	'"':  {0x0A, 0x0A, 0x00, 0x00, 0x00, 0x00, 0x00},
	'#':  {0x0A, 0x0A, 0x1F, 0x0A, 0x1F, 0x0A, 0x0A},
	'%':  {0x19, 0x1A, 0x02, 0x04, 0x08, 0x0B, 0x13},
	'&':  {0x0C, 0x12, 0x14, 0x08, 0x15, 0x12, 0x0D},
	'\'': {0x04, 0x04, 0x08, 0x00, 0x00, 0x00, 0x00},
	'(':  {0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02},
	')':  {0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08},
	'*':  {0x00, 0x0A, 0x04, 0x1F, 0x04, 0x0A, 0x00},
	'+':  {0x00, 0x04, 0x04, 0x1F, 0x04, 0x04, 0x00},
	',':  {0x00, 0x00, 0x00, 0x00, 0x04, 0x04, 0x08},
	'-':  {0x00, 0x00, 0x00, 0x1F, 0x00, 0x00, 0x00},
	'.':  {0x00, 0x00, 0x00, 0x00, 0x00, 0x04, 0x04},
	'/':  {0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10},
	'0':  {0x0E, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0E},
	'1':  {0x04, 0x0C, 0x04, 0x04, 0x04, 0x04, 0x0E},
	'2':  {0x0E, 0x11, 0x01, 0x06, 0x08, 0x10, 0x1F},
	'3':  {0x1F, 0x02, 0x04, 0x06, 0x01, 0x11, 0x0E},
	'4':  {0x02, 0x06, 0x0A, 0x12, 0x1F, 0x02, 0x02},
	'5':  {0x1F, 0x10, 0x1E, 0x01, 0x01, 0x11, 0x0E},
	'6':  {0x06, 0x08, 0x10, 0x1E, 0x11, 0x11, 0x0E},
	'7':  {0x1F, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08},
	'8':  {0x0E, 0x11, 0x11, 0x0E, 0x11, 0x11, 0x0E},
	'9':  {0x0E, 0x11, 0x11, 0x0F, 0x01, 0x02, 0x0C},
	':':  {0x00, 0x04, 0x04, 0x00, 0x04, 0x04, 0x00},
	'<':  {0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02},
	'=':  {0x00, 0x00, 0x1F, 0x00, 0x1F, 0x00, 0x00},
	'>':  {0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08},
	'?':  {0x0E, 0x11, 0x01, 0x02, 0x04, 0x00, 0x04},
	'@':  {0x0E, 0x11, 0x17, 0x15, 0x17, 0x10, 0x0E},
	'A':  {0x0E, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11},
	'B':  {0x1E, 0x11, 0x11, 0x1E, 0x11, 0x11, 0x1E},
	'C':  {0x0E, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0E},
	'D':  {0x1E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1E},
	'E':  {0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x1F},
	'F':  {0x1F, 0x10, 0x10, 0x1E, 0x10, 0x10, 0x10},
	'G':  {0x0E, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0F},
	'H':  {0x11, 0x11, 0x11, 0x1F, 0x11, 0x11, 0x11},
	'I':  {0x0E, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E},
	'J':  {0x07, 0x02, 0x02, 0x02, 0x12, 0x12, 0x0C},
	'K':  {0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11},
	'L':  {0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1F},
	'M':  {0x11, 0x1B, 0x15, 0x15, 0x11, 0x11, 0x11},
	'N':  {0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11},
	'O':  {0x0E, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E},
	'P':  {0x1E, 0x11, 0x11, 0x1E, 0x10, 0x10, 0x10},
	'Q':  {0x0E, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0D},
	'R':  {0x1E, 0x11, 0x11, 0x1E, 0x14, 0x12, 0x11},
	'S':  {0x0F, 0x10, 0x10, 0x0E, 0x01, 0x01, 0x1E},
	'T':  {0x1F, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04},
	'U':  {0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0E},
	'V':  {0x11, 0x11, 0x11, 0x11, 0x11, 0x0A, 0x04},
	'W':  {0x11, 0x11, 0x11, 0x15, 0x15, 0x1B, 0x11},
	'X':  {0x11, 0x11, 0x0A, 0x04, 0x0A, 0x11, 0x11},
	'Y':  {0x11, 0x11, 0x0A, 0x04, 0x04, 0x04, 0x04},
	'Z':  {0x1F, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1F},
	'[':  {0x0E, 0x08, 0x08, 0x08, 0x08, 0x08, 0x0E},
	'\\': {0x10, 0x10, 0x08, 0x04, 0x02, 0x01, 0x01},
	']':  {0x0E, 0x02, 0x02, 0x02, 0x02, 0x02, 0x0E},
	'_':  {0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1F},
	'a':  {0x00, 0x00, 0x0E, 0x01, 0x0F, 0x11, 0x0F},
	'b':  {0x10, 0x10, 0x1E, 0x11, 0x11, 0x11, 0x1E},
	'c':  {0x00, 0x00, 0x0E, 0x10, 0x10, 0x11, 0x0E},
	'd':  {0x01, 0x01, 0x0F, 0x11, 0x11, 0x11, 0x0F},
	'e':  {0x00, 0x00, 0x0E, 0x11, 0x1F, 0x10, 0x0E},
	'f':  {0x06, 0x08, 0x1E, 0x08, 0x08, 0x08, 0x08},
	'g':  {0x00, 0x00, 0x0F, 0x11, 0x0F, 0x01, 0x0E},
	'h':  {0x10, 0x10, 0x1E, 0x11, 0x11, 0x11, 0x11},
	'i':  {0x04, 0x00, 0x0C, 0x04, 0x04, 0x04, 0x0E},
	'j':  {0x02, 0x00, 0x06, 0x02, 0x02, 0x12, 0x0C},
	'k':  {0x10, 0x10, 0x12, 0x14, 0x18, 0x14, 0x12},
	'l':  {0x0C, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0E},
	'm':  {0x00, 0x00, 0x1A, 0x15, 0x15, 0x11, 0x11},
	'n':  {0x00, 0x00, 0x1E, 0x11, 0x11, 0x11, 0x11},
	'o':  {0x00, 0x00, 0x0E, 0x11, 0x11, 0x11, 0x0E},
	'p':  {0x00, 0x00, 0x1E, 0x11, 0x1E, 0x10, 0x10},
	'q':  {0x00, 0x00, 0x0F, 0x11, 0x0F, 0x01, 0x01},
	'r':  {0x00, 0x00, 0x16, 0x19, 0x10, 0x10, 0x10},
	's':  {0x00, 0x00, 0x0E, 0x10, 0x0E, 0x01, 0x1E},
	't':  {0x08, 0x08, 0x1E, 0x08, 0x08, 0x09, 0x06},
	'u':  {0x00, 0x00, 0x11, 0x11, 0x11, 0x13, 0x0D},
	'v':  {0x00, 0x00, 0x11, 0x11, 0x11, 0x0A, 0x04},
	'w':  {0x00, 0x00, 0x11, 0x11, 0x15, 0x15, 0x0A},
	'x':  {0x00, 0x00, 0x11, 0x0A, 0x04, 0x0A, 0x11},
	'y':  {0x00, 0x00, 0x11, 0x11, 0x0F, 0x01, 0x0E},
	'z':  {0x00, 0x00, 0x1F, 0x02, 0x04, 0x08, 0x1F},
	'|':  {0x04, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04},
}
