package desktop_bench_test

import (
	"context"
	"database/sql"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"folio/internal/desktop"
	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

type discardResponseWriter struct {
	header http.Header
	code   int
}

func (w *discardResponseWriter) Header() http.Header {
	if w.header == nil {
		w.header = make(http.Header)
	}
	return w.header
}

func (w *discardResponseWriter) Write(p []byte) (int, error) {
	return io.Discard.Write(p)
}

func (w *discardResponseWriter) WriteHeader(statusCode int) {
	w.code = statusCode
}

func BenchmarkThumbHandler_WarmHit(b *testing.B) {
	ctx := context.Background()
	appDir := filepath.Join(b.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithAutoPrewarmBudget(0))
	if err != nil {
		b.Fatalf("NewManager: %v", err)
	}
	defer func() { _ = mgr.Close(ctx) }()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(b.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		b.Fatalf("MkdirAll: %v", err)
	}
	if _, err := sess.AddRoot(ctx, rootDir, "Photos"); err != nil {
		b.Fatalf("AddRoot: %v", err)
	}

	srcPath := filepath.Join(rootDir, "sample.png")
	img := image.NewNRGBA(image.Rect(0, 0, 120, 80))
	for y := range 80 {
		for x := range 120 {
			img.SetNRGBA(x, y, color.NRGBA{R: 180, G: 70, B: 40, A: 255})
		}
	}
	f, err := os.Create(srcPath) // #nosec G304 -- benchmark fixture in b.TempDir().
	if err != nil {
		b.Fatalf("Create: %v", err)
	}
	if err := png.Encode(f, img); err != nil {
		_ = f.Close()
		b.Fatalf("png.Encode: %v", err)
	}
	if err := f.Close(); err != nil {
		b.Fatalf("Close: %v", err)
	}

	backend := media.NewBackend()
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{}); err != nil {
		b.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 1 {
		b.Fatalf("ListAssets: %d %v", len(assets), err)
	}
	a := assets[0]
	cache := media.NewThumbCache(sess.ThumbsDir)
	if _, err := cache.GenerateGridThumb(ctx, backend, srcPath, a.Uuid, a.Rev); err != nil {
		b.Fatalf("GenerateGridThumb: %v", err)
	}

	thumbURL := fmt.Sprintf("/thumbs/%s/%s/%d/grid", sess.Meta.UUID, a.Uuid, a.Rev)
	handler := desktop.NewThumbHandler(mgr, nil, http.NotFoundHandler())

	b.Run("Serial", func(b *testing.B) {
		req := httptest.NewRequest(http.MethodGet, thumbURL, nil)
		b.ReportAllocs()
		for b.Loop() {
			w := &discardResponseWriter{}
			handler.ServeHTTP(w, req)
			if w.code != 0 && w.code != http.StatusOK {
				b.Fatalf("unexpected status %d", w.code)
			}
		}
	})

	b.Run("Parallel", func(b *testing.B) {
		b.ReportAllocs()
		b.RunParallel(func(pb *testing.PB) {
			req := httptest.NewRequest(http.MethodGet, thumbURL, nil)
			for pb.Next() {
				w := &discardResponseWriter{}
				handler.ServeHTTP(w, req)
				if w.code != 0 && w.code != http.StatusOK {
					b.Fatalf("unexpected status %d", w.code)
				}
			}
		})
	})
}

func BenchmarkAssetToDTO_Batch(b *testing.B) {
	const libUUID = "01950000-0000-7000-8000-000000000001"
	const n = 10000
	rows := make([]sqlcgen.Asset, n)
	for i := range n {
		rows[i] = sqlcgen.Asset{
			ID:         int64(i + 1),
			Uuid:       fmt.Sprintf("01950000-0000-7000-8000-%012d", i+1),
			Rev:        1,
			RootID:     int64((i % 4) + 1),
			RelPath:    fmt.Sprintf("2026/IMG_%05d.JPG", i),
			Filename:   fmt.Sprintf("IMG_%05d.JPG", i),
			Status:     "online",
			Format:     "jpeg",
			Width:      4000,
			Height:     3000,
			Thumbhash:  "dGh1bWJoYXNo",
			Rating:     3,
			PickStatus: "pick",
			CapturedAt: sql.NullInt64{Int64: 1700000000000000000 + int64(i), Valid: true},
		}
	}

	b.ReportAllocs()
	for b.Loop() {
		out := make([]desktop.AssetDTO, 0, len(rows))
		for _, a := range rows {
			out = append(out, desktop.AssetToDTO(libUUID, a))
		}
		if len(out) != n {
			b.Fatalf("unexpected len %d", len(out))
		}
	}
}
