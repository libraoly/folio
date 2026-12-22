package store_test

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

func seedBenchmarkDB(b *testing.B, missingHashCount int) (dbPath string, rootIDs []int64, sampleUUID string) {
	b.Helper()
	ctx := context.Background()
	dbPath = filepath.Join(b.TempDir(), "bench.db")

	w, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		b.Fatalf("OpenWriter: %v", err)
	}
	defer func() {
		if err := w.Close(); err != nil {
			b.Fatalf("Close seed writer: %v", err)
		}
	}()

	const numRoots = 4
	const numAssets = 10000
	rootIDs = make([]int64, 0, numRoots)

	if err := w.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		for r := range numRoots {
			root, err := q.CreateRoot(txCtx, sqlcgen.CreateRootParams{
				AbsPath:   fmt.Sprintf("/Volumes/Photos/Root%d", r),
				Label:     fmt.Sprintf("Root%d", r),
				CreatedAt: 1000,
			})
			if err != nil {
				return err
			}
			rootIDs = append(rootIDs, root.ID)
		}

		for i := range numAssets {
			rootID := rootIDs[i%len(rootIDs)]
			uuidStr := fmt.Sprintf("01950000-0000-7000-8000-%012d", i+1)
			if i == numAssets/2 {
				sampleUUID = uuidStr
			}
			th := "dGh1bWJoYXNo"
			if i < missingHashCount {
				th = ""
			}
			a, err := q.InsertAsset(txCtx, sqlcgen.InsertAssetParams{
				Uuid:        uuidStr,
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
				Thumbhash:   th,
				CapturedAt:  sql.NullInt64{Int64: 1700000000000000000 + int64(i)*1000000, Valid: true},
				CreatedAt:   1000 + int64(i),
				UpdatedAt:   1000 + int64(i),
			})
			if err != nil {
				return err
			}
			if i%200 == 1 {
				if err := q.MarkAssetMissing(txCtx, sqlcgen.MarkAssetMissingParams{
					MissingSince: sql.NullInt64{Int64: 2000, Valid: true},
					UpdatedAt:    2000,
					ID:           a.ID,
				}); err != nil {
					return err
				}
			}
		}
		return nil
	}); err != nil {
		b.Fatalf("seed db: %v", err)
	}
	return dbPath, rootIDs, sampleUUID
}

func startWriteContention(w *store.Store, maxAssetID int64) (stop func()) {
	ctx, cancel := context.WithCancel(context.Background())
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		var seq int64
		for ctx.Err() == nil {
			_ = w.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
				for range 20 {
					seq++
					id := (seq % maxAssetID) + 1
					if err := q.UpdateAssetThumbhash(txCtx, sqlcgen.UpdateAssetThumbhashParams{
						Thumbhash: "dGh1bWJoYXNo",
						UpdatedAt: seq,
						ID:        id,
					}); err != nil {
						return err
					}
				}
				return nil
			})
		}
	}()
	return func() {
		cancel()
		wg.Wait()
	}
}

func BenchmarkSQLite_ReadUnderWrite(b *testing.B) {
	dbPath, _, sampleUUID := seedBenchmarkDB(b, 0)
	ctx := context.Background()

	b.Run("SingleWriterPool", func(b *testing.B) {
		w, err := store.OpenWriter(ctx, dbPath)
		if err != nil {
			b.Fatalf("OpenWriter: %v", err)
		}
		defer func() { _ = w.Close() }()

		stop := startWriteContention(w, 10000)
		defer stop()

		q := w.Queries()
		b.ReportAllocs()
		b.ResetTimer()
		for b.Loop() {
			if _, err := q.ListRootsWithCounts(ctx); err != nil {
				b.Fatalf("ListRootsWithCounts: %v", err)
			}
			if _, err := q.GetAssetByUUID(ctx, sampleUUID); err != nil {
				b.Fatalf("GetAssetByUUID: %v", err)
			}
		}
		b.StopTimer()
	})

	b.Run("SplitReadWritePool", func(b *testing.B) {
		w, err := store.OpenWriter(ctx, dbPath)
		if err != nil {
			b.Fatalf("OpenWriter: %v", err)
		}
		defer func() { _ = w.Close() }()

		r, err := store.OpenReader(ctx, dbPath)
		if err != nil {
			b.Fatalf("OpenReader: %v", err)
		}
		defer func() { _ = r.Close() }()

		stop := startWriteContention(w, 10000)
		defer stop()

		rq := r.Queries()
		b.ReportAllocs()
		b.ResetTimer()
		for b.Loop() {
			if _, err := rq.ListRootsWithCounts(ctx); err != nil {
				b.Fatalf("ListRootsWithCounts: %v", err)
			}
			if _, err := rq.GetAssetByUUID(ctx, sampleUUID); err != nil {
				b.Fatalf("GetAssetByUUID: %v", err)
			}
		}
		b.StopTimer()
	})
}

func BenchmarkSQLite_HotQueries(b *testing.B) {
	ctx := context.Background()
	dbZeroMissing, rootIDs, sampleUUID := seedBenchmarkDB(b, 0)
	db200Missing, rootIDs2, _ := seedBenchmarkDB(b, 200)

	w0, err := store.OpenWriter(ctx, dbZeroMissing)
	if err != nil {
		b.Fatalf("OpenWriter w0: %v", err)
	}
	defer func() { _ = w0.Close() }()
	q0 := w0.Queries()

	w200, err := store.OpenWriter(ctx, db200Missing)
	if err != nil {
		b.Fatalf("OpenWriter w200: %v", err)
	}
	defer func() { _ = w200.Close() }()
	q200 := w200.Queries()

	b.Run("CatalogSnapshot", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			rows, err := q0.ListRootsWithCounts(ctx)
			if err != nil {
				b.Fatalf("ListRootsWithCounts: %v", err)
			}
			var online, missing int64
			for _, r := range rows {
				online += r.OnlineCount
				missing += r.MissingCount
			}
			if online == 0 || missing == 0 {
				b.Fatalf("unexpected counts online=%d missing=%d", online, missing)
			}
		}
	})

	b.Run("ResolveThumbSource", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			if _, err := q0.GetThumbSourceByUUID(ctx, sampleUUID); err != nil {
				b.Fatalf("GetThumbSourceByUUID: %v", err)
			}
		}
	})

	b.Run("ListGridAssetsByRoot", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			rows, err := q0.ListGridAssetsByRoot(ctx, rootIDs[0])
			if err != nil || len(rows) == 0 {
				b.Fatalf("ListGridAssetsByRoot: len=%d err=%v", len(rows), err)
			}
		}
	})

	b.Run("ListRecentOnlineAssets_Limit200", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			rows, err := q0.ListRecentOnlineAssetsWithRootPathByRoot(ctx, sqlcgen.ListRecentOnlineAssetsWithRootPathByRootParams{
				RootID: rootIDs[0],
				Limit:  200,
			})
			if err != nil || len(rows) == 0 {
				b.Fatalf("ListRecentOnlineAssetsWithRootPathByRoot: len=%d err=%v", len(rows), err)
			}
		}
	})

	b.Run("ListMissingThumbhash_ZeroMissing", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			rows, err := q0.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirst(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstParams{
				RootID: rootIDs[0],
				Limit:  256,
			})
			if err != nil || len(rows) != 0 {
				b.Fatalf("ListOnlineAssetsMissingThumbhashByRootPageCapturedFirst: len=%d err=%v", len(rows), err)
			}
		}
	})

	b.Run("ListMissingThumbhash_200Missing", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			rows, err := q200.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirst(ctx, sqlcgen.ListOnlineAssetsMissingThumbhashByRootPageCapturedFirstParams{
				RootID: rootIDs2[0],
				Limit:  256,
			})
			if err != nil || len(rows) == 0 {
				b.Fatalf("ListOnlineAssetsMissingThumbhashByRootPageCapturedFirst: len=%d err=%v", len(rows), err)
			}
		}
	})

	b.Run("CountThumbhashProgress", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			prog, err := q200.CountThumbhashProgress(ctx)
			if err != nil || prog.Total == 0 {
				b.Fatalf("CountThumbhashProgress: %+v err=%v", prog, err)
			}
		}
	})

	b.Run("BatchInsert50_Unprepared", func(b *testing.B) {
		dbPath := filepath.Join(b.TempDir(), "insert_unprep.db")
		w, err := store.OpenWriter(ctx, dbPath)
		if err != nil {
			b.Fatalf("OpenWriter: %v", err)
		}
		defer func() { _ = w.Close() }()
		var rootID int64
		if err := w.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
			r, err := q.CreateRoot(txCtx, sqlcgen.CreateRootParams{AbsPath: "/tmp/r", Label: "r", CreatedAt: 1})
			if err != nil {
				return err
			}
			rootID = r.ID
			return nil
		}); err != nil {
			b.Fatalf("create root: %v", err)
		}

		seq := 0
		b.ReportAllocs()
		b.ResetTimer()
		for b.Loop() {
			if err := w.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
				for range 50 {
					seq++
					a, err := q.InsertAsset(txCtx, sqlcgen.InsertAssetParams{
						Uuid:        fmt.Sprintf("01950000-0000-7000-8000-%012d", seq),
						RootID:      rootID,
						RelPath:     fmt.Sprintf("b/f_%08d.jpg", seq),
						Filename:    fmt.Sprintf("f_%08d.jpg", seq),
						Format:      "jpeg",
						Mime:        "image/jpeg",
						SizeBytes:   1024,
						MtimeNs:     int64(seq),
						Xxhash:      fmt.Sprintf("%016x", seq),
						Width:       100,
						Height:      100,
						Orientation: 1,
						Thumbhash:   "th",
						CapturedAt:  sql.NullInt64{Int64: int64(seq), Valid: true},
						CreatedAt:   1,
						UpdatedAt:   1,
					})
					if err != nil {
						return err
					}
					if err := q.UpsertAssetExif(txCtx, sqlcgen.UpsertAssetExifParams{
						AssetID: a.ID,
						Make:    sql.NullString{String: "Sony", Valid: true},
					}); err != nil {
						return err
					}
				}
				return nil
			}); err != nil {
				b.Fatalf("WithWriteTx: %v", err)
			}
		}
	})

	b.Run("BatchInsert50_Prepared", func(b *testing.B) {
		dbPath := filepath.Join(b.TempDir(), "insert_prep.db")
		w, err := store.OpenWriter(ctx, dbPath)
		if err != nil {
			b.Fatalf("OpenWriter: %v", err)
		}
		defer func() { _ = w.Close() }()
		var rootID int64
		if err := w.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
			r, err := q.CreateRoot(txCtx, sqlcgen.CreateRootParams{AbsPath: "/tmp/r", Label: "r", CreatedAt: 1})
			if err != nil {
				return err
			}
			rootID = r.ID
			return nil
		}); err != nil {
			b.Fatalf("create root: %v", err)
		}

		const insertSQL = `INSERT INTO assets (
    uuid, rev, root_id, rel_path, filename, status, format, mime,
    size_bytes, mtime_ns, xxhash, width, height, orientation, thumbhash,
    captured_at, created_at, updated_at
) VALUES (?, 1, ?, ?, ?, 'online', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`
		const exifSQL = `INSERT INTO asset_exif (
    asset_id, make
) VALUES (?, ?)
ON CONFLICT(asset_id) DO UPDATE SET make = excluded.make`

		seq := 0
		b.ReportAllocs()
		b.ResetTimer()
		for b.Loop() {
			conn, err := w.DB().Conn(ctx)
			if err != nil {
				b.Fatalf("Conn: %v", err)
			}
			if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
				_ = conn.Close()
				b.Fatalf("BEGIN IMMEDIATE: %v", err)
			}
			stmtIns, err := conn.PrepareContext(ctx, insertSQL)
			if err != nil {
				_, _ = conn.ExecContext(ctx, "ROLLBACK")
				_ = conn.Close()
				b.Fatalf("Prepare insert: %v", err)
			}
			stmtExif, err := conn.PrepareContext(ctx, exifSQL)
			if err != nil {
				_ = stmtIns.Close()
				_, _ = conn.ExecContext(ctx, "ROLLBACK")
				_ = conn.Close()
				b.Fatalf("Prepare exif: %v", err)
			}
			for range 50 {
				seq++
				var assetID int64
				if err := stmtIns.QueryRowContext(ctx,
					fmt.Sprintf("01950000-0000-7000-8000-%012d", seq),
					rootID,
					fmt.Sprintf("b/f_%08d.jpg", seq),
					fmt.Sprintf("f_%08d.jpg", seq),
					"jpeg", "image/jpeg", 1024, int64(seq), fmt.Sprintf("%016x", seq),
					100, 100, 1, "th", int64(seq), 1, 1,
				).Scan(&assetID); err != nil {
					b.Fatalf("stmtIns: %v", err)
				}
				if _, err := stmtExif.ExecContext(ctx, assetID, "Sony"); err != nil {
					b.Fatalf("stmtExif: %v", err)
				}
			}
			_ = stmtIns.Close()
			_ = stmtExif.Close()
			if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
				_ = conn.Close()
				b.Fatalf("COMMIT: %v", err)
			}
			_ = conn.Close()
		}
	})
}

func seedSearchBenchmarkDB(b *testing.B) (dbPath string, rootID int64, tagID int64) {
	b.Helper()
	ctx := context.Background()
	dbPath = filepath.Join(b.TempDir(), "search_bench.db")

	w, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		b.Fatalf("OpenWriter: %v", err)
	}
	defer func() {
		if err := w.Close(); err != nil {
			b.Fatalf("Close seed writer: %v", err)
		}
	}()

	const numAssets = 10000
	formats := []string{"png", "jpeg", "raw", "heic"}
	picks := []string{"pick", "none", "reject"}
	baseYears := []int{2023, 2024, 2025, 2026}

	if err := w.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		root, err := q.CreateRoot(txCtx, sqlcgen.CreateRootParams{
			AbsPath:   "/Volumes/Photos/Bench",
			Label:     "Bench",
			CreatedAt: 1000,
		})
		if err != nil {
			return err
		}
		rootID = root.ID

		tag, err := q.CreateTag(txCtx, "京都")
		if err != nil {
			return err
		}
		tagID = tag.ID

		stmtUpdate, err := conn.PrepareContext(
			txCtx,
			`UPDATE assets SET title = ?, caption = ?, alt = ?, tags_text = ?, rating = ?, pick_status = ? WHERE id = ?`,
		)
		if err != nil {
			return err
		}
		defer func() { _ = stmtUpdate.Close() }()

		stmtTag, err := conn.PrepareContext(txCtx, `INSERT INTO asset_tags (asset_id, tag_id) VALUES (?, ?)`)
		if err != nil {
			return err
		}
		defer func() { _ = stmtTag.Close() }()

		for i := range numAssets {
			fmtTag := formats[i%len(formats)]
			year := baseYears[(i/4)%len(baseYears)]
			captured := time.Date(year, time.Month((i%12)+1), (i%28)+1, 10, 0, 0, 0, time.UTC).UnixNano()
			a, err := q.InsertAsset(txCtx, sqlcgen.InsertAssetParams{
				Uuid:        fmt.Sprintf("01950000-0000-7000-8000-%012d", i+1),
				RootID:      rootID,
				RelPath:     fmt.Sprintf("dir%02d/IMG_%05d.%s", i%20, i, fmtTag),
				Filename:    fmt.Sprintf("IMG_%05d.%s", i, fmtTag),
				Format:      fmtTag,
				Mime:        "image/" + fmtTag,
				SizeBytes:   2048000,
				MtimeNs:     captured,
				Xxhash:      fmt.Sprintf("%016x", i+1),
				Width:       4000,
				Height:      3000,
				Orientation: 1,
				Thumbhash:   "dGh1bWJoYXNo",
				CapturedAt:  sql.NullInt64{Int64: captured, Valid: true},
				CreatedAt:   1000 + int64(i),
				UpdatedAt:   1000 + int64(i),
			})
			if err != nil {
				return err
			}

			title := fmt.Sprintf("城市记录 %d", i)
			caption := "日常摄影归档"
			alt := "街头光线"
			tagsText := ""
			if i%50 == 0 {
				title = fmt.Sprintf("京都冬日街拍 %d", i)
				caption = "鸭川散步胶片色彩"
				tagsText = "京都"
				if _, err := stmtTag.ExecContext(txCtx, a.ID, tagID); err != nil {
					return err
				}
			}
			if _, err := stmtUpdate.ExecContext(
				txCtx,
				title,
				caption,
				alt,
				tagsText,
				int64(i%6),
				picks[i%len(picks)],
				a.ID,
			); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		b.Fatalf("seedSearchBenchmarkDB: %v", err)
	}
	return dbPath, rootID, tagID
}

func BenchmarkSQLite_SearchAndFacets(b *testing.B) {
	dbPath, rootID, tagID := seedSearchBenchmarkDB(b)
	ctx := context.Background()

	r, err := store.OpenReader(ctx, dbPath)
	if err != nil {
		b.Fatalf("OpenReader: %v", err)
	}
	defer func() { _ = r.Close() }()

	b.Run("FTS5_CJK3", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			rows, err := r.QueryGridAssets(ctx, store.AssetFilter{Query: "冬日街", Location: time.UTC})
			if err != nil || len(rows) == 0 {
				b.Fatalf("FTS5_CJK3: len=%d err=%v", len(rows), err)
			}
		}
	})

	b.Run("LIKE_CJK2", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			rows, err := r.QueryGridAssets(ctx, store.AssetFilter{Query: "京都", Location: time.UTC})
			if err != nil || len(rows) == 0 {
				b.Fatalf("LIKE_CJK2: len=%d err=%v", len(rows), err)
			}
		}
	})

	b.Run("MixedCJKAndFacets", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			rows, err := r.QueryGridAssets(ctx, store.AssetFilter{
				Query:        "京都 冬日街",
				RootID:       rootID,
				Formats:      []string{"png", "jpeg"},
				MinRating:    2,
				PickStatuses: []string{"pick", "none"},
				TagIDs:       []int64{tagID},
				CaptureYear:  2025,
				Location:     time.UTC,
			})
			if err != nil || len(rows) == 0 {
				b.Fatalf("MixedCJKAndFacets: len=%d err=%v", len(rows), err)
			}
		}
	})

	b.Run("ListFacetOptions", func(b *testing.B) {
		b.ReportAllocs()
		for b.Loop() {
			opts, err := r.ListFacetOptions(ctx, time.UTC)
			if err != nil || len(opts.Formats) == 0 || len(opts.Years) == 0 {
				b.Fatalf("ListFacetOptions: %+v err=%v", opts, err)
			}
		}
	})
}
