//go:build !darwin

package media

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"os"

	xdraw "golang.org/x/image/draw"
)

type pureGoBackend struct{}

// NewBackend returns a pure-Go baseline backend for non-macOS builds.
func NewBackend() Backend {
	return pureGoBackend{}
}

func (pureGoBackend) SupportedFormats() []Format {
	return []Format{FormatJPEG, FormatPNG, FormatWebP}
}

func (pureGoBackend) ReadMetadata(ctx context.Context, path string) (Metadata, error) {
	if err := ctx.Err(); err != nil {
		return Metadata{}, err
	}
	f, err := os.Open(path) // #nosec G304 -- path comes from validated library scan/read requests.
	if err != nil {
		return Metadata{}, err
	}
	defer func() {
		_ = f.Close()
	}()

	cfg, formatName, err := image.DecodeConfig(f)
	if err != nil {
		return Metadata{}, fmt.Errorf("decode config %s: %w", path, err)
	}
	return Metadata{
		Width:       cfg.Width,
		Height:      cfg.Height,
		Orientation: 1,
		ColorSpace:  formatName,
	}, nil
}

func (pureGoBackend) Decode(ctx context.Context, path string, opts DecodeOptions) (DecodedImage, error) {
	if err := ctx.Err(); err != nil {
		return DecodedImage{}, err
	}
	f, err := os.Open(path) // #nosec G304 -- path comes from validated library scan/read requests.
	if err != nil {
		return DecodedImage{}, err
	}
	defer func() {
		_ = f.Close()
	}()

	src, _, err := image.Decode(f)
	if err != nil {
		return DecodedImage{}, fmt.Errorf("decode %s: %w", path, err)
	}

	nrgba, hasAlpha := ToNRGBA(src)
	if opts.MaxEdge > 0 {
		nrgba = downscaleHighQuality(nrgba, opts.MaxEdge)
		if hasAlpha {
			hasAlpha = HasTransparentPixel(nrgba)
		}
	}
	return DecodedImage{
		Image:    nrgba,
		HasAlpha: hasAlpha,
	}, nil
}

func downscaleHighQuality(src *image.NRGBA, maxEdge int) *image.NRGBA {
	if src == nil || maxEdge <= 0 {
		return src
	}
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
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, sb, xdraw.Over, nil)
	return dst
}

func (pureGoBackend) Encode(img image.Image, opts EncodeOptions) ([]byte, error) {
	if img == nil {
		return nil, errors.New("encode nil image")
	}
	var buf bytes.Buffer
	switch opts.Format {
	case FormatJPEG:
		nrgba, hasAlpha := ToNRGBA(img)
		var outImg image.Image = nrgba
		if hasAlpha {
			outImg = FlattenAlphaOnWhite(nrgba)
		}
		q := opts.Quality
		if q <= 0 {
			q = 85
		}
		if q > 100 {
			q = 100
		}
		if err := jpeg.Encode(&buf, outImg, &jpeg.Options{Quality: q}); err != nil {
			return nil, err
		}
		return buf.Bytes(), nil
	case FormatPNG:
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		return buf.Bytes(), nil
	case FormatWebP:
		return encodeWebP(img, opts)
	default:
		return nil, fmt.Errorf("unsupported encode format %q on %s", opts.Format, "non-darwin")
	}
}
