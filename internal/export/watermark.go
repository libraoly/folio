package export

import (
	"context"
	"fmt"
	"image"
	"image/color"
	"math"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"folio/internal/media"

	"golang.org/x/image/font/sfnt"
)

const (
	maxWatermarkTextRunes = 200
	maxWatermarkLogoBytes = 20 << 20
	maxWatermarkLines     = 3
	maxCachedLogoSizes    = 16
)

// ScaledLogoCache memoizes scaled watermark logo images across batch export items
// so batches sharing output dimensions scale the logo once per target size.
type ScaledLogoCache struct {
	base   *image.NRGBA
	mu     sync.Mutex
	bySize map[[2]int]*image.NRGBA
}

// NewScaledLogoCache returns a batch-scoped cache for scaled copies of base.
func NewScaledLogoCache(base *image.NRGBA) *ScaledLogoCache {
	if base == nil {
		return nil
	}
	return &ScaledLogoCache{
		base:   base,
		bySize: make(map[[2]int]*image.NRGBA, 4),
	}
}

// Scale returns base resized to dstW x dstH, caching the result for reuse.
func (c *ScaledLogoCache) Scale(dstW, dstH int) *image.NRGBA {
	if c == nil || c.base == nil || dstW <= 0 || dstH <= 0 {
		return nil
	}
	key := [2]int{dstW, dstH}
	c.mu.Lock()
	if hit, ok := c.bySize[key]; ok {
		c.mu.Unlock()
		return hit
	}
	c.mu.Unlock()

	scaled := scaleNRGBA(c.base, dstW, dstH)
	if scaled == nil {
		return nil
	}
	c.mu.Lock()
	if len(c.bySize) < maxCachedLogoSizes {
		c.bySize[key] = scaled
	}
	c.mu.Unlock()
	return scaled
}

// DecodeWatermarkLogo validates logoPath and decodes it to an sRGB straight-alpha image.
func DecodeWatermarkLogo(ctx context.Context, backend media.Backend, logoPath string, maxEdge int) (*image.NRGBA, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if backend == nil {
		return nil, fmt.Errorf("%w: media backend unavailable", ErrInvalidWatermarkLogo)
	}
	clean := filepath.Clean(strings.TrimSpace(logoPath))
	if clean == "" || !filepath.IsAbs(clean) {
		return nil, fmt.Errorf("%w: logo path must be absolute", ErrInvalidWatermarkLogo)
	}
	info, err := os.Stat(clean)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidWatermarkLogo, err)
	}
	if info.IsDir() {
		return nil, fmt.Errorf("%w: selected logo path is a directory", ErrInvalidWatermarkLogo)
	}
	if info.Size() <= 0 || info.Size() > maxWatermarkLogoBytes {
		return nil, fmt.Errorf("%w: logo file must be under 20 MiB", ErrInvalidWatermarkLogo)
	}
	decoded, err := backend.Decode(ctx, clean, media.DecodeOptions{MaxEdge: maxEdge})
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidWatermarkLogo, err)
	}
	if decoded.Image == nil || decoded.Image.Bounds().Empty() {
		return nil, fmt.Errorf("%w: decoded logo image is empty", ErrInvalidWatermarkLogo)
	}
	return decoded.Image, nil
}

func watermarkAnchorPos(anchor WatermarkAnchor, imgW, imgH, blockW, blockH, margin int) (x, y int) {
	leftX := margin
	centerX := (imgW - blockW) / 2
	rightX := imgW - margin - blockW

	topY := margin
	midY := (imgH - blockH) / 2
	botY := imgH - margin - blockH

	switch anchor {
	case AnchorTopLeft:
		return leftX, topY
	case AnchorTopCenter:
		return centerX, topY
	case AnchorTopRight:
		return rightX, topY
	case AnchorMiddleLeft:
		return leftX, midY
	case AnchorCenter:
		return centerX, midY
	case AnchorMiddleRight:
		return rightX, midY
	case AnchorBottomLeft:
		return leftX, botY
	case AnchorBottomCenter:
		return centerX, botY
	default:
		return rightX, botY
	}
}

func anchorHorizontalAlign(anchor WatermarkAnchor) int {
	switch anchor {
	case AnchorTopLeft, AnchorMiddleLeft, AnchorBottomLeft:
		return 0 // left
	case AnchorTopCenter, AnchorCenter, AnchorBottomCenter:
		return 1 // center
	default:
		return 2 // right
	}
}

func watermarkColorRGBA(c WatermarkColor, opacity int) color.NRGBA {
	alpha := uint8(min(255, max(0, (opacity*255+50)/100)))
	switch c {
	case WatermarkColorBlack:
		return color.NRGBA{R: 20, G: 20, B: 20, A: alpha}
	case WatermarkColorWarm:
		return color.NRGBA{R: 245, G: 240, B: 230, A: alpha}
	case WatermarkColorSilver:
		return color.NRGBA{R: 163, G: 163, B: 163, A: alpha}
	default:
		return color.NRGBA{R: 255, G: 255, B: 255, A: alpha}
	}
}

func watermarkPrimaryFont(f WatermarkFont) *sfnt.Font {
	if resolved, ok := ResolveWatermarkFont(f); ok && resolved != nil {
		return resolved
	}
	return loadEmbeddedFonts().medium
}

func splitWatermarkLines(raw string) []string {
	norm := strings.ReplaceAll(raw, "\r\n", "\n")
	norm = strings.ReplaceAll(norm, "\r", "\n")
	if strings.TrimSpace(norm) == "" {
		return nil
	}
	rawLines := strings.Split(norm, "\n")
	out := make([]string, 0, min(len(rawLines), maxWatermarkLines))
	for _, line := range rawLines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		out = append(out, trimmed)
		if len(out) >= maxWatermarkLines {
			break
		}
	}
	return out
}

func applyWatermark(dst *image.NRGBA, opts WatermarkOptions, logo *image.NRGBA, logoCache *ScaledLogoCache) {
	if dst == nil || opts.Opacity <= 0 || opts.Mode == "" || opts.Mode == WatermarkNone {
		return
	}
	b := dst.Bounds()
	w := b.Dx()
	h := b.Dy()
	if w <= 0 || h <= 0 {
		return
	}
	shortEdge := float64(min(w, h))
	margin := max(0, int(math.Round(shortEdge*opts.MarginPercent/100.0)))
	availW := max(1, w-2*margin)
	availH := max(1, h-2*margin)

	switch opts.Mode {
	case WatermarkText:
		lines := splitWatermarkLines(opts.Text)
		if len(lines) == 0 {
			return
		}
		fontSize := max(8.0, shortEdge*opts.SizePercent/100.0)
		font := watermarkPrimaryFont(opts.Font)
		col := watermarkColorRGBA(opts.Color, opts.Opacity)

		r := acquireTextRenderer()
		defer releaseTextRenderer(r)

		metrics := make([]textLineMetrics, len(lines))
		maxLineW := 0.0
		for i, line := range lines {
			m := r.measureLine(font, fontSize, 0.01, line)
			metrics[i] = m
			if m.width > maxLineW {
				maxLineW = m.width
			}
		}

		// Fit text inside available width on narrow portrait photos without clipping.
		if maxLineW > float64(availW) && maxLineW > 0 {
			scaleFactor := float64(availW) / maxLineW
			fontSize = max(6.0, fontSize*scaleFactor)
			maxLineW = 0
			for i, line := range lines {
				m := r.measureLine(font, fontSize, 0.01, line)
				metrics[i] = m
				if m.width > maxLineW {
					maxLineW = m.width
				}
			}
		}

		lineGap := fontSize * 0.30
		totalH := 0.0
		for i, m := range metrics {
			lineH := m.ascent + m.descent
			if lineH <= 0 {
				lineH = fontSize
			}
			totalH += lineH
			if i > 0 {
				totalH += lineGap
			}
		}

		blockW := int(math.Ceil(maxLineW))
		blockH := int(math.Ceil(totalH))
		if blockH > availH && blockH > 0 {
			scaleFactor := float64(availH) / float64(blockH)
			fontSize = max(6.0, fontSize*scaleFactor)
			lineGap = fontSize * 0.30
			maxLineW = 0
			totalH = 0
			for i, line := range lines {
				m := r.measureLine(font, fontSize, 0.01, line)
				metrics[i] = m
				if m.width > maxLineW {
					maxLineW = m.width
				}
				lineH := m.ascent + m.descent
				if lineH <= 0 {
					lineH = fontSize
				}
				totalH += lineH
				if i > 0 {
					totalH += lineGap
				}
			}
			blockW = int(math.Ceil(maxLineW))
			blockH = int(math.Ceil(totalH))
		}

		bx, by := watermarkAnchorPos(opts.Anchor, w, h, blockW, blockH, margin)
		align := anchorHorizontalAlign(opts.Anchor)
		curY := float64(by)
		for i, line := range lines {
			m := metrics[i]
			var lx float64
			switch align {
			case 0:
				lx = float64(bx)
			case 1:
				lx = float64(bx) + (float64(blockW)-m.width)/2.0
			default:
				lx = float64(bx+blockW) - m.width
			}
			ascent := m.ascent
			if ascent <= 0 {
				ascent = fontSize * 0.8
			}
			baselineY := curY + ascent
			r.drawLineWithShadow(dst, font, fontSize, 0.01, lx, baselineY, line, col, opts.Shadow)
			lineH := m.ascent + m.descent
			if lineH <= 0 {
				lineH = fontSize
			}
			curY += lineH + lineGap
		}

	case WatermarkLogo:
		if logo == nil || logo.Bounds().Empty() {
			return
		}
		lb := logo.Bounds()
		lw := lb.Dx()
		lh := lb.Dy()
		targetH := max(8.0, shortEdge*opts.SizePercent/100.0)
		targetW := targetH * float64(lw) / float64(lh)
		if targetW > float64(availW) {
			factor := float64(availW) / targetW
			targetW *= factor
			targetH *= factor
		}
		if targetH > float64(availH) {
			factor := float64(availH) / targetH
			targetW *= factor
			targetH *= factor
		}
		outW := max(1, int(math.Round(targetW)))
		outH := max(1, int(math.Round(targetH)))
		var scaled *image.NRGBA
		if logoCache != nil {
			scaled = logoCache.Scale(outW, outH)
		} else {
			scaled = scaleNRGBA(logo, outW, outH)
		}
		if scaled == nil {
			return
		}
		lx, ly := watermarkAnchorPos(opts.Anchor, w, h, outW, outH, margin)
		blendOverNRGBA(dst, image.Pt(lx, ly), scaled, float64(opts.Opacity)/100.0)
	}
}
