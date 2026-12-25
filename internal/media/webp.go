package media

import (
	"bytes"
	"errors"
	"fmt"
	"image"

	"github.com/gen2brain/webp"
)

const (
	defaultWebPQuality        = 85
	defaultWebPNativeMethod   = 4
	defaultWebPFallbackMethod = 2
)

func encodeWebP(img image.Image, opts EncodeOptions) ([]byte, error) {
	if img == nil {
		return nil, errors.New("encode nil image")
	}
	b := img.Bounds()
	if b.Dx() <= 0 || b.Dy() <= 0 {
		return nil, fmt.Errorf("encode image with invalid dimensions %dx%d", b.Dx(), b.Dy())
	}

	nrgba := toNRGBAWithoutAlphaScan(img)

	q := opts.Quality
	if q <= 0 {
		q = defaultWebPQuality
	}
	if q > 100 {
		q = 100
	}

	method := defaultWebPNativeMethod
	if webp.Dynamic() == nil {
		// Method 2 runs 2-3x faster on the pure-Go wasm2go encoder while keeping quality near Method 4.
		method = defaultWebPFallbackMethod
	}

	var buf bytes.Buffer
	err := webp.Encode(&buf, nrgba, webp.Options{
		Quality:  q,
		Method:   method,
		Lossless: false,
	})
	if err != nil {
		return nil, fmt.Errorf("encode webp: %w", err)
	}
	return buf.Bytes(), nil
}
