package export

import (
	"image"
	"image/color"
	"image/draw"
	"math"
	"os"
	"runtime"
	"strings"
	"sync"
	"unicode/utf8"

	"golang.org/x/image/font"
	"golang.org/x/image/font/gofont/gobold"
	"golang.org/x/image/font/gofont/goitalic"
	"golang.org/x/image/font/gofont/gomedium"
	"golang.org/x/image/font/gofont/gomono"
	"golang.org/x/image/font/gofont/gomonobold"
	"golang.org/x/image/font/gofont/goregular"
	"golang.org/x/image/font/sfnt"
	"golang.org/x/image/math/fixed"
	"golang.org/x/image/vector"
)

type fontBundle struct {
	regular  *sfnt.Font
	medium   *sfnt.Font
	bold     *sfnt.Font
	italic   *sfnt.Font
	mono     *sfnt.Font
	monoBold *sfnt.Font
}

var (
	embeddedFontsOnce sync.Once
	embeddedFonts     fontBundle

	cjkFontOnce sync.Once
	cjkFont     *sfnt.Font
)

func loadEmbeddedFonts() fontBundle {
	embeddedFontsOnce.Do(func() {
		embeddedFonts = fontBundle{
			regular:  mustParseFont(goregular.TTF),
			medium:   mustParseFont(gomedium.TTF),
			bold:     mustParseFont(gobold.TTF),
			italic:   mustParseFont(goitalic.TTF),
			mono:     mustParseFont(gomono.TTF),
			monoBold: mustParseFont(gomonobold.TTF),
		}
	})
	return embeddedFonts
}

func mustParseFont(ttf []byte) *sfnt.Font {
	f, err := sfnt.Parse(ttf)
	if err != nil {
		panic("parse embedded gofont: " + err.Error())
	}
	return f
}

func cjkFallbackCandidates() []string {
	switch runtime.GOOS {
	case "darwin":
		return []string{
			"/System/Library/Fonts/Hiragino Sans GB.ttc",
			"/System/Library/Fonts/STHeiti Medium.ttc",
			"/System/Library/Fonts/STHeiti Light.ttc",
			"/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
		}
	case "windows":
		return []string{
			`C:\Windows\Fonts\msyh.ttc`,
			`C:\Windows\Fonts\simhei.ttf`,
			`C:\Windows\Fonts\msgothic.ttc`,
		}
	default:
		return []string{
			"/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
			"/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc",
			"/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
			"/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
			"/usr/share/fonts/opentype/noto/NotoSansSC-Regular.otf",
		}
	}
}

func loadCJKFallbackFont() *sfnt.Font {
	cjkFontOnce.Do(func() {
		var buf sfnt.Buffer
		for _, candidate := range cjkFallbackCandidates() {
			f, err := os.Open(candidate) // #nosec G304 -- fixed OS system font paths only.
			if err != nil {
				continue
			}
			var parsed *sfnt.Font
			if strings.HasSuffix(strings.ToLower(candidate), ".ttc") || strings.HasSuffix(strings.ToLower(candidate), ".otc") {
				col, parseErr := sfnt.ParseCollectionReaderAt(f)
				if parseErr == nil && col.NumFonts() > 0 {
					parsed, parseErr = col.Font(0)
					if parseErr != nil {
						parsed = nil
					}
				}
			} else {
				var parseErr error
				parsed, parseErr = sfnt.ParseReaderAt(f)
				if parseErr != nil {
					parsed = nil
				}
			}
			if parsed != nil {
				if idx, idxErr := parsed.GlyphIndex(&buf, '中'); idxErr == nil && idx != 0 {
					cjkFont = parsed
					return
				}
			}
			_ = f.Close()
		}
	})
	return cjkFont
}

const maxPooledMaskPixCap = 256 << 10

type cachedGlyphMask struct {
	dr     image.Rectangle
	offset int
	length int
}

type textRenderer struct {
	buf         sfnt.Buffer
	rast        vector.Rasterizer
	mask        image.Alpha
	shadowArena []uint8
	shadowMasks []cachedGlyphMask
	cjk         *sfnt.Font
	fallback    *sfnt.Font
}

var textRendererPool = sync.Pool{
	New: func() any {
		fonts := loadEmbeddedFonts()
		return &textRenderer{
			fallback: fonts.regular,
		}
	},
}

func acquireTextRenderer() *textRenderer {
	r, _ := textRendererPool.Get().(*textRenderer)
	if r == nil {
		fonts := loadEmbeddedFonts()
		return &textRenderer{
			fallback: fonts.regular,
		}
	}
	return r
}

func releaseTextRenderer(r *textRenderer) {
	if r != nil {
		if cap(r.mask.Pix) > maxPooledMaskPixCap {
			r.mask.Pix = nil
		}
		if cap(r.shadowArena) > maxPooledMaskPixCap {
			r.shadowArena = nil
		}
		rastSize := r.rast.Size()
		if rastSize.X*rastSize.Y > 256*256 {
			r.rast = vector.Rasterizer{}
		}
		r.shadowMasks = r.shadowMasks[:0]
		textRendererPool.Put(r)
	}
}

type textLineMetrics struct {
	width   float64
	ascent  float64
	descent float64
}

func (r *textRenderer) resolveGlyph(primary *sfnt.Font, ch rune, sizePx float64) (*sfnt.Font, sfnt.GlyphIndex, fixed.Int26_6, bool) {
	scale := fixed.Int26_6(math.Round(sizePx * 64))
	if scale < 64 {
		scale = 64
	}
	if primary != nil {
		idx, err := primary.GlyphIndex(&r.buf, ch)
		if err == nil && idx != 0 {
			return primary, idx, scale, true
		}
	}
	if r.cjk == nil && ch > 127 {
		r.cjk = loadCJKFallbackFont()
	}
	if r.cjk != nil {
		idx, err := r.cjk.GlyphIndex(&r.buf, ch)
		if err == nil && idx != 0 {
			// Optical scaling aligns large CJK square em boxes with Latin cap height.
			cjkScale := fixed.Int26_6(math.Round(sizePx * 0.94 * 64))
			if cjkScale < 64 {
				cjkScale = 64
			}
			return r.cjk, idx, cjkScale, true
		}
	}
	if r.fallback != nil && r.fallback != primary {
		idx, err := r.fallback.GlyphIndex(&r.buf, ch)
		if err == nil && idx != 0 {
			return r.fallback, idx, scale, true
		}
	}
	if primary != nil {
		return primary, 0, scale, true
	}
	return nil, 0, scale, false
}

func (r *textRenderer) measureLine(primary *sfnt.Font, sizePx, trackingEm float64, text string) textLineMetrics {
	if text == "" || primary == nil || sizePx <= 0 {
		return textLineMetrics{}
	}
	primaryScale := fixed.Int26_6(math.Round(sizePx * 64))
	if primaryScale < 64 {
		primaryScale = 64
	}
	fm, err := primary.Metrics(&r.buf, primaryScale, font.HintingNone)
	var ascent, descent float64
	if err == nil {
		ascent = float64(fm.Ascent) / 64.0
		descent = float64(fm.Descent) / 64.0
	} else {
		ascent = sizePx * 0.8
		descent = sizePx * 0.2
	}

	tracking26 := fixed.Int26_6(math.Round(trackingEm * sizePx * 64))
	var penX fixed.Int26_6
	var prevFont *sfnt.Font
	var prevIdx sfnt.GlyphIndex
	first := true

	for _, ch := range text {
		f, idx, scale, ok := r.resolveGlyph(primary, ch, sizePx)
		if !ok {
			continue
		}
		if !first {
			penX += tracking26
			// Apply scaled kerning directly via sfnt.Font.Kern (unlike opentype.Face.Kern,
			// which passes unitsPerEm instead of the scaled ppem).
			if f == prevFont && idx != 0 && prevIdx != 0 {
				if k, kErr := f.Kern(&r.buf, prevIdx, idx, scale, font.HintingNone); kErr == nil {
					penX += k
				}
			}
		}
		first = false
		adv, advErr := f.GlyphAdvance(&r.buf, idx, scale, font.HintingNone)
		if advErr == nil {
			penX += adv
		}
		prevFont = f
		prevIdx = idx
	}

	return textLineMetrics{
		width:   max(0, float64(penX)/64.0),
		ascent:  ascent,
		descent: descent,
	}
}

func (r *textRenderer) drawLine(dst *image.NRGBA, primary *sfnt.Font, sizePx, trackingEm, x, baselineY float64, text string, col color.NRGBA) {
	if dst == nil || text == "" || primary == nil || sizePx <= 0 || col.A == 0 {
		return
	}

	tracking26 := fixed.Int26_6(math.Round(trackingEm * sizePx * 64))
	penX := fixed.Int26_6(math.Round(x * 64))
	dotY := fixed.Int26_6(math.Round(baselineY * 64))

	var prevFont *sfnt.Font
	var prevIdx sfnt.GlyphIndex
	first := true

	for _, ch := range text {
		f, idx, scale, ok := r.resolveGlyph(primary, ch, sizePx)
		if !ok {
			continue
		}
		if !first {
			penX += tracking26
			if f == prevFont && idx != 0 && prevIdx != 0 {
				if k, kErr := f.Kern(&r.buf, prevIdx, idx, scale, font.HintingNone); kErr == nil {
					penX += k
				}
			}
		}
		first = false

		adv, advErr := f.GlyphAdvance(&r.buf, idx, scale, font.HintingNone)
		if advErr != nil {
			prevFont = f
			prevIdx = idx
			continue
		}

		segments, segErr := f.LoadGlyph(&r.buf, idx, scale, nil)
		if segErr == nil && len(segments) > 0 {
			dot := fixed.Point26_6{X: penX, Y: dotY}
			dBounds := segments.Bounds().Add(dot)
			dr := image.Rectangle{
				Min: image.Point{X: dBounds.Min.X.Floor(), Y: dBounds.Min.Y.Floor()},
				Max: image.Point{X: dBounds.Max.X.Ceil(), Y: dBounds.Max.Y.Ceil()},
			}
			w := dr.Dx()
			h := dr.Dy()
			if w > 0 && h > 0 && !dr.Intersect(dst.Bounds()).Empty() {
				biasX := dot.X - fixed.I(dr.Min.X)
				biasY := dot.Y - fixed.I(dr.Min.Y)

				nPixels := w * h
				if cap(r.mask.Pix) < nPixels {
					r.mask.Pix = make([]uint8, nPixels*2)
				}
				r.mask.Pix = r.mask.Pix[:nPixels]
				r.mask.Stride = w
				r.mask.Rect = image.Rect(0, 0, w, h)

				r.rast.Reset(w, h)
				r.rast.DrawOp = draw.Src
				for _, seg := range segments {
					switch seg.Op {
					case sfnt.SegmentOpMoveTo:
						r.rast.MoveTo(float32(seg.Args[0].X+biasX)/64, float32(seg.Args[0].Y+biasY)/64)
					case sfnt.SegmentOpLineTo:
						r.rast.LineTo(float32(seg.Args[0].X+biasX)/64, float32(seg.Args[0].Y+biasY)/64)
					case sfnt.SegmentOpQuadTo:
						r.rast.QuadTo(
							float32(seg.Args[0].X+biasX)/64, float32(seg.Args[0].Y+biasY)/64,
							float32(seg.Args[1].X+biasX)/64, float32(seg.Args[1].Y+biasY)/64,
						)
					case sfnt.SegmentOpCubeTo:
						r.rast.CubeTo(
							float32(seg.Args[0].X+biasX)/64, float32(seg.Args[0].Y+biasY)/64,
							float32(seg.Args[1].X+biasX)/64, float32(seg.Args[1].Y+biasY)/64,
							float32(seg.Args[2].X+biasX)/64, float32(seg.Args[2].Y+biasY)/64,
						)
					}
				}
				r.rast.Draw(&r.mask, r.mask.Bounds(), image.Opaque, image.Point{})
				blendMaskOverNRGBA(dst, dr, &r.mask, image.Point{}, col)
			}
		}

		penX += adv
		prevFont = f
		prevIdx = idx
	}
}

func (r *textRenderer) drawLineWithShadow(
	dst *image.NRGBA,
	primary *sfnt.Font,
	sizePx float64,
	trackingEm float64,
	x, baselineY float64,
	text string,
	col color.NRGBA,
	shadow bool,
) {
	if !shadow || col.A == 0 || dst == nil || text == "" || primary == nil || sizePx <= 0 {
		r.drawLine(dst, primary, sizePx, trackingEm, x, baselineY, text, col)
		return
	}

	offset := max(1.0, math.Round(sizePx*0.045))
	shadowCol := color.NRGBA{R: 0, G: 0, B: 0, A: clampUint8((int(col.A)*42 + 50) / 100)}
	if int(col.R)+int(col.G)+int(col.B) < 180 {
		// Dark text uses a subtle translucent lift instead of muddy black-on-black.
		shadowCol = color.NRGBA{R: 255, G: 255, B: 255, A: clampUint8((int(col.A)*34 + 50) / 100)}
	}
	softAlpha := clampUint8((int(shadowCol.A)*45 + 50) / 100)
	softCol := color.NRGBA{R: shadowCol.R, G: shadowCol.G, B: shadowCol.B, A: softAlpha}

	// Rasterize each glyph once into r.shadowArena/r.shadowMasks, then composite
	// soft shadow -> crisp shadow -> foreground fill in the exact pass order.
	r.shadowArena = r.shadowArena[:0]
	r.shadowMasks = r.shadowMasks[:0]

	tracking26 := fixed.Int26_6(math.Round(trackingEm * sizePx * 64))
	penX := fixed.Int26_6(math.Round(x * 64))
	dotY := fixed.Int26_6(math.Round(baselineY * 64))
	dstBounds := dst.Bounds()

	softDXF := offset * 0.65
	r.drawLine(dst, primary, sizePx, trackingEm, x+softDXF, baselineY+softDXF, text, softCol)

	hardOffset := int(math.Round(offset))

	var prevFont *sfnt.Font
	var prevIdx sfnt.GlyphIndex
	first := true

	for _, ch := range text {
		f, idx, scale, ok := r.resolveGlyph(primary, ch, sizePx)
		if !ok {
			continue
		}
		if !first {
			penX += tracking26
			if f == prevFont && idx != 0 && prevIdx != 0 {
				if k, kErr := f.Kern(&r.buf, prevIdx, idx, scale, font.HintingNone); kErr == nil {
					penX += k
				}
			}
		}
		first = false

		adv, advErr := f.GlyphAdvance(&r.buf, idx, scale, font.HintingNone)
		if advErr != nil {
			prevFont = f
			prevIdx = idx
			continue
		}

		segments, segErr := f.LoadGlyph(&r.buf, idx, scale, nil)
		if segErr == nil && len(segments) > 0 {
			dot := fixed.Point26_6{X: penX, Y: dotY}
			dBounds := segments.Bounds().Add(dot)
			dr := image.Rectangle{
				Min: image.Point{X: dBounds.Min.X.Floor(), Y: dBounds.Min.Y.Floor()},
				Max: image.Point{X: dBounds.Max.X.Ceil(), Y: dBounds.Max.Y.Ceil()},
			}
			w := dr.Dx()
			h := dr.Dy()
			shadowDr := dr.Add(image.Pt(hardOffset, hardOffset))
			if w > 0 && h > 0 && (!dr.Intersect(dstBounds).Empty() || !shadowDr.Intersect(dstBounds).Empty()) {
				biasX := dot.X - fixed.I(dr.Min.X)
				biasY := dot.Y - fixed.I(dr.Min.Y)

				nPixels := w * h
				start := len(r.shadowArena)
				need := start + nPixels
				if cap(r.shadowArena) < need {
					grown := make([]uint8, need, max(need*2, 4096))
					copy(grown, r.shadowArena)
					r.shadowArena = grown
				} else {
					r.shadowArena = r.shadowArena[:need]
				}
				pix := r.shadowArena[start:need]
				glyphMask := image.Alpha{
					Pix:    pix,
					Stride: w,
					Rect:   image.Rect(0, 0, w, h),
				}

				r.rast.Reset(w, h)
				r.rast.DrawOp = draw.Src
				for _, seg := range segments {
					switch seg.Op {
					case sfnt.SegmentOpMoveTo:
						r.rast.MoveTo(float32(seg.Args[0].X+biasX)/64, float32(seg.Args[0].Y+biasY)/64)
					case sfnt.SegmentOpLineTo:
						r.rast.LineTo(float32(seg.Args[0].X+biasX)/64, float32(seg.Args[0].Y+biasY)/64)
					case sfnt.SegmentOpQuadTo:
						r.rast.QuadTo(
							float32(seg.Args[0].X+biasX)/64, float32(seg.Args[0].Y+biasY)/64,
							float32(seg.Args[1].X+biasX)/64, float32(seg.Args[1].Y+biasY)/64,
						)
					case sfnt.SegmentOpCubeTo:
						r.rast.CubeTo(
							float32(seg.Args[0].X+biasX)/64, float32(seg.Args[0].Y+biasY)/64,
							float32(seg.Args[1].X+biasX)/64, float32(seg.Args[1].Y+biasY)/64,
							float32(seg.Args[2].X+biasX)/64, float32(seg.Args[2].Y+biasY)/64,
						)
					}
				}
				r.rast.Draw(&glyphMask, glyphMask.Bounds(), image.Opaque, image.Point{})
				r.shadowMasks = append(r.shadowMasks, cachedGlyphMask{
					dr:     dr,
					offset: start,
					length: nPixels,
				})
				blendMaskOverNRGBA(dst, shadowDr, &glyphMask, image.Point{}, shadowCol)
			}
		}

		penX += adv
		prevFont = f
		prevIdx = idx
	}

	// Pass 2: composite cached glyph masks at exact foreground coordinates.
	for _, gm := range r.shadowMasks {
		glyphMask := image.Alpha{
			Pix:    r.shadowArena[gm.offset : gm.offset+gm.length],
			Stride: gm.dr.Dx(),
			Rect:   image.Rect(0, 0, gm.dr.Dx(), gm.dr.Dy()),
		}
		blendMaskOverNRGBA(dst, gm.dr, &glyphMask, image.Point{}, col)
	}
}

func (r *textRenderer) fitTextWithEllipsis(primary *sfnt.Font, sizePx, trackingEm float64, text string, maxWidth float64) (string, textLineMetrics) {
	m := r.measureLine(primary, sizePx, trackingEm, text)
	if maxWidth <= 0 || m.width <= maxWidth {
		return text, m
	}
	runes := []rune(text)
	if len(runes) <= 1 {
		return text, m
	}
	const ellipsis = "…"
	lo := 0
	hi := len(runes)
	best := ellipsis
	bestM := r.measureLine(primary, sizePx, trackingEm, ellipsis)
	for lo <= hi {
		mid := (lo + hi) / 2
		cand := strings.TrimRight(string(runes[:mid]), " ") + ellipsis
		cm := r.measureLine(primary, sizePx, trackingEm, cand)
		if cm.width <= maxWidth {
			best = cand
			bestM = cm
			lo = mid + 1
		} else {
			hi = mid - 1
		}
	}
	if utf8.RuneCountInString(best) == 1 && bestM.width > maxWidth {
		return "", textLineMetrics{}
	}
	return best, bestM
}
