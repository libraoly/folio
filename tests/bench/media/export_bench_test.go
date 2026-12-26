//go:build darwin

package media_bench_test

import (
	"context"
	"path/filepath"
	"testing"

	"folio/internal/media"
	"folio/tests/testkit"

	"golang.org/x/sys/unix"
)

func BenchmarkExport_2560(b *testing.B) {
	ctx := context.Background()
	dir := b.TempDir()
	backend := media.NewBackend()

	p3Path := filepath.Join(dir, "export_16bit_p3_4000x3000.png")
	testkit.Write16BitWideGamutPNG(b, p3Path, "kCGColorSpaceDisplayP3", 4000, 3000, 48000, 30000, 14000)

	dec2560, err := backend.Decode(ctx, p3Path, media.DecodeOptions{MaxEdge: 2560})
	if err != nil {
		b.Fatalf("Decode 2560: %v", err)
	}

	b.Run("Decode_2560_16bit_P3", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, err := backend.Decode(ctx, p3Path, media.DecodeOptions{MaxEdge: 2560}); err != nil {
				b.Fatalf("Decode: %v", err)
			}
		}
		var ru unix.Rusage
		if err := unix.Getrusage(unix.RUSAGE_SELF, &ru); err == nil {
			b.ReportMetric(float64(ru.Maxrss)/(1024*1024), "peak_rss_mb")
		}
	})

	for _, tc := range []struct {
		name    string
		format  media.Format
		quality int
	}{
		{"Encode_JPEG_Q90_2560", media.FormatJPEG, 90},
		{"Encode_PNG_2560", media.FormatPNG, 0},
		{"Encode_HEIC_Q85_2560", media.FormatHEIC, 85},
		{"Encode_WebP_Q85_2560", media.FormatWebP, 85},
	} {
		b.Run(tc.name, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				if _, err := media.EncodeDecoded(backend, dec2560, media.EncodeOptions{
					Format:  tc.format,
					Quality: tc.quality,
				}); err != nil {
					b.Fatalf("Encode(%s): %v", tc.format, err)
				}
			}
			var ru unix.Rusage
			if err := unix.Getrusage(unix.RUSAGE_SELF, &ru); err == nil {
				b.ReportMetric(float64(ru.Maxrss)/(1024*1024), "peak_rss_mb")
			}
		})
	}
}
