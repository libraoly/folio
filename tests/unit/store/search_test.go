package store_test

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

type seededSearchCatalog struct {
	writer   *store.Store
	reader   *store.Store
	root1ID  int64
	root2ID  int64
	tagKyoto int64
	tagFilm  int64
	tagNight int64
	ids      map[string]int64
}

func seedSearchCatalog(t *testing.T) *seededSearchCatalog {
	t.Helper()
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "search.db")

	w, err := store.OpenWriter(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenWriter: %v", err)
	}
	t.Cleanup(func() { _ = w.Close() })

	r, err := store.OpenReader(ctx, dbPath)
	if err != nil {
		t.Fatalf("OpenReader: %v", err)
	}
	t.Cleanup(func() { _ = r.Close() })

	cat := &seededSearchCatalog{
		writer: w,
		reader: r,
		ids:    make(map[string]int64),
	}

	shanghai := time.FixedZone("CST", 8*3600)

	type seedAsset struct {
		key        string
		rootIdx    int
		filename   string
		format     string
		title      string
		caption    string
		alt        string
		tags       []string
		rating     int64
		pickStatus string
		capturedAt sql.NullInt64
	}

	assets := []seedAsset{
		{
			key:        "kyoto_winter",
			rootIdx:    1,
			filename:   "Kyoto_Winter_01.PNG",
			format:     "png",
			title:      "京都冬日街拍",
			caption:    "鸭川清晨散步",
			alt:        "Leica M11 胶片质感",
			tags:       []string{"京都", "胶片"},
			rating:     5,
			pickStatus: "pick",
			capturedAt: sql.NullInt64{Int64: time.Date(2025, 1, 15, 9, 0, 0, 0, time.UTC).UnixNano(), Valid: true},
		},
		{
			key:        "tokyo_night",
			rootIdx:    1,
			filename:   "Tokyo_Shinjuku_100%.JPG",
			format:     "jpeg",
			title:      "新宿夜色",
			caption:    `100% crop with "OR" test_value \ slash`,
			alt:        "Neon reflection on wet asphalt",
			tags:       []string{"夜景", "京都"},
			rating:     4,
			pickStatus: "none",
			// 2024-12-31 20:00 UTC = 2025-01-01 04:00 CST (+8)
			capturedAt: sql.NullInt64{Int64: time.Date(2024, 12, 31, 20, 0, 0, 0, time.UTC).UnixNano(), Valid: true},
		},
		{
			key:        "raw_portrait",
			rootIdx:    2,
			filename:   "DSC_富士人像.RAF",
			format:     "raw",
			title:      "Studio Portrait",
			caption:    "OR NOT AND NEAR - * (test):^",
			alt:        "胶片人像底片扫描",
			tags:       []string{"胶片"},
			rating:     3,
			pickStatus: "reject",
			capturedAt: sql.NullInt64{Int64: time.Date(2023, 6, 1, 12, 0, 0, 0, shanghai).UnixNano(), Valid: true},
		},
		{
			key:        "heic_null_date",
			rootIdx:    2,
			filename:   "IMG_京郊.HEIC",
			format:     "heic",
			title:      "",
			caption:    "",
			alt:        "清晨山雾",
			tags:       nil,
			rating:     1,
			pickStatus: "none",
			capturedAt: sql.NullInt64{},
		},
	}

	err = w.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		r1, err := q.CreateRoot(txCtx, sqlcgen.CreateRootParams{AbsPath: "/tmp/root1", Label: "Finals", CreatedAt: 100})
		if err != nil {
			return err
		}
		r2, err := q.CreateRoot(txCtx, sqlcgen.CreateRootParams{AbsPath: "/tmp/root2", Label: "Archive", CreatedAt: 100})
		if err != nil {
			return err
		}
		cat.root1ID = r1.ID
		cat.root2ID = r2.ID

		t1, err := q.CreateTag(txCtx, "京都")
		if err != nil {
			return err
		}
		t2, err := q.CreateTag(txCtx, "胶片")
		if err != nil {
			return err
		}
		t3, err := q.CreateTag(txCtx, "夜景")
		if err != nil {
			return err
		}
		cat.tagKyoto = t1.ID
		cat.tagFilm = t2.ID
		cat.tagNight = t3.ID
		tagIDByName := map[string]int64{"京都": t1.ID, "胶片": t2.ID, "夜景": t3.ID}

		for idx, item := range assets {
			rootID := cat.root1ID
			if item.rootIdx == 2 {
				rootID = cat.root2ID
			}
			a, err := q.InsertAsset(txCtx, sqlcgen.InsertAssetParams{
				Uuid:        fmt.Sprintf("01950000-0000-7000-8000-%012d", idx+1),
				RootID:      rootID,
				RelPath:     item.filename,
				Filename:    item.filename,
				Format:      item.format,
				Mime:        "image/" + item.format,
				SizeBytes:   1024,
				MtimeNs:     1000 + int64(idx),
				Xxhash:      fmt.Sprintf("%016x", idx+1),
				Width:       1200,
				Height:      800,
				Orientation: 1,
				Thumbhash:   "th",
				CapturedAt:  item.capturedAt,
				CreatedAt:   1000 + int64(idx),
				UpdatedAt:   1000 + int64(idx),
			})
			if err != nil {
				return err
			}
			cat.ids[item.key] = a.ID

			tagsText := strings.Join(item.tags, " ")
			if _, err := conn.ExecContext(
				txCtx,
				`UPDATE assets SET title = ?, caption = ?, alt = ?, tags_text = ?, rating = ?, pick_status = ? WHERE id = ?`,
				item.title, item.caption, item.alt, tagsText, item.rating, item.pickStatus, a.ID,
			); err != nil {
				return err
			}
			for _, tagName := range item.tags {
				if _, err := conn.ExecContext(
					txCtx,
					`INSERT INTO asset_tags (asset_id, tag_id) VALUES (?, ?)`,
					a.ID, tagIDByName[tagName],
				); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("seedSearchCatalog: %v", err)
	}

	return cat
}

func assertIDs(t *testing.T, rows []sqlcgen.ListGridAssetsRow, wantIDs ...int64) {
	t.Helper()
	got := make([]int64, len(rows))
	for i, r := range rows {
		got[i] = r.ID
	}
	if len(got) != len(wantIDs) {
		t.Fatalf("got IDs %v, want %v", got, wantIDs)
	}
	for i := range wantIDs {
		if got[i] != wantIDs[i] {
			t.Fatalf("got IDs %v, want %v", got, wantIDs)
		}
	}
}

func TestSearchTermsParsingAndEscaping(t *testing.T) {
	fts, short := store.ParseSearchTerms("  京都\u3000冬日街拍  leica\x00京 京都  ")
	if len(fts) != 2 || fts[0] != "冬日街拍" || fts[1] != "leica" {
		t.Fatalf("unexpected ftsTerms: %v", fts)
	}
	if len(short) != 2 || short[0] != "京都" || short[1] != "京" {
		t.Fatalf("unexpected shortTerms: %v", short)
	}

	expr := store.BuildFTS5MatchExpr([]string{`a"b`, `"""`, `OR`, `-foo*`})
	if expr != `"a""b" """""""" "OR" "-foo*"` {
		t.Fatalf("unexpected BuildFTS5MatchExpr: %q", expr)
	}

	if got := store.EscapeLikePattern(`100%_a\b`); got != `%100\%\_a\\b%` {
		t.Fatalf("unexpected EscapeLikePattern: %q", got)
	}
}

func TestQueryGridAssets_CJKSearchAndSpecialCharacters(t *testing.T) {
	ctx := context.Background()
	cat := seedSearchCatalog(t)

	// 1-rune CJK LIKE fallback matches across filename, title, and tags_text.
	rows, err := cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: "京", Location: time.UTC})
	if err != nil {
		t.Fatalf("1-rune query: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"], cat.ids["tokyo_night"], cat.ids["heic_null_date"])

	// 2-rune CJK LIKE fallback across tags_text and alt/title.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: "胶片", Location: time.UTC})
	if err != nil {
		t.Fatalf("2-rune query: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"], cat.ids["raw_portrait"])

	// 3+ rune CJK FTS5 trigram query across title.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: "冬日街", Location: time.UTC})
	if err != nil {
		t.Fatalf("3-rune CJK query: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"])

	// Longer CJK phrase FTS5 trigram query.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: "京都冬日街拍", Location: time.UTC})
	if err != nil {
		t.Fatalf("6-rune CJK query: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"])

	// Mixed <3 rune + >=3 rune terms separated by full-width space.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: "京都\u3000leica", Location: time.UTC})
	if err != nil {
		t.Fatalf("mixed CJK + ASCII query: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"])

	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: "M1 冬日街", Location: time.UTC})
	if err != nil {
		t.Fatalf("mixed 2-rune ASCII + 3-rune CJK query: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"])

	// ASCII case-insensitivity on both FTS5 (>=3) and LIKE (<3).
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: "NEON", Location: time.UTC})
	if err != nil {
		t.Fatalf("ASCII FTS5 case-insensitive: %v", err)
	}
	assertIDs(t, rows, cat.ids["tokyo_night"])

	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: "m1", Location: time.UTC})
	if err != nil {
		t.Fatalf("ASCII LIKE case-insensitive: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"])

	// Cross-column matching across filename, title, caption, alt, tags_text.
	for _, tc := range []struct {
		query string
		want  int64
	}{
		{"富士人", cat.ids["raw_portrait"]},  // filename
		{"鸭川清", cat.ids["kyoto_winter"]},  // caption
		{"山雾", cat.ids["heic_null_date"]}, // alt (<3)
		{"夜景", cat.ids["tokyo_night"]},    // tags_text (<3)
	} {
		rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: tc.query, Location: time.UTC})
		if err != nil {
			t.Fatalf("cross-column %q: %v", tc.query, err)
		}
		assertIDs(t, rows, tc.want)
	}

	// FTS5 special characters, operators, and LIKE wildcards must never error or act as wildcards.
	for _, special := range []string{
		`OR`, `AND`, `NOT`, `NEAR`, `-`, `*`, `"`, `a"b`, `"""`, `:`, `(`, `)`, `^`, `%`, `_`, `\`, "test\x00",
	} {
		if _, err := cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: special, Location: time.UTC}); err != nil {
			t.Fatalf("special query %q failed: %v", special, err)
		}
	}

	// Literal % and _ in LIKE fallback should match only rows actually containing % or _.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: "%", Location: time.UTC})
	if err != nil {
		t.Fatalf("literal %% query: %v", err)
	}
	assertIDs(t, rows, cat.ids["tokyo_night"])

	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Query: `"\`, Location: time.UTC})
	if err != nil {
		t.Fatalf("quote+backslash query: %v", err)
	}
	assertIDs(t, rows)
}

func TestQueryGridAssets_MultiFacetAndTimezoneYears(t *testing.T) {
	ctx := context.Background()
	cat := seedSearchCatalog(t)
	shanghai := time.FixedZone("CST", 8*3600)

	// Root folder facet.
	rows, err := cat.reader.QueryGridAssets(ctx, store.AssetFilter{RootID: cat.root2ID})
	if err != nil {
		t.Fatalf("RootID facet: %v", err)
	}
	assertIDs(t, rows, cat.ids["raw_portrait"], cat.ids["heic_null_date"])

	// Format facet (single + multi).
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Formats: []string{"PNG", "raw"}})
	if err != nil {
		t.Fatalf("Formats facet: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"], cat.ids["raw_portrait"])

	// MinRating threshold.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{MinRating: 4})
	if err != nil {
		t.Fatalf("MinRating facet: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"], cat.ids["tokyo_night"])

	// PickStatuses subset and full 3-value pass-through.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{PickStatuses: []string{"pick", "reject"}})
	if err != nil {
		t.Fatalf("PickStatuses facet: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"], cat.ids["raw_portrait"])

	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{PickStatuses: []string{"pick", "none", "reject"}})
	if err != nil {
		t.Fatalf("PickStatuses all 3: %v", err)
	}
	if len(rows) != 4 {
		t.Fatalf("expected all 4 assets when all 3 pick statuses selected, got %d", len(rows))
	}

	// Multi-tag AND semantics without duplicates.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{TagIDs: []int64{cat.tagKyoto, cat.tagFilm}})
	if err != nil {
		t.Fatalf("Multi-tag AND facet: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"])

	// Timezone-aware year boundary: tokyo_night is 2024-12-31 20:00 UTC / 2025-01-01 04:00 CST.
	rowsUTC, err := cat.reader.QueryGridAssets(ctx, store.AssetFilter{CaptureYear: 2024, Location: time.UTC})
	if err != nil {
		t.Fatalf("CaptureYear 2024 UTC: %v", err)
	}
	assertIDs(t, rowsUTC, cat.ids["tokyo_night"])

	rowsCST, err := cat.reader.QueryGridAssets(ctx, store.AssetFilter{CaptureYear: 2025, Location: shanghai})
	if err != nil {
		t.Fatalf("CaptureYear 2025 CST: %v", err)
	}
	assertIDs(t, rowsCST, cat.ids["kyoto_winter"], cat.ids["tokyo_night"])

	// Combined multi-facet + CJK search.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{
		Query:        "京都 胶片",
		RootID:       cat.root1ID,
		Formats:      []string{"png"},
		MinRating:    5,
		PickStatuses: []string{"pick"},
		TagIDs:       []int64{cat.tagKyoto, cat.tagFilm},
		CaptureYear:  2025,
		Location:     time.UTC,
	})
	if err != nil {
		t.Fatalf("Combined facets: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"])

	// Out-of-range year returns empty slice without SQL/int64 overflow.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{CaptureYear: 1500, Location: time.UTC})
	if err != nil {
		t.Fatalf("Out-of-range year: %v", err)
	}
	assertIDs(t, rows)
}

func TestListFacetOptions_AndQueryPlans(t *testing.T) {
	ctx := context.Background()
	cat := seedSearchCatalog(t)
	shanghai := time.FixedZone("CST", 8*3600)

	// Gap year 2024 omitted in CST; NULL captured_at omitted; counts exact.
	facetsCST, err := cat.reader.ListFacetOptions(ctx, shanghai)
	if err != nil {
		t.Fatalf("ListFacetOptions CST: %v", err)
	}
	if len(facetsCST.Formats) != 4 {
		t.Fatalf("expected 4 format facets, got %+v", facetsCST.Formats)
	}
	if len(facetsCST.Years) != 2 ||
		facetsCST.Years[0] != (store.YearFacet{Year: 2025, Count: 2}) ||
		facetsCST.Years[1] != (store.YearFacet{Year: 2023, Count: 1}) {
		t.Fatalf("unexpected CST year facets: %+v", facetsCST.Years)
	}

	facetsUTC, err := cat.reader.ListFacetOptions(ctx, time.UTC)
	if err != nil {
		t.Fatalf("ListFacetOptions UTC: %v", err)
	}
	if len(facetsUTC.Years) != 3 ||
		facetsUTC.Years[0] != (store.YearFacet{Year: 2025, Count: 1}) ||
		facetsUTC.Years[1] != (store.YearFacet{Year: 2024, Count: 1}) ||
		facetsUTC.Years[2] != (store.YearFacet{Year: 2023, Count: 1}) {
		t.Fatalf("unexpected UTC year facets: %+v", facetsUTC.Years)
	}

	// Span > 100 years triggers Go fallback cleanly.
	if _, err := cat.writer.DB().ExecContext(
		ctx,
		`UPDATE assets SET captured_at = ? WHERE id = ?`,
		time.Date(1850, 5, 1, 0, 0, 0, 0, time.UTC).UnixNano(),
		cat.ids["heic_null_date"],
	); err != nil {
		t.Fatalf("seed 1850 date: %v", err)
	}
	facetsWide, err := cat.reader.ListFacetOptions(ctx, time.UTC)
	if err != nil {
		t.Fatalf("ListFacetOptions wide span: %v", err)
	}
	if len(facetsWide.Years) != 4 || facetsWide.Years[3] != (store.YearFacet{Year: 1850, Count: 1}) {
		t.Fatalf("unexpected wide span year facets: %+v", facetsWide.Years)
	}

	// Verify EXPLAIN QUERY PLAN for hot queries.
	explain := func(name string, filter store.AssetFilter, requireSubstr string, forbidTempBTree bool) {
		t.Helper()
		query, args, empty := store.BuildAssetQuerySQL(filter)
		if empty {
			t.Fatalf("%s unexpectedly empty", name)
		}
		rows, err := cat.reader.DB().QueryContext(ctx, "EXPLAIN QUERY PLAN "+query, args...)
		if err != nil {
			t.Fatalf("%s explain: %v", name, err)
		}
		defer func() { _ = rows.Close() }()
		var details []string
		for rows.Next() {
			var id, parent, notused int
			var detail string
			if err := rows.Scan(&id, &parent, &notused, &detail); err != nil {
				t.Fatalf("%s scan plan: %v", name, err)
			}
			details = append(details, detail)
		}
		joined := strings.Join(details, " | ")
		if forbidTempBTree && strings.Contains(joined, "TEMP B-TREE") {
			t.Fatalf("%s triggered TEMP B-TREE: %s", name, joined)
		}
		if requireSubstr != "" && !strings.Contains(joined, requireSubstr) {
			t.Fatalf("%s expected plan containing %q, got %s", name, requireSubstr, joined)
		}
	}

	explain("Unfiltered", store.AssetFilter{}, "idx_assets_captured", true)
	explain("RootOnly", store.AssetFilter{RootID: cat.root1ID}, "idx_assets_root_captured", true)
	explain("YearOnly", store.AssetFilter{CaptureYear: 2025, Location: time.UTC}, "idx_assets_captured", true)
	explain("FTS5_CJK3", store.AssetFilter{Query: "冬日街"}, "fts_assets", false)
}

func TestQueryGridAssets_StatusFilterAndQueryPlan(t *testing.T) {
	ctx := context.Background()
	cat := seedSearchCatalog(t)

	// Mark one asset in root1 and one in root2 as missing so cross-folder missing filter can be verified.
	if _, err := cat.writer.DB().ExecContext(
		ctx,
		`UPDATE assets SET status = 'missing' WHERE id IN (?, ?)`,
		cat.ids["tokyo_night"],
		cat.ids["heic_null_date"],
	); err != nil {
		t.Fatalf("mark assets missing: %v", err)
	}

	rows, err := cat.reader.QueryGridAssets(ctx, store.AssetFilter{Status: "missing"})
	if err != nil {
		t.Fatalf("Status missing: %v", err)
	}
	assertIDs(t, rows, cat.ids["tokyo_night"], cat.ids["heic_null_date"])

	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Status: "online"})
	if err != nil {
		t.Fatalf("Status online: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"], cat.ids["raw_portrait"])

	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{
		Query:        "京",
		RootID:       cat.root2ID,
		Status:       "missing",
		Formats:      []string{"heic"},
		PickStatuses: []string{"none"},
		Location:     time.UTC,
	})
	if err != nil {
		t.Fatalf("Combined Status missing: %v", err)
	}
	assertIDs(t, rows, cat.ids["heic_null_date"])

	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{Status: "invalid"})
	if err != nil {
		t.Fatalf("Invalid status: %v", err)
	}
	assertIDs(t, rows)

	query, args, empty := store.BuildAssetQuerySQL(store.AssetFilter{RootID: cat.root1ID, Status: "missing"})
	if empty {
		t.Fatalf("Root+Status query unexpectedly empty")
	}
	planRows, err := cat.reader.DB().QueryContext(ctx, "EXPLAIN QUERY PLAN "+query, args...)
	if err != nil {
		t.Fatalf("Root+Status explain: %v", err)
	}
	defer func() { _ = planRows.Close() }()
	var details []string
	for planRows.Next() {
		var id, parent, notused int
		var detail string
		if err := planRows.Scan(&id, &parent, &notused, &detail); err != nil {
			t.Fatalf("Root+Status scan plan: %v", err)
		}
		details = append(details, detail)
	}
	joined := strings.Join(details, " | ")
	if strings.Contains(joined, "TEMP B-TREE") {
		t.Fatalf("Root+Status triggered TEMP B-TREE: %s", joined)
	}
	if !strings.Contains(joined, "idx_assets_root_status_captured") {
		t.Fatalf("expected idx_assets_root_status_captured in plan, got %s", joined)
	}
}

func TestQueryGridAssets_CollectionOrderingAndCombinedFilters(t *testing.T) {
	ctx := context.Background()
	cat := seedSearchCatalog(t)
	now := time.Now().UnixNano()

	col, err := cat.writer.Queries().CreateCollection(ctx, sqlcgen.CreateCollectionParams{
		Title:       "Kyoto Selection",
		Description: "Ordered picks",
		CreatedAt:   now,
		UpdatedAt:   now,
	})
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}

	// Insert in explicit manual order: raw_portrait (pos 0), heic_null_date (pos 1), kyoto_winter (pos 2).
	ordered := []int64{cat.ids["raw_portrait"], cat.ids["heic_null_date"], cat.ids["kyoto_winter"]}
	for idx, aid := range ordered {
		if _, execErr := cat.writer.DB().ExecContext(
			ctx,
			`INSERT INTO collection_items (collection_id, asset_id, position, added_at) VALUES (?, ?, ?, ?)`,
			col.ID,
			aid,
			idx,
			now+int64(idx),
		); execErr != nil {
			t.Fatalf("insert collection item %d: %v", aid, execErr)
		}
	}

	// Unfiltered collection preserves manual position order instead of captured_at DESC.
	rows, err := cat.reader.QueryGridAssets(ctx, store.AssetFilter{CollectionID: col.ID})
	if err != nil {
		t.Fatalf("QueryGridAssets collection: %v", err)
	}
	assertIDs(t, rows, ordered...)

	// Combined collection + 2-char CJK LIKE keeps collection manual order.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{
		CollectionID: col.ID,
		Query:        "胶片",
		Location:     time.UTC,
	})
	if err != nil {
		t.Fatalf("QueryGridAssets collection + CJK2: %v", err)
	}
	assertIDs(t, rows, cat.ids["raw_portrait"], cat.ids["kyoto_winter"])

	// Combined collection + FTS5 trigram search keeps collection manual order.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{
		CollectionID: col.ID,
		Query:        "冬日街",
		MinRating:    5,
		Location:     time.UTC,
	})
	if err != nil {
		t.Fatalf("QueryGridAssets collection + FTS5: %v", err)
	}
	assertIDs(t, rows, cat.ids["kyoto_winter"])

	// Empty / unknown collection yields zero rows.
	rows, err = cat.reader.QueryGridAssets(ctx, store.AssetFilter{CollectionID: col.ID + 999})
	if err != nil {
		t.Fatalf("QueryGridAssets unknown collection: %v", err)
	}
	assertIDs(t, rows)
}
