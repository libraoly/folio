package media_bench_test

import (
	"bytes"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"folio/internal/media"
)

func BenchmarkParseExifDateTime(b *testing.B) {
	b.Run("EXIF_WithOffset", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			ts, ok := media.ParseExifDateTime("2025:06:15 14:22:33", "+08:00")
			if !ok || ts == 0 {
				b.Fatal("expected valid timestamp")
			}
		}
	})

	b.Run("EXIF_Subsecond", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			ts, ok := media.ParseExifDateTime("2025:06:15 14:22:33.125", "+08:00")
			if !ok || ts == 0 {
				b.Fatal("expected valid timestamp")
			}
		}
	})

	b.Run("ISO8601_RFC3339", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			ts, ok := media.ParseExifDateTime("2025-06-15T14:22:33+08:00", "")
			if !ok || ts == 0 {
				b.Fatal("expected valid timestamp")
			}
		}
	})
}

func BenchmarkThumbCache_WriteBytesAtomic(b *testing.B) {
	thumbsDir := filepath.Join(b.TempDir(), "thumbs")
	cache := media.NewThumbCache(thumbsDir)
	payload := bytes.Repeat([]byte{0xab}, 60*1024)
	uuid := "01950000-0000-7000-8000-000000000001"
	outPath, _, err := cache.GridPath(uuid, 1, false)
	if err != nil {
		b.Fatalf("GridPath: %v", err)
	}

	b.ReportAllocs()
	for b.Loop() {
		if err := cache.WriteBytesAtomic(outPath, payload); err != nil {
			b.Fatalf("WriteBytesAtomic: %v", err)
		}
	}
}

func BenchmarkThumbCache_InvalidateAssets(b *testing.B) {
	const numAssets = 1000
	uuids := make([]string, numAssets)
	for i := range numAssets {
		// Spread evenly across 256 hex shards.
		uuids[i] = fmt.Sprintf("%02x000000-0000-7000-8000-%012d", i%256, i)
	}

	payload := []byte("stub-thumb-payload")
	thumbsDir := filepath.Join(b.TempDir(), "thumbs")
	cache := media.NewThumbCache(thumbsDir)

	populate := func() {
		for _, u := range uuids {
			p, _, err := cache.GridPath(u, 1, false)
			if err != nil {
				b.Fatalf("GridPath: %v", err)
			}
			if err := os.MkdirAll(filepath.Dir(p), 0o750); err != nil {
				b.Fatalf("MkdirAll: %v", err)
			}
			if err := os.WriteFile(p, payload, 0o600); err != nil {
				b.Fatalf("WriteFile: %v", err)
			}
		}
	}

	b.ReportAllocs()
	for b.Loop() {
		b.StopTimer()
		populate()
		b.StartTimer()

		if err := cache.InvalidateAssets(uuids); err != nil {
			b.Fatalf("InvalidateAssets: %v", err)
		}
	}
}

func BenchmarkThumbCache_EnforceCap(b *testing.B) {
	const numFiles = 2000
	const fileSize = 1024
	payload := bytes.Repeat([]byte{0x42}, fileSize)
	thumbsDir := filepath.Join(b.TempDir(), "thumbs")
	cache := media.NewThumbCache(thumbsDir)
	baseTime := time.Now().Add(-time.Hour)

	populate := func() {
		for i := range numFiles {
			u := fmt.Sprintf("%02x000000-0000-7000-8000-%012d", i%256, i)
			p, _, err := cache.GridPath(u, 1, false)
			if err != nil {
				b.Fatalf("GridPath: %v", err)
			}
			if err := os.MkdirAll(filepath.Dir(p), 0o750); err != nil {
				b.Fatalf("MkdirAll: %v", err)
			}
			if err := os.WriteFile(p, payload, 0o600); err != nil {
				b.Fatalf("WriteFile: %v", err)
			}
			ts := baseTime.Add(time.Duration(i) * time.Millisecond)
			if err := os.Chtimes(p, ts, ts); err != nil {
				b.Fatalf("Chtimes: %v", err)
			}
		}
	}

	ctx := context.Background()
	capBytes := int64(numFiles/2) * fileSize

	b.ReportAllocs()
	for b.Loop() {
		b.StopTimer()
		populate()
		b.StartTimer()

		if _, err := cache.EnforceCap(ctx, capBytes); err != nil {
			b.Fatalf("EnforceCap: %v", err)
		}
	}
}
