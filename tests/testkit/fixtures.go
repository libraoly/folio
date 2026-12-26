package testkit

import (
	"bytes"
	"context"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"math"
	"os"
	"testing"

	"folio/internal/media"
)

// StubDirectoryPicker is a test double for native.DirectoryPicker.
type StubDirectoryPicker struct {
	Chosen     string
	ChosenFile string
	Err        error
}

func (s *StubDirectoryPicker) AttachLifecycle() {}

func (s *StubDirectoryPicker) Invalidate() {}

func (s *StubDirectoryPicker) Pick(_ context.Context, _ string) (string, error) {
	return s.Chosen, s.Err
}

func (s *StubDirectoryPicker) PickFile(_ context.Context, _ string) (string, error) {
	return s.ChosenFile, s.Err
}

func (s *StubDirectoryPicker) Close() {}

// WriteTestPNGFile writes a 120x80 PNG fixture (opaque or with an alpha region).
func WriteTestPNGFile(tb testing.TB, path string, withAlpha bool) {
	tb.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 120, 80))
	for y := range 80 {
		for x := range 120 {
			a := uint8(255)
			if withAlpha && x < 40 {
				a = 100
			}
			img.SetNRGBA(x, y, color.NRGBA{R: 180, G: 70, B: 40, A: a})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		tb.Fatalf("encode png %s: %v", path, err)
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o600); err != nil {
		tb.Fatalf("write %s: %v", path, err)
	}
}

// MakeGradientImage builds a synthetic sRGB NRGBA gradient DecodedImage for tests and benchmarks.
func MakeGradientImage(w, h int, hasAlpha bool) media.DecodedImage {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			a := uint8(255)
			if hasAlpha && x < w/4 && y < h/4 {
				a = 128
			}
			img.SetNRGBA(x, y, color.NRGBA{
				R: uint8(40 + (x*140)/max(1, w)), // #nosec G115 -- bounded in [40, 180].
				G: uint8(55 + (y*120)/max(1, h)), // #nosec G115 -- bounded in [55, 175].
				B: 95,
				A: a,
			})
		}
	}
	return media.DecodedImage{Image: img, HasAlpha: hasAlpha}
}

// MakeWhiteCircleLogo creates a square transparent PNG logo fixture with an anti-aliased white circle.
func MakeWhiteCircleLogo(size int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	cx := float64(size) / 2.0
	cy := float64(size) / 2.0
	r := float64(size) * 0.36
	for y := range size {
		for x := range size {
			dx := float64(x) + 0.5 - cx
			dy := float64(y) + 0.5 - cy
			dist := math.Hypot(dx, dy)
			if dist <= r {
				alpha := uint8(255)
				if dist > r-1.5 {
					alpha = uint8(max(0, min(255, int(math.Round((r-dist)/1.5*255)))))
				}
				img.SetNRGBA(x, y, color.NRGBA{R: 255, G: 255, B: 255, A: alpha})
			}
		}
	}
	return img
}

// AssertPNGNoTextOrExifChunks fails tb if data contains PNG text or eXIf chunks.
func AssertPNGNoTextOrExifChunks(tb testing.TB, data []byte) {
	tb.Helper()
	if len(data) < 8 {
		tb.Fatal("invalid PNG")
	}
	off := 8
	for off+12 <= len(data) {
		length := int(binary.BigEndian.Uint32(data[off : off+4]))
		chunkType := string(data[off+4 : off+8])
		switch chunkType {
		case "eXIf", "tEXt", "iTXt", "zTXt":
			tb.Fatalf("unexpected metadata chunk %q in stripped PNG", chunkType)
		}
		off += 12 + length
		if chunkType == "IEND" {
			break
		}
	}
}

// AssertJPEGNoExifOrXMP fails tb if data contains EXIF or XMP segments.
func AssertJPEGNoExifOrXMP(tb testing.TB, data []byte) {
	tb.Helper()
	if idx := bytes.Index(data, []byte("Exif\x00\x00")); idx >= 0 {
		end := min(len(data), idx+128)
		tb.Fatalf("unexpected EXIF payload at %d: %q", idx, data[idx:end])
	}
	if bytes.Contains(data, []byte("http://ns.adobe.com/xap/1.0/")) {
		tb.Fatal("unexpected XMP payload in stripped JPEG")
	}
}

// AssertWebPNoMetadataChunks fails tb if data contains WebP EXIF, XMP, or ICCP chunks.
func AssertWebPNoMetadataChunks(tb testing.TB, data []byte) {
	tb.Helper()
	if len(data) < 12 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WEBP" {
		tb.Fatalf("invalid WebP header")
	}
	off := 12
	for off+8 <= len(data) {
		fourCC := string(data[off : off+4])
		size := int(binary.LittleEndian.Uint32(data[off+4 : off+8]))
		if fourCC == "EXIF" || fourCC == "XMP " || fourCC == "ICCP" {
			tb.Fatalf("unexpected chunk %q in stripped WebP", fourCC)
		}
		off += 8 + size + (size & 1)
	}
}
