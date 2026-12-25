package media

import (
	"bytes"
	"errors"
	"fmt"
	"image"
	"sync"

	"github.com/gen2brain/webp"
)

const (
	defaultWebPQuality    = 85
	defaultWebPMethod     = 4
	maxPooledWebPBufBytes = 4 << 20
)

var webpBufPool = sync.Pool{
	New: func() any {
		return new(bytes.Buffer)
	},
}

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

	buf := webpBufPool.Get().(*bytes.Buffer)
	buf.Reset()
	defer func() {
		if buf.Cap() <= maxPooledWebPBufBytes {
			buf.Reset()
			webpBufPool.Put(buf)
		}
	}()

	err := webp.Encode(buf, nrgba, webp.Options{
		Quality:  q,
		Method:   defaultWebPMethod,
		Lossless: false,
	})
	if err != nil {
		return nil, fmt.Errorf("encode webp: %w", err)
	}
	out := make([]byte, buf.Len())
	copy(out, buf.Bytes())
	return out, nil
}
