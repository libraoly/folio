package library

import (
	"bytes"
	"context"
	"database/sql"
	"fmt"
	"image"
	"os"
	"path/filepath"
	"testing"

	"folio/internal/media"
	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

type benchNoopProber struct{}

func (benchNoopProber) Probe(_ context.Context, _ string, _ string) (ProbeResult, error) {
	return ProbeResult{
		Width:       4000,
		Height:      3000,
		Orientation: 1,
		Thumbhash:   "dGh1bWJoYXNo",
		Exif: ExifSnapshot{
			Make:       sql.NullString{String: "Sony", Valid: true},
			Model:      sql.NullString{String: "ILCE-7M4", Valid: true},
			CapturedAt: sql.NullInt64{Int64: 1700000000000000000, Valid: true},
		},
	}, nil
}

type benchBlockingBackend struct{}

func (benchBlockingBackend) ReadMetadata(ctx context.Context, _ string) (media.Metadata, error) {
	<-ctx.Done()
	return media.Metadata{}, ctx.Err()
}

func (benchBlockingBackend) Decode(ctx context.Context, _ string, _ media.DecodeOptions) (media.DecodedImage, error) {
	<-ctx.Done()
	return media.DecodedImage{}, ctx.Err()
}

func (benchBlockingBackend) SupportedFormats() []media.Format {
	return []media.Format{media.FormatJPEG}
}

func (benchBlockingBackend) Encode(_ image.Image, _ media.EncodeOptions) ([]byte, error) {
	return nil, context.Canceled
}

func BenchmarkHashFile(b *testing.B) {
	dir := b.TempDir()
	smallPath := filepath.Join(dir, "small_64k.bin")
	largePath := filepath.Join(dir, "large_1m.bin")
	if err := os.WriteFile(smallPath, bytes.Repeat([]byte{0x41}, 64*1024), 0o600); err != nil {
		b.Fatalf("WriteFile small: %v", err)
	}
	if err := os.WriteFile(largePath, bytes.Repeat([]byte{0x42}, 1024*1024), 0o600); err != nil {
		b.Fatalf("WriteFile large: %v", err)
	}

	b.Run("Small_64KB", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, _, err := HashFile(smallPath); err != nil {
				b.Fatalf("HashFile: %v", err)
			}
		}
	})

	b.Run("Large_1MB", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, _, err := HashFile(largePath); err != nil {
				b.Fatalf("HashFile: %v", err)
			}
		}
	})
}

func createScanBenchFiles(tb testing.TB, dir string, count int) {
	tb.Helper()
	// Unique payload per file so content hashes are distinct.
	for i := range count {
		sub := filepath.Join(dir, fmt.Sprintf("d%02d", i%10))
		if err := os.MkdirAll(sub, 0o750); err != nil {
			tb.Fatalf("MkdirAll: %v", err)
		}
		p := filepath.Join(sub, fmt.Sprintf("IMG_%05d.JPG", i))
		data := []byte(fmt.Sprintf("dummy-jpeg-header-and-payload-%08d", i))
		if err := os.WriteFile(p, data, 0o600); err != nil {
			tb.Fatalf("WriteFile: %v", err)
		}
	}
}

func BenchmarkScan_Initial(b *testing.B) {
	ctx := context.Background()
	const fileCount = 1000
	photoDir := filepath.Join(b.TempDir(), "Photos")
	createScanBenchFiles(b, photoDir, fileCount)

	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		b.StopTimer()
		appDir := filepath.Join(b.TempDir(), "app")
		mgr, err := NewManager(ctx, appDir, WithAutoPrewarmBudget(0))
		if err != nil {
			b.Fatalf("NewManager: %v", err)
		}
		sess := mgr.ActiveSession()
		if _, err := sess.AddRoot(ctx, photoDir, "Photos"); err != nil {
			_ = mgr.Close(ctx)
			b.Fatalf("AddRoot: %v", err)
		}
		b.StartTimer()

		rep, err := sess.Scan(ctx, benchNoopProber{}, ScanOptions{
			OnBatch: func(_ ScanBatch) {},
		})
		if err != nil || rep.NewAssets != fileCount {
			b.Fatalf("Scan: new=%d err=%v", rep.NewAssets, err)
		}

		b.StopTimer()
		if err := mgr.Close(ctx); err != nil {
			b.Fatalf("Close: %v", err)
		}
	}
}

func BenchmarkScan_NoOpRescan(b *testing.B) {
	ctx := context.Background()
	const fileCount = 2000
	photoDir := filepath.Join(b.TempDir(), "Photos")
	createScanBenchFiles(b, photoDir, fileCount)

	appDir := filepath.Join(b.TempDir(), "app")
	mgr, err := NewManager(ctx, appDir, WithAutoPrewarmBudget(0))
	if err != nil {
		b.Fatalf("NewManager: %v", err)
	}
	defer func() { _ = mgr.Close(ctx) }()

	sess := mgr.ActiveSession()
	if _, err := sess.AddRoot(ctx, photoDir, "Photos"); err != nil {
		b.Fatalf("AddRoot: %v", err)
	}
	if rep, err := sess.Scan(ctx, benchNoopProber{}, ScanOptions{}); err != nil || rep.NewAssets != fileCount {
		b.Fatalf("initial Scan: new=%d err=%v", rep.NewAssets, err)
	}

	b.ReportAllocs()
	b.ResetTimer()
	for b.Loop() {
		rep, err := sess.Scan(ctx, benchNoopProber{}, ScanOptions{
			OnBatch: func(_ ScanBatch) {},
		})
		if err != nil || rep.NewAssets != 0 || rep.Missing != 0 {
			b.Fatalf("rescan: rep=%+v err=%v", rep, err)
		}
	}
}

func BenchmarkMediaScheduler_EnqueueBackfill(b *testing.B) {
	ctx := context.Background()
	const numAssets = 5000

	libDir := b.TempDir()
	dbPath := filepath.Join(libDir, "library.db")
	st, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		b.Fatalf("OpenWriter: %v", err)
	}
	defer func() { _ = st.Close() }()

	var rootID int64
	if err := st.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		r, err := q.CreateRoot(txCtx, sqlcgen.CreateRootParams{
			AbsPath:   "/Volumes/Photos/Bench",
			Label:     "Bench",
			CreatedAt: 1000,
		})
		if err != nil {
			return err
		}
		rootID = r.ID
		for i := range numAssets {
			if _, err := q.InsertAsset(txCtx, sqlcgen.InsertAssetParams{
				Uuid:        fmt.Sprintf("01950000-0000-7000-8000-%012d", i+1),
				RootID:      rootID,
				RelPath:     fmt.Sprintf("dir%02d/IMG_%05d.JPG", i%20, i),
				Filename:    fmt.Sprintf("IMG_%05d.JPG", i),
				Format:      "jpeg",
				Mime:        "image/jpeg",
				SizeBytes:   2048000,
				MtimeNs:     1700000000000000000 + int64(i)*1000000,
				Xxhash:      fmt.Sprintf("%016x", i+1),
				Width:       4000,
				Height:      3000,
				Orientation: 1,
				Thumbhash:   "",
				CapturedAt:  sql.NullInt64{Int64: 1700000000000000000 + int64(i)*1000000, Valid: true},
				CreatedAt:   1000 + int64(i),
				UpdatedAt:   1000 + int64(i),
			}); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		b.Fatalf("seed db: %v", err)
	}

	thumbsDir := filepath.Join(libDir, "thumbs")

	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		b.StopTimer()
		sess := &Session{
			Meta:      LibraryMeta{UUID: "01950000-0000-7000-8000-999999999999", Name: "Bench"},
			Dir:       libDir,
			ThumbsDir: thumbsDir,
			Store:     st,
			doneCh:    make(chan struct{}),
		}
		sched := newMediaScheduler(sess, benchBlockingBackend{}, DefaultThumbCapBytes, 0, func() SessionHooks {
			return SessionHooks{}
		})
		sess.media = sched
		b.StartTimer()

		if err := sched.enqueueThumbhashBackfill(ctx, rootID); err != nil {
			b.Fatalf("enqueueThumbhashBackfill: %v", err)
		}

		b.StopTimer()
		sched.shutdown()
		_ = sched.waitIdle(ctx)
	}
}
