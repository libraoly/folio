package media

import (
	"context"
	"encoding/base64"
	"fmt"
	"image"

	"go.n16f.net/thumbhash"
)

// ThumbHashMaxEdge is the longest edge used when encoding ThumbHash placeholders.
const ThumbHashMaxEdge = 100

// GenerateThumbHash decodes a lightweight <=100px sRGB image (preferring
// embedded thumbnails when available) and returns its base64 ThumbHash.
func GenerateThumbHash(ctx context.Context, decoder ImageDecoder, sourcePath string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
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
	small := downscaleMaxEdge(nrgba, ThumbHashMaxEdge)
	raw := thumbhash.EncodeImage(small)
	return base64.StdEncoding.EncodeToString(raw)
}

func downscaleMaxEdge(src *image.NRGBA, maxEdge int) *image.NRGBA {
	sb := src.Bounds()
	sw := sb.Dx()
	sh := sb.Dy()
	if sw <= maxEdge && sh <= maxEdge {
		return src
	}

	var dw, dh int
	if sw >= sh {
		dw = maxEdge
		dh = max(1, (sh*maxEdge+sw/2)/sw)
	} else {
		dh = maxEdge
		dw = max(1, (sw*maxEdge+sh/2)/sh)
	}

	dst := image.NewNRGBA(image.Rect(0, 0, dw, dh))
	// Area-averaged box sampling keeps ThumbHash color averages stable on large images.
	for y := 0; y < dh; y++ {
		sy0 := y * sh / dh
		sy1 := max(sy0+1, (y+1)*sh/dh)
		if sy1 > sh {
			sy1 = sh
		}
		for x := 0; x < dw; x++ {
			sx0 := x * sw / dw
			sx1 := max(sx0+1, (x+1)*sw/dw)
			if sx1 > sw {
				sx1 = sw
			}

			var sumR, sumG, sumB, sumA uint64
			var count uint64
			for sy := sy0; sy < sy1; sy++ {
				row := src.Pix[sy*src.Stride:]
				for sx := sx0; sx < sx1; sx++ {
					off := sx * 4
					a := uint64(row[off+3])
					sumR += uint64(row[off]) * a
					sumG += uint64(row[off+1]) * a
					sumB += uint64(row[off+2]) * a
					sumA += a
					count++
				}
			}

			dstOff := y*dst.Stride + x*4
			if count == 0 || sumA == 0 {
				dst.Pix[dstOff] = 0
				dst.Pix[dstOff+1] = 0
				dst.Pix[dstOff+2] = 0
				dst.Pix[dstOff+3] = 0
				continue
			}

			avgA := uint8(min(255, (sumA+count/2)/count))           // #nosec G115 -- bounded in [0, 255].
			dst.Pix[dstOff] = uint8(min(255, (sumR+sumA/2)/sumA))   // #nosec G115 -- bounded in [0, 255].
			dst.Pix[dstOff+1] = uint8(min(255, (sumG+sumA/2)/sumA)) // #nosec G115 -- bounded in [0, 255].
			dst.Pix[dstOff+2] = uint8(min(255, (sumB+sumA/2)/sumA)) // #nosec G115 -- bounded in [0, 255].
			dst.Pix[dstOff+3] = avgA
		}
	}
	return dst
}
