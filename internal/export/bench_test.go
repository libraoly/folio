package export

import (
	"image"
	"testing"
)

func TestExportUnpremulLUTExactness(t *testing.T) {
	for a := 1; a < 255; a++ {
		scale := uint64(unpremulScaleLUT[a])
		bias := uint64(unpremulBiasLUT[a])
		for c := range 256 {
			got := (uint64(c)*scale + bias) >> 24
			if got > 255 {
				got = 255
			}
			if c <= a {
				want := uint64((uint32(c)*255 + uint32(a)/2) / uint32(a))
				if got != want {
					t.Fatalf("unpremul(c=%d, a=%d) = %d, want %d", c, a, got, want)
				}
			} else if got != 255 {
				t.Fatalf("ringing unpremul(c=%d, a=%d) = %d, want saturated 255", c, a, got)
			}
		}
	}
}

func makeBenchmarkNRGBA(w, h int) *image.NRGBA {
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			off := y*img.Stride + x*4
			img.Pix[off] = uint8((x + y) & 0xff)
			img.Pix[off+1] = uint8((x * 2) & 0xff)
			img.Pix[off+2] = uint8((y * 3) & 0xff)
			img.Pix[off+3] = uint8(192 + ((x + y) & 0x3f))
		}
	}
	return img
}

func BenchmarkScaleNRGBA(b *testing.B) {
	src2560 := makeBenchmarkNRGBA(2560, 1707)
	src4000 := makeBenchmarkNRGBA(4000, 3000)

	b.Run("Downscale_2560_to_1280", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for b.Loop() {
			out := scaleNRGBA(src2560, 1280, 853)
			if out == nil || out.Bounds().Dx() != 1280 {
				b.Fatalf("unexpected scaled output: %v", out)
			}
		}
	})

	b.Run("Downscale_4000_to_600", func(b *testing.B) {
		b.ReportAllocs()
		b.ResetTimer()
		for b.Loop() {
			out := scaleNRGBA(src4000, 600, 450)
			if out == nil || out.Bounds().Dx() != 600 {
				b.Fatalf("unexpected scaled output: %v", out)
			}
		}
	})
}

func BenchmarkListSystemFonts(b *testing.B) {
	b.ReportAllocs()
	for b.Loop() {
		list, byID := scanSystemFonts()
		if len(list) < 3 || len(byID) == 0 {
			b.Fatalf("unexpected system font scan result: list=%d byID=%d", len(list), len(byID))
		}
	}
}
