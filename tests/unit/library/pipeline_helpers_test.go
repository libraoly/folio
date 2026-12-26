package library_test

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"folio/internal/media"
)

type fakeMediaBackend struct {
	mu                sync.Mutex
	onRead            func(ctx context.Context, path string) error
	onDecode          func(ctx context.Context, path string) error
	onDecodeOpts      func(ctx context.Context, path string, opts media.DecodeOptions) error
	distinctIdleColor bool
	readCanceled      int
	decodeCanceled    int
	readPaths         []string
	decodePaths       []string
	decodeOpts        []media.DecodeOptions
}

func (f *fakeMediaBackend) SupportedFormats() []media.Format {
	return []media.Format{media.FormatJPEG, media.FormatPNG}
}

func (f *fakeMediaBackend) ReadMetadata(ctx context.Context, path string) (media.Metadata, error) {
	f.mu.Lock()
	f.readPaths = append(f.readPaths, path)
	cb := f.onRead
	f.mu.Unlock()

	if cb != nil {
		if err := cb(ctx, path); err != nil {
			if errors.Is(err, context.Canceled) {
				f.mu.Lock()
				f.readCanceled++
				f.mu.Unlock()
			}
			return media.Metadata{}, err
		}
	}

	return media.Metadata{
		Width:       120,
		Height:      80,
		Orientation: 1,
		ColorSpace:  "sRGB",
	}, nil
}

func (f *fakeMediaBackend) Decode(ctx context.Context, path string, opts media.DecodeOptions) (media.DecodedImage, error) {
	f.mu.Lock()
	f.decodePaths = append(f.decodePaths, path)
	f.decodeOpts = append(f.decodeOpts, opts)
	cb := f.onDecode
	cbOpts := f.onDecodeOpts
	distinctIdle := f.distinctIdleColor
	f.mu.Unlock()

	if cb != nil {
		if err := cb(ctx, path); err != nil {
			if errors.Is(err, context.Canceled) {
				f.mu.Lock()
				f.decodeCanceled++
				f.mu.Unlock()
			}
			return media.DecodedImage{}, err
		}
	}
	if cbOpts != nil {
		if err := cbOpts(ctx, path, opts); err != nil {
			if errors.Is(err, context.Canceled) {
				f.mu.Lock()
				f.decodeCanceled++
				f.mu.Unlock()
			}
			return media.DecodedImage{}, err
		}
	}

	c := color.NRGBA{R: 180, G: 70, B: 40, A: 255}
	if distinctIdle && opts.PreferEmbeddedThumb {
		c = color.NRGBA{R: 20, G: 220, B: 40, A: 255}
	}
	img := image.NewNRGBA(image.Rect(0, 0, 120, 80))
	for y := range 80 {
		for x := range 120 {
			img.SetNRGBA(x, y, c)
		}
	}
	return media.DecodedImage{Image: img, HasAlpha: false}, nil
}

func (f *fakeMediaBackend) Encode(img image.Image, opts media.EncodeOptions) ([]byte, error) {
	var buf bytes.Buffer
	switch opts.Format {
	case media.FormatPNG:
		if err := png.Encode(&buf, img); err != nil {
			return nil, err
		}
		return buf.Bytes(), nil
	default:
		if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}); err != nil {
			return nil, err
		}
		return buf.Bytes(), nil
	}
}

func writeDummyPhoto(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		t.Fatalf("MkdirAll %s: %v", path, err)
	}
	if err := os.WriteFile(path, []byte("fake-image-"+filepath.Base(path)), 0o600); err != nil {
		t.Fatalf("WriteFile %s: %v", path, err)
	}
}

func writeDummyPhotoWithTime(t *testing.T, path string, modTime time.Time) {
	t.Helper()
	writeDummyPhoto(t, path)
	if err := os.Chtimes(path, modTime, modTime); err != nil {
		t.Fatalf("Chtimes %s: %v", path, err)
	}
}

func countThumbFiles(t *testing.T, thumbsDir string) int {
	t.Helper()
	count := 0
	err := filepath.WalkDir(thumbsDir, func(_ string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !d.IsDir() && !strings.HasPrefix(d.Name(), ".tmp-") {
			count++
		}
		return nil
	})
	if err != nil {
		t.Fatalf("WalkDir thumbs: %v", err)
	}
	return count
}
