package media

import (
	"context"
	"encoding/base64"
	"fmt"
	"image"
	"sync"

	"go.n16f.net/thumbhash"
)

// ThumbHashMaxEdge is the longest edge used when encoding ThumbHash placeholders.
const ThumbHashMaxEdge = 100

type directThumbHashGenerator interface {
	generateThumbHashDirect(ctx context.Context, sourcePath string) (string, error)
}

var thumbHashDownscalePool = sync.Pool{
	New: func() any {
		b := make([]byte, ThumbHashMaxEdge*ThumbHashMaxEdge*4)
		return &b
	},
}

// GenerateThumbHash decodes a lightweight <=100px sRGB image (preferring
// embedded thumbnails when available) and returns its base64 ThumbHash.
func GenerateThumbHash(ctx context.Context, decoder ImageDecoder, sourcePath string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if direct, ok := decoder.(directThumbHashGenerator); ok {
		return direct.generateThumbHashDirect(ctx, sourcePath)
	}
	decoded, err := decoder.Decode(ctx, sourcePath, DecodeOptions{
		MaxEdge:             ThumbHashMaxEdge,
		PreferEmbeddedThumb: true,
	})
	if err != nil {
		return "", err
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if decoded.Image == nil {
		return "", fmt.Errorf("decode %s returned nil image", sourcePath)
	}
	return encodeThumbHashNRGBA(decoded.Image), nil
}

// EncodeThumbHash downscales img proportionally to fit within 100x100 and
// returns the standard base64-encoded ThumbHash placeholder.
func EncodeThumbHash(img image.Image) string {
	if img == nil {
		return ""
	}
	b := img.Bounds()
	if b.Dx() <= 0 || b.Dy() <= 0 {
		return ""
	}

	return encodeThumbHashNRGBA(toNRGBAWithoutAlphaScan(img))
}

func encodeThumbHashNRGBA(nrgba *image.NRGBA) string {
	if nrgba == nil {
		return ""
	}
	b := nrgba.Bounds()
	if b.Dx() <= 0 || b.Dy() <= 0 {
		return ""
	}
	if nrgba.Rect.Min != (image.Point{}) {
		nrgba = toNRGBAWithoutAlphaScan(nrgba)
	}
	small, release := downscaleMaxEdgePooled(nrgba, ThumbHashMaxEdge)
	raw := thumbhash.EncodeImage(small)
	release()
	return base64.StdEncoding.EncodeToString(raw)
}

func downscaleMaxEdgePooled(src *image.NRGBA, maxEdge int) (*image.NRGBA, func()) {
	sb := src.Bounds()
	sw := sb.Dx()
	sh := sb.Dy()
	if sw <= maxEdge && sh <= maxEdge {
		return src, func() {}
	}

	var dw, dh int
	if sw >= sh {
		dw = maxEdge
		dh = max(1, (sh*maxEdge+sw/2)/sw)
	} else {
		dh = maxEdge
		dw = max(1, (sw*maxEdge+sh/2)/sh)
	}

	stride := dw * 4
	needBytes := dh * stride
	bufPtr := thumbHashDownscalePool.Get().(*[]byte)
	if cap(*bufPtr) < needBytes {
		b := make([]byte, needBytes)
		bufPtr = &b
	}
	dst := &image.NRGBA{
		Pix:    (*bufPtr)[:needBytes],
		Stride: stride,
		Rect:   image.Rect(0, 0, dw, dh),
	}

	// Area-averaged box sampling keeps ThumbHash color averages stable on large images.
	srcPix := src.Pix
	srcStride := src.Stride
	dstPix := dst.Pix
	for y := range dh {
		sy0 := y * sh / dh
		sy1 := max(sy0+1, (y+1)*sh/dh)
		if sy1 > sh {
			sy1 = sh
		}
		for x := range dw {
			sx0 := x * sw / dw
			sx1 := max(sx0+1, (x+1)*sw/dw)
			if sx1 > sw {
				sx1 = sw
			}

			var sumR, sumG, sumB, sumA uint32
			var count uint32
			opaque := true
			for sy := sy0; sy < sy1; sy++ {
				row := srcPix[sy*srcStride : sy*srcStride+sx1*4]
				for sx := sx0; sx < sx1; sx++ {
					off := sx * 4
					a := uint32(row[off+3])
					if a == 255 && opaque {
						sumR += uint32(row[off])
						sumG += uint32(row[off+1])
						sumB += uint32(row[off+2])
					} else {
						if opaque {
							sumR *= 255
							sumG *= 255
							sumB *= 255
							sumA = count * 255
							opaque = false
						}
						sumR += uint32(row[off]) * a
						sumG += uint32(row[off+1]) * a
						sumB += uint32(row[off+2]) * a
						sumA += a
					}
					count++
				}
			}

			dstOff := y*stride + x*4
			if count == 0 {
				dstPix[dstOff] = 0
				dstPix[dstOff+1] = 0
				dstPix[dstOff+2] = 0
				dstPix[dstOff+3] = 0
				continue
			}
			if opaque {
				half := count / 2
				dstPix[dstOff] = uint8(min(255, (sumR+half)/count))   // #nosec G115 -- bounded in [0, 255].
				dstPix[dstOff+1] = uint8(min(255, (sumG+half)/count)) // #nosec G115 -- bounded in [0, 255].
				dstPix[dstOff+2] = uint8(min(255, (sumB+half)/count)) // #nosec G115 -- bounded in [0, 255].
				dstPix[dstOff+3] = 255
				continue
			}
			if sumA == 0 {
				dstPix[dstOff] = 0
				dstPix[dstOff+1] = 0
				dstPix[dstOff+2] = 0
				dstPix[dstOff+3] = 0
				continue
			}

			avgA := uint8(min(255, (sumA+count/2)/count))          // #nosec G115 -- bounded in [0, 255].
			dstPix[dstOff] = uint8(min(255, (sumR+sumA/2)/sumA))   // #nosec G115 -- bounded in [0, 255].
			dstPix[dstOff+1] = uint8(min(255, (sumG+sumA/2)/sumA)) // #nosec G115 -- bounded in [0, 255].
			dstPix[dstOff+2] = uint8(min(255, (sumB+sumA/2)/sumA)) // #nosec G115 -- bounded in [0, 255].
			dstPix[dstOff+3] = avgA
		}
	}
	return dst, func() {
		thumbHashDownscalePool.Put(bufPtr)
	}
}
