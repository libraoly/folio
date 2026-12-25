package store

import (
	"context"
	"database/sql"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"folio/internal/store/sqlcgen"
)

const (
	maxSearchTerms = 32
	minFTSRunes    = 3
	minNanoYear    = 1678
	maxNanoYear    = 2261
	maxYearCTESpan = 100
)

// AssetFilter specifies search terms and multi-facet constraints for querying grid assets.
type AssetFilter struct {
	Query        string
	RootID       int64
	CollectionID int64
	Status       string
	Formats      []string
	MinRating    int64
	PickStatuses []string
	TagIDs       []int64
	CaptureYear  int
	Location     *time.Location
}

// FormatFacet represents an indexed asset format and its count in the library.
type FormatFacet struct {
	Format string
	Count  int64
}

// YearFacet represents a capture year and its asset count in the library.
type YearFacet struct {
	Year  int
	Count int64
}

// FacetOptions holds available facet values and counts for the active library.
type FacetOptions struct {
	Formats []FormatFacet
	Years   []YearFacet
}

// ParseSearchTerms splits raw search text on whitespace (including CJK ideographic
// spaces), deduplicates terms while preserving order, caps at 32 terms, and
// partitions terms into >= 3 rune FTS5 trigram terms and 1..2 rune LIKE terms.
func ParseSearchTerms(raw string) (ftsTerms []string, shortTerms []string) {
	cleaned := strings.ReplaceAll(raw, "\x00", " ")
	fields := strings.Fields(cleaned)
	if len(fields) == 0 {
		return nil, nil
	}

	seen := make(map[string]struct{}, min(len(fields), maxSearchTerms))
	count := 0
	for _, term := range fields {
		if _, dup := seen[term]; dup {
			continue
		}
		seen[term] = struct{}{}
		if utf8.RuneCountInString(term) >= minFTSRunes {
			ftsTerms = append(ftsTerms, term)
		} else {
			shortTerms = append(shortTerms, term)
		}
		count++
		if count >= maxSearchTerms {
			break
		}
	}
	return ftsTerms, shortTerms
}

// BuildFTS5MatchExpr quotes each search term as an FTS5 trigram phrase literal
// and joins terms with spaces (implicit FTS5 AND) so operators and punctuation
// cannot trigger FTS5 syntax errors.
func BuildFTS5MatchExpr(terms []string) string {
	if len(terms) == 0 {
		return ""
	}
	quoted := make([]string, 0, len(terms))
	for _, term := range terms {
		escaped := strings.ReplaceAll(term, `"`, `""`)
		quoted = append(quoted, `"`+escaped+`"`)
	}
	return strings.Join(quoted, " ")
}

var likePatternReplacer = strings.NewReplacer(
	`\`, `\\`,
	`%`, `\%`,
	`_`, `\_`,
)

// EscapeLikePattern escapes LIKE wildcards (\, %, _) using '\' as the escape
// character and wraps term in %...% for substring matching.
func EscapeLikePattern(term string) string {
	return "%" + likePatternReplacer.Replace(term) + "%"
}

// BuildAssetQuerySQL constructs a parameterized SQL query over assets (and
// fts_assets when >= 3 rune search terms are present) returning narrow grid rows
// ordered by captured_at DESC, id DESC.
func BuildAssetQuerySQL(filter AssetFilter) (query string, args []any, empty bool) {
	ftsTerms, shortTerms := ParseSearchTerms(filter.Query)
	assetStatus, invalidStatus := normalizeAssetStatus(filter.Status)
	if invalidStatus {
		return "", nil, true
	}
	formats := normalizeFormats(filter.Formats)
	pickStatuses, invalidPickOnly := normalizePickStatuses(filter.PickStatuses)
	if invalidPickOnly {
		return "", nil, true
	}
	tagIDs := normalizePositiveIDs(filter.TagIDs)

	minRating := filter.MinRating
	if minRating < 0 {
		minRating = 0
	} else if minRating > 5 {
		minRating = 5
	}

	var startNS, endNS int64
	hasYear := filter.CaptureYear > 0
	if hasYear {
		if filter.CaptureYear < minNanoYear || filter.CaptureYear > maxNanoYear {
			return "", nil, true
		}
		loc := filter.Location
		if loc == nil {
			loc = time.Local
		}
		startNS = time.Date(filter.CaptureYear, time.January, 1, 0, 0, 0, 0, loc).UnixNano()
		endNS = time.Date(filter.CaptureYear+1, time.January, 1, 0, 0, 0, 0, loc).UnixNano()
	}

	var b strings.Builder
	b.WriteString(`SELECT
    a.id,
    a.uuid,
    a.rev,
    a.root_id,
    a.rel_path,
    a.filename,
    a.status,
    a.format,
    a.width,
    a.height,
    a.thumbhash,
    a.rating,
    a.pick_status,
    a.captured_at
FROM assets a`)

	if filter.CollectionID > 0 {
		b.WriteString("\nJOIN collection_items ci ON ci.asset_id = a.id AND ci.collection_id = ?")
		args = append(args, filter.CollectionID)
	}

	if len(ftsTerms) > 0 {
		b.WriteString("\nJOIN fts_assets ON fts_assets.rowid = a.id")
	}

	var clauses []string
	if len(ftsTerms) > 0 {
		clauses = append(clauses, "fts_assets MATCH ?")
		args = append(args, BuildFTS5MatchExpr(ftsTerms))
	}

	for _, term := range shortTerms {
		pattern := EscapeLikePattern(term)
		clauses = append(clauses, `(a.filename LIKE ? ESCAPE '\' OR a.title LIKE ? ESCAPE '\' OR a.caption LIKE ? ESCAPE '\' OR a.alt LIKE ? ESCAPE '\' OR a.tags_text LIKE ? ESCAPE '\')`)
		args = append(args, pattern, pattern, pattern, pattern, pattern)
	}

	if filter.RootID > 0 {
		clauses = append(clauses, "a.root_id = ?")
		args = append(args, filter.RootID)
	}

	if assetStatus != "" {
		clauses = append(clauses, "a.status = ?")
		args = append(args, assetStatus)
	}

	switch len(formats) {
	case 1:
		clauses = append(clauses, "a.format = ?")
		args = append(args, formats[0])
	default:
		if len(formats) > 1 {
			clauses = append(clauses, "a.format IN ("+placeholders(len(formats))+")")
			for _, f := range formats {
				args = append(args, f)
			}
		}
	}

	if minRating > 0 {
		clauses = append(clauses, "a.rating >= ?")
		args = append(args, minRating)
	}

	switch len(pickStatuses) {
	case 1:
		clauses = append(clauses, "a.pick_status = ?")
		args = append(args, pickStatuses[0])
	case 2:
		clauses = append(clauses, "a.pick_status IN (?, ?)")
		args = append(args, pickStatuses[0], pickStatuses[1])
	}

	for _, tagID := range tagIDs {
		clauses = append(clauses, "a.id IN (SELECT asset_id FROM asset_tags WHERE tag_id = ?)")
		args = append(args, tagID)
	}

	if hasYear {
		clauses = append(clauses, "a.captured_at >= ? AND a.captured_at < ?")
		args = append(args, startNS, endNS)
	}

	if len(clauses) > 0 {
		b.WriteString("\nWHERE ")
		b.WriteString(strings.Join(clauses, "\n  AND "))
	}

	if filter.CollectionID > 0 {
		b.WriteString("\nORDER BY ci.position ASC, ci.added_at ASC, a.id ASC")
	} else {
		b.WriteString("\nORDER BY a.captured_at DESC, a.id DESC")
	}
	return b.String(), args, false
}

// QueryGridAssets executes the parameterized search and multi-facet query and
// returns narrow grid rows ordered by captured_at DESC, id DESC.
func (s *Store) QueryGridAssets(ctx context.Context, filter AssetFilter) ([]sqlcgen.ListGridAssetsRow, error) {
	query, args, empty := BuildAssetQuerySQL(filter)
	if empty {
		return []sqlcgen.ListGridAssetsRow{}, nil
	}

	// #nosec G201 -- dynamic query uses static SQL clauses and bound ? placeholders only.
	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("query grid assets: %w", err)
	}
	defer func() {
		_ = rows.Close()
	}()

	items := make([]sqlcgen.ListGridAssetsRow, 0, 256)
	for rows.Next() {
		var row sqlcgen.ListGridAssetsRow
		if scanErr := rows.Scan(
			&row.ID,
			&row.Uuid,
			&row.Rev,
			&row.RootID,
			&row.RelPath,
			&row.Filename,
			&row.Status,
			&row.Format,
			&row.Width,
			&row.Height,
			&row.Thumbhash,
			&row.Rating,
			&row.PickStatus,
			&row.CapturedAt,
		); scanErr != nil {
			return nil, fmt.Errorf("scan grid asset: %w", scanErr)
		}
		items = append(items, row)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate grid assets: %w", err)
	}
	if err := rows.Close(); err != nil {
		return nil, fmt.Errorf("close grid assets: %w", err)
	}
	return items, nil
}

// ListFacetOptions returns available format and capture-year facets with asset counts.
func (s *Store) ListFacetOptions(ctx context.Context, loc *time.Location) (FacetOptions, error) {
	if loc == nil {
		loc = time.Local
	}

	formats, err := s.listFormatFacets(ctx)
	if err != nil {
		return FacetOptions{}, err
	}

	years, err := s.listYearFacets(ctx, loc)
	if err != nil {
		return FacetOptions{}, err
	}

	return FacetOptions{
		Formats: formats,
		Years:   years,
	}, nil
}

func (s *Store) listFormatFacets(ctx context.Context) ([]FormatFacet, error) {
	rows, err := s.db.QueryContext(
		ctx,
		`SELECT format, COUNT(*) AS cnt FROM assets GROUP BY format ORDER BY cnt DESC, format ASC`,
	)
	if err != nil {
		return nil, fmt.Errorf("list format facets: %w", err)
	}
	defer func() {
		_ = rows.Close()
	}()

	out := []FormatFacet{}
	for rows.Next() {
		var item FormatFacet
		if scanErr := rows.Scan(&item.Format, &item.Count); scanErr != nil {
			return nil, fmt.Errorf("scan format facet: %w", scanErr)
		}
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate format facets: %w", err)
	}
	if err := rows.Close(); err != nil {
		return nil, fmt.Errorf("close format facets: %w", err)
	}
	return out, nil
}

func (s *Store) listYearFacets(ctx context.Context, loc *time.Location) ([]YearFacet, error) {
	var minNS, maxNS sql.NullInt64
	if err := s.db.QueryRowContext(
		ctx,
		`SELECT MIN(captured_at), MAX(captured_at) FROM assets WHERE captured_at IS NOT NULL`,
	).Scan(&minNS, &maxNS); err != nil {
		return nil, fmt.Errorf("query capture year bounds: %w", err)
	}
	if !minNS.Valid || !maxNS.Valid {
		return []YearFacet{}, nil
	}

	minYear := time.Unix(0, minNS.Int64).In(loc).Year()
	maxYear := time.Unix(0, maxNS.Int64).In(loc).Year()
	if maxYear >= minYear && maxYear-minYear <= maxYearCTESpan && minYear >= minNanoYear && maxYear <= maxNanoYear {
		return s.listYearFacetsCTE(ctx, loc, minYear, maxYear)
	}
	return s.listYearFacetsScan(ctx, loc)
}

func (s *Store) listYearFacetsCTE(ctx context.Context, loc *time.Location, minYear, maxYear int) ([]YearFacet, error) {
	span := maxYear - minYear + 1
	tuples := make([]string, 0, span)
	args := make([]any, 0, span*3)
	for year := minYear; year <= maxYear; year++ {
		startNS := time.Date(year, time.January, 1, 0, 0, 0, 0, loc).UnixNano()
		endNS := time.Date(year+1, time.January, 1, 0, 0, 0, 0, loc).UnixNano()
		tuples = append(tuples, "(?, ?, ?)")
		args = append(args, year, startNS, endNS)
	}

	// #nosec G201 -- tuples contains only "(?, ?, ?)" placeholders; all bounds are bound arguments.
	query := fmt.Sprintf(`WITH year_bounds(year, start_ns, end_ns) AS (VALUES %s)
SELECT yb.year, COUNT(a.id) AS cnt
FROM year_bounds yb
JOIN assets a ON a.captured_at >= yb.start_ns AND a.captured_at < yb.end_ns
GROUP BY yb.year
ORDER BY yb.year DESC`, strings.Join(tuples, ", "))

	rows, err := s.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("list year facets cte: %w", err)
	}
	defer func() {
		_ = rows.Close()
	}()

	out := []YearFacet{}
	for rows.Next() {
		var item YearFacet
		if scanErr := rows.Scan(&item.Year, &item.Count); scanErr != nil {
			return nil, fmt.Errorf("scan year facet cte: %w", scanErr)
		}
		out = append(out, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate year facets cte: %w", err)
	}
	if err := rows.Close(); err != nil {
		return nil, fmt.Errorf("close year facets cte: %w", err)
	}
	return out, nil
}

func (s *Store) listYearFacetsScan(ctx context.Context, loc *time.Location) ([]YearFacet, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT captured_at FROM assets WHERE captured_at IS NOT NULL`)
	if err != nil {
		return nil, fmt.Errorf("list year facets scan: %w", err)
	}
	defer func() {
		_ = rows.Close()
	}()

	counts := make(map[int]int64)
	for rows.Next() {
		var ns int64
		if scanErr := rows.Scan(&ns); scanErr != nil {
			return nil, fmt.Errorf("scan captured_at: %w", scanErr)
		}
		year := time.Unix(0, ns).In(loc).Year()
		counts[year]++
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate captured_at: %w", err)
	}
	if err := rows.Close(); err != nil {
		return nil, fmt.Errorf("close captured_at: %w", err)
	}

	out := make([]YearFacet, 0, len(counts))
	for year, count := range counts {
		out = append(out, YearFacet{Year: year, Count: count})
	}
	slices.SortFunc(out, func(a, b YearFacet) int {
		return b.Year - a.Year
	})
	return out, nil
}

func normalizeAssetStatus(raw string) (string, bool) {
	norm := strings.ToLower(strings.TrimSpace(raw))
	switch norm {
	case "":
		return "", false
	case "online", "missing":
		return norm, false
	default:
		return "", true
	}
}

func normalizeFormats(raw []string) []string {
	if len(raw) == 0 {
		return nil
	}
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, f := range raw {
		norm := strings.ToLower(strings.TrimSpace(f))
		if norm == "" {
			continue
		}
		if _, dup := seen[norm]; dup {
			continue
		}
		seen[norm] = struct{}{}
		out = append(out, norm)
	}
	return out
}

func normalizePickStatuses(raw []string) (out []string, invalidOnly bool) {
	if len(raw) == 0 {
		return nil, false
	}
	seen := make(map[string]struct{}, 3)
	sawNonEmpty := false
	for _, p := range raw {
		norm := strings.ToLower(strings.TrimSpace(p))
		if norm == "" {
			continue
		}
		sawNonEmpty = true
		switch norm {
		case "pick", "none", "reject":
			if _, dup := seen[norm]; !dup {
				seen[norm] = struct{}{}
				out = append(out, norm)
			}
		}
	}
	if sawNonEmpty && len(out) == 0 {
		return nil, true
	}
	return out, false
}

func normalizePositiveIDs(raw []int64) []int64 {
	if len(raw) == 0 {
		return nil
	}
	seen := make(map[int64]struct{}, len(raw))
	out := make([]int64, 0, len(raw))
	for _, id := range raw {
		if id <= 0 {
			continue
		}
		if _, dup := seen[id]; dup {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	return out
}

func placeholders(n int) string {
	if n <= 0 {
		return ""
	}
	return strings.Repeat("?, ", n-1) + "?"
}

// ExportAssetRow holds the read-only metadata needed to plan and run an export item.
type ExportAssetRow struct {
	ID                  int64
	UUID                string
	RootID              int64
	RelPath             string
	Filename            string
	Status              string
	Title               string
	Width               int64
	Height              int64
	CapturedAt          sql.NullInt64
	RootAbsPath         string
	RootStatus          string
	ExifMake            sql.NullString
	ExifModel           sql.NullString
	ExifLensModel       sql.NullString
	ExifFocalLengthMM   sql.NullFloat64
	ExifFocalLength35MM sql.NullInt64
	ExifAperture        sql.NullFloat64
	ExifShutterSpeed    sql.NullString
	ExifISO             sql.NullInt64
	ExifExposureBias    sql.NullFloat64
	ExifCapturedAt      sql.NullInt64
	OvMake              sql.NullString
	OvModel             sql.NullString
	OvLensModel         sql.NullString
	OvFocalLengthMM     sql.NullFloat64
	OvFocalLength35MM   sql.NullInt64
	OvAperture          sql.NullFloat64
	OvShutterSpeed      sql.NullString
	OvISO               sql.NullInt64
	OvExposureBias      sql.NullFloat64
	OvCapturedAt        sql.NullInt64
	OvClearedFields     sql.NullString
}

// ListExportAssetsByIDs returns export asset rows matching ids in the caller's
// deduplicated ID order.
func (s *Store) ListExportAssetsByIDs(ctx context.Context, ids []int64) ([]ExportAssetRow, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	uniqueIDs := normalizePositiveIDs(ids)
	if len(uniqueIDs) == 0 {
		return nil, nil
	}

	const chunkSize = 500
	byID := make(map[int64]ExportAssetRow, len(uniqueIDs))
	for start := 0; start < len(uniqueIDs); start += chunkSize {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		end := min(len(uniqueIDs), start+chunkSize)
		chunk := uniqueIDs[start:end]

		args := make([]any, len(chunk))
		for i, id := range chunk {
			args[i] = id
		}
		// #nosec G202 -- placeholders() emits only ?, ? parameter markers.
		q := `SELECT
    a.id,
    a.uuid,
    a.root_id,
    a.rel_path,
    a.filename,
    a.status,
    a.title,
    a.width,
    a.height,
    a.captured_at,
    r.abs_path,
    r.status,
    e.make,
    e.model,
    e.lens_model,
    e.focal_length_mm,
    e.focal_length_35mm,
    e.aperture,
    e.shutter_speed,
    e.iso,
    e.exposure_bias,
    e.captured_at,
    o.make,
    o.model,
    o.lens_model,
    o.focal_length_mm,
    o.focal_length_35mm,
    o.aperture,
    o.shutter_speed,
    o.iso,
    o.exposure_bias,
    o.captured_at,
    o.cleared_fields
FROM assets a
JOIN roots r ON r.id = a.root_id
LEFT JOIN asset_exif e ON e.asset_id = a.id
LEFT JOIN asset_exif_overrides o ON o.asset_id = a.id
WHERE a.id IN (` + placeholders(len(chunk)) + `)`

		rows, err := s.db.QueryContext(ctx, q, args...)
		if err != nil {
			return nil, fmt.Errorf("list export assets by ids: %w", err)
		}
		for rows.Next() {
			var r ExportAssetRow
			if scanErr := rows.Scan(
				&r.ID,
				&r.UUID,
				&r.RootID,
				&r.RelPath,
				&r.Filename,
				&r.Status,
				&r.Title,
				&r.Width,
				&r.Height,
				&r.CapturedAt,
				&r.RootAbsPath,
				&r.RootStatus,
				&r.ExifMake,
				&r.ExifModel,
				&r.ExifLensModel,
				&r.ExifFocalLengthMM,
				&r.ExifFocalLength35MM,
				&r.ExifAperture,
				&r.ExifShutterSpeed,
				&r.ExifISO,
				&r.ExifExposureBias,
				&r.ExifCapturedAt,
				&r.OvMake,
				&r.OvModel,
				&r.OvLensModel,
				&r.OvFocalLengthMM,
				&r.OvFocalLength35MM,
				&r.OvAperture,
				&r.OvShutterSpeed,
				&r.OvISO,
				&r.OvExposureBias,
				&r.OvCapturedAt,
				&r.OvClearedFields,
			); scanErr != nil {
				_ = rows.Close()
				return nil, fmt.Errorf("scan export asset: %w", scanErr)
			}
			byID[r.ID] = r
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return nil, fmt.Errorf("iterate export assets: %w", err)
		}
		if err := rows.Close(); err != nil {
			return nil, fmt.Errorf("close export assets: %w", err)
		}
	}

	out := make([]ExportAssetRow, 0, len(byID))
	for _, id := range uniqueIDs {
		if row, ok := byID[id]; ok {
			out = append(out, row)
		}
	}
	return out, nil
}

// CollectionHasNonJPEGOnlineAsset reports whether collectionID contains at least one
// online asset whose format is not JPEG.
func (s *Store) CollectionHasNonJPEGOnlineAsset(ctx context.Context, collectionID int64) (bool, error) {
	if err := ctx.Err(); err != nil {
		return false, err
	}
	var exists int
	err := s.db.QueryRowContext(ctx, `
SELECT EXISTS(
    SELECT 1
    FROM collection_items ci
    JOIN assets a ON a.id = ci.asset_id
    JOIN roots r ON r.id = a.root_id
    WHERE ci.collection_id = ? AND a.status = 'online' AND r.status = 'online' AND LOWER(a.format) <> 'jpeg'
)`, collectionID).Scan(&exists)
	if err != nil {
		return false, fmt.Errorf("check non-jpeg collection assets: %w", err)
	}
	return exists != 0, nil
}
