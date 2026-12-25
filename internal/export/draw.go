package export

import (
	"image"
	"image/color"
	"math"

	xdraw "golang.org/x/image/draw"
)

func cloneNRGBA(src *image.NRGBA) *image.NRGBA {
	if src == nil {
		return nil
	}
	b := src.Bounds()
	dst := image.NewNRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	w := b.Dx()
	h := b.Dy()
	for y := range h {
		srcRow := src.Pix[y*src.Stride : y*src.Stride+w*4]
		dstRow := dst.Pix[y*dst.Stride : y*dst.Stride+w*4]
		copy(dstRow, srcRow)
	}
	return dst
}

// fillNRGBA fills rect inside dst with col using row-doubling copy for speed on large canvases.
func fillNRGBA(dst *image.NRGBA, rect image.Rectangle, col color.NRGBA) {
	if dst == nil {
		return
	}
	r := rect.Intersect(dst.Bounds())
	if r.Empty() {
		return
	}
	w := r.Dx()
	h := r.Dy()
	startOff := (r.Min.Y-dst.Rect.Min.Y)*dst.Stride + (r.Min.X-dst.Rect.Min.X)*4
	firstRow := dst.Pix[startOff : startOff+w*4]
	for x := range w {
		off := x * 4
		firstRow[off] = col.R
		firstRow[off+1] = col.G
		firstRow[off+2] = col.B
		firstRow[off+3] = col.A
	}
	for y := 1; y < h; y++ {
		dstRow := dst.Pix[startOff+y*dst.Stride : startOff+y*dst.Stride+w*4]
		copy(dstRow, firstRow)
	}
}

func drawSolidRect(dst *image.NRGBA, rect image.Rectangle, col color.NRGBA) {
	if col.A == 255 {
		fillNRGBA(dst, rect, col)
		return
	}
	if dst == nil || col.A == 0 {
		return
	}
	r := rect.Intersect(dst.Bounds())
	if r.Empty() {
		return
	}
	sa := int(col.A)
	inv := 255 - sa
	sr := int(col.R) * sa
	sg := int(col.G) * sa
	sb := int(col.B) * sa
	for y := r.Min.Y; y < r.Max.Y; y++ {
		row := dst.Pix[(y-dst.Rect.Min.Y)*dst.Stride:]
		for x := r.Min.X; x < r.Max.X; x++ {
			off := (x - dst.Rect.Min.X) * 4
			da := int(row[off+3])
			if da == 255 {
				row[off] = uint8((sr + int(row[off])*inv + 127) / 255)     // #nosec G115 -- weighted blend bounded in [0, 255].
				row[off+1] = uint8((sg + int(row[off+1])*inv + 127) / 255) // #nosec G115 -- weighted blend bounded in [0, 255].
				row[off+2] = uint8((sb + int(row[off+2])*inv + 127) / 255) // #nosec G115 -- weighted blend bounded in [0, 255].
				continue
			}
			outA := sa + (da*inv+127)/255
			if outA == 0 {
				continue
			}
			row[off] = uint8(min(255, (sr+int(row[off])*da*inv/255+outA/2)/outA))     // #nosec G115 -- bounded in [0, 255].
			row[off+1] = uint8(min(255, (sg+int(row[off+1])*da*inv/255+outA/2)/outA)) // #nosec G115 -- bounded in [0, 255].
			row[off+2] = uint8(min(255, (sb+int(row[off+2])*da*inv/255+outA/2)/outA)) // #nosec G115 -- bounded in [0, 255].
			row[off+3] = uint8(outA)                                                  // #nosec G115 -- bounded in [0, 255].
		}
	}
}

func drawHairlineRect(dst *image.NRGBA, rect image.Rectangle, thickness int, col color.NRGBA) {
	if thickness <= 0 || rect.Empty() {
		return
	}
	t := min(thickness, min(rect.Dx(), rect.Dy())/2)
	if t <= 0 {
		t = 1
	}
	drawSolidRect(dst, image.Rect(rect.Min.X, rect.Min.Y, rect.Max.X, rect.Min.Y+t), col)
	drawSolidRect(dst, image.Rect(rect.Min.X, rect.Max.Y-t, rect.Max.X, rect.Max.Y), col)
	drawSolidRect(dst, image.Rect(rect.Min.X, rect.Min.Y+t, rect.Min.X+t, rect.Max.Y-t), col)
	drawSolidRect(dst, image.Rect(rect.Max.X-t, rect.Min.Y+t, rect.Max.X, rect.Max.Y-t), col)
}

// blendOverNRGBA composites straight-alpha src onto dst at dstPt with global opacity [0, 1].
func blendOverNRGBA(dst *image.NRGBA, dstPt image.Point, src *image.NRGBA, opacity float64) {
	if dst == nil || src == nil || opacity <= 0 {
		return
	}
	if opacity > 1 {
		opacity = 1
	}
	sb := src.Bounds()
	dstRect := image.Rect(dstPt.X, dstPt.Y, dstPt.X+sb.Dx(), dstPt.Y+sb.Dy()).Intersect(dst.Bounds())
	if dstRect.Empty() {
		return
	}

	opFixed := int(math.Round(opacity * 256))
	srcOffsetX := dstRect.Min.X - dstPt.X + sb.Min.X
	srcOffsetY := dstRect.Min.Y - dstPt.Y + sb.Min.Y
	w := dstRect.Dx()
	h := dstRect.Dy()

	for y := range h {
		dRow := dst.Pix[(dstRect.Min.Y+y-dst.Rect.Min.Y)*dst.Stride+(dstRect.Min.X-dst.Rect.Min.X)*4:]
		sRow := src.Pix[(srcOffsetY+y-src.Rect.Min.Y)*src.Stride+(srcOffsetX-src.Rect.Min.X)*4:]
		for x := range w {
			off := x * 4
			saRaw := int(sRow[off+3])
			if saRaw == 0 {
				continue
			}
			sa := (saRaw*opFixed + 128) >> 8
			if sa <= 0 {
				continue
			}
			if sa >= 255 {
				dRow[off] = sRow[off]
				dRow[off+1] = sRow[off+1]
				dRow[off+2] = sRow[off+2]
				dRow[off+3] = 255
				continue
			}
			da := int(dRow[off+3])
			inv := 255 - sa
			if da == 255 {
				dRow[off] = clampUint8((int(sRow[off])*sa + int(dRow[off])*inv + 127) / 255)
				dRow[off+1] = clampUint8((int(sRow[off+1])*sa + int(dRow[off+1])*inv + 127) / 255)
				dRow[off+2] = clampUint8((int(sRow[off+2])*sa + int(dRow[off+2])*inv + 127) / 255)
				continue
			}
			if da == 0 {
				dRow[off] = sRow[off]
				dRow[off+1] = sRow[off+1]
				dRow[off+2] = sRow[off+2]
				dRow[off+3] = clampUint8(sa)
				continue
			}
			daPremul := da * inv
			outA255 := sa*255 + daPremul
			outA := (outA255 + 127) / 255
			if outA == 0 {
				continue
			}
			sr := int(sRow[off]) * sa * 255
			sg := int(sRow[off+1]) * sa * 255
			sbv := int(sRow[off+2]) * sa * 255
			dr := int(dRow[off]) * daPremul
			dg := int(dRow[off+1]) * daPremul
			db := int(dRow[off+2]) * daPremul
			dRow[off] = clampUint8((sr + dr + outA255/2) / outA255)
			dRow[off+1] = clampUint8((sg + dg + outA255/2) / outA255)
			dRow[off+2] = clampUint8((sbv + db + outA255/2) / outA255)
			dRow[off+3] = clampUint8(outA)
		}
	}
}

// blendMaskOverNRGBA composites a glyph alpha mask colored with col over dst without per-pixel interface boxing.
func blendMaskOverNRGBA(dst *image.NRGBA, dr image.Rectangle, mask *image.Alpha, maskPt image.Point, col color.NRGBA) {
	if dst == nil || mask == nil || col.A == 0 {
		return
	}
	clipped := dr.Intersect(dst.Bounds())
	if clipped.Empty() {
		return
	}
	dxOff := clipped.Min.X - dr.Min.X
	dyOff := clipped.Min.Y - dr.Min.Y
	w := clipped.Dx()
	h := clipped.Dy()

	colA := int(col.A)
	for y := range h {
		my := maskPt.Y + dyOff + y
		if my < mask.Rect.Min.Y || my >= mask.Rect.Max.Y {
			continue
		}
		mRow := mask.Pix[(my-mask.Rect.Min.Y)*mask.Stride+(maskPt.X+dxOff-mask.Rect.Min.X):]
		dRow := dst.Pix[(clipped.Min.Y+y-dst.Rect.Min.Y)*dst.Stride+(clipped.Min.X-dst.Rect.Min.X)*4:]
		for x := range w {
			ma := int(mRow[x])
			if ma == 0 {
				continue
			}
			sa := (ma*colA + 127) / 255
			if sa == 0 {
				continue
			}
			off := x * 4
			if sa == 255 {
				dRow[off] = col.R
				dRow[off+1] = col.G
				dRow[off+2] = col.B
				dRow[off+3] = 255
				continue
			}
			da := int(dRow[off+3])
			inv := 255 - sa
			if da == 255 {
				dRow[off] = clampUint8((int(col.R)*sa + int(dRow[off])*inv + 127) / 255)
				dRow[off+1] = clampUint8((int(col.G)*sa + int(dRow[off+1])*inv + 127) / 255)
				dRow[off+2] = clampUint8((int(col.B)*sa + int(dRow[off+2])*inv + 127) / 255)
				continue
			}
			if da == 0 {
				dRow[off] = col.R
				dRow[off+1] = col.G
				dRow[off+2] = col.B
				dRow[off+3] = clampUint8(sa)
				continue
			}
			daPremul := da * inv
			outA255 := sa*255 + daPremul
			outA := (outA255 + 127) / 255
			if outA == 0 {
				continue
			}
			dRow[off] = clampUint8((int(col.R)*sa*255 + int(dRow[off])*daPremul + outA255/2) / outA255)
			dRow[off+1] = clampUint8((int(col.G)*sa*255 + int(dRow[off+1])*daPremul + outA255/2) / outA255)
			dRow[off+2] = clampUint8((int(col.B)*sa*255 + int(dRow[off+2])*daPremul + outA255/2) / outA255)
			dRow[off+3] = clampUint8(outA)
		}
	}
}

// ScaleNRGBA resizes straight-alpha src to dstW x dstH using premultiplied CatmullRom scaling.
func ScaleNRGBA(src *image.NRGBA, dstW, dstH int) *image.NRGBA {
	return scaleNRGBA(src, dstW, dstH)
}

// scaleNRGBA resizes straight-alpha src to dstW x dstH by premultiplying into *image.RGBA
// before CatmullRom filtering and unpremultiplying back to straight alpha, preventing dark edge halos.
func scaleNRGBA(src *image.NRGBA, dstW, dstH int) *image.NRGBA {
	if src == nil || dstW <= 0 || dstH <= 0 {
		return nil
	}
	sb := src.Bounds()
	sw := sb.Dx()
	sh := sb.Dy()
	if sw == dstW && sh == dstH {
		return cloneNRGBA(src)
	}

	premulSrc := image.NewRGBA(image.Rect(0, 0, sw, sh))
	for y := range sh {
		sRow := src.Pix[y*src.Stride : y*src.Stride+sw*4]
		pRow := premulSrc.Pix[y*premulSrc.Stride : y*premulSrc.Stride+sw*4]
		for x := range sw {
			off := x * 4
			a := int(sRow[off+3])
			switch a {
			case 0:
				pRow[off] = 0
				pRow[off+1] = 0
				pRow[off+2] = 0
				pRow[off+3] = 0
			case 255:
				pRow[off] = sRow[off]
				pRow[off+1] = sRow[off+1]
				pRow[off+2] = sRow[off+2]
				pRow[off+3] = 255
			default:
				pRow[off] = clampUint8((int(sRow[off])*a + 127) / 255)
				pRow[off+1] = clampUint8((int(sRow[off+1])*a + 127) / 255)
				pRow[off+2] = clampUint8((int(sRow[off+2])*a + 127) / 255)
				pRow[off+3] = clampUint8(a)
			}
		}
	}

	premulDst := image.NewRGBA(image.Rect(0, 0, dstW, dstH))
	xdraw.CatmullRom.Scale(premulDst, premulDst.Bounds(), premulSrc, premulSrc.Bounds(), xdraw.Src, nil)

	dst := image.NewNRGBA(image.Rect(0, 0, dstW, dstH))
	for y := range dstH {
		pRow := premulDst.Pix[y*premulDst.Stride : y*premulDst.Stride+dstW*4]
		dRow := dst.Pix[y*dst.Stride : y*dst.Stride+dstW*4]
		for x := range dstW {
			off := x * 4
			a := int(pRow[off+3])
			switch a {
			case 0:
				dRow[off] = 0
				dRow[off+1] = 0
				dRow[off+2] = 0
				dRow[off+3] = 0
			case 255:
				dRow[off] = pRow[off]
				dRow[off+1] = pRow[off+1]
				dRow[off+2] = pRow[off+2]
				dRow[off+3] = 255
			default:
				dRow[off] = clampUint8((int(pRow[off])*255 + a/2) / a)
				dRow[off+1] = clampUint8((int(pRow[off+1])*255 + a/2) / a)
				dRow[off+2] = clampUint8((int(pRow[off+2])*255 + a/2) / a)
				dRow[off+3] = clampUint8(a)
			}
		}
	}
	return dst
}

func clampUint8(v int) uint8 {
	if v <= 0 {
		return 0
	}
	if v >= 255 {
		return 255
	}
	return uint8(v) // #nosec G115 -- explicitly clamped to [0, 255].
}
