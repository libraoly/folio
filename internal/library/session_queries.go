package library

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"time"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

// ErrAssetNotFound indicates that an asset does not exist, does not match the
// requested revision, is offline, or has an invalid relative path.
var ErrAssetNotFound = errors.New("asset not found")

// CatalogSnapshot captures the current root list with counts, tags, facets, and library totals.
type CatalogSnapshot struct {
	Roots        []sqlcgen.ListRootsWithCountsRow
	Tags         []sqlcgen.ListTagsWithCountsRow
	Collections  []CollectionMeta
	Formats      []store.FormatFacet
	Years        []store.YearFacet
	TotalOnline  int64
	TotalMissing int64
}

func (s *Session) readStore() *store.Store {
	if s.ReadStore != nil {
		return s.ReadStore
	}
	return s.Store
}

// ThumbSource pairs an online asset's minimal identity and cache fields with its
// resolved absolute source file path.
type ThumbSource struct {
	AssetID     int64
	UUID        string
	Rev         int64
	RootID      int64
	Format      string
	SizeBytes   int64
	Width       int
	Height      int
	Orientation int
	ColorSpace  string
	Thumbhash   string
	SourcePath  string
}

// CatalogSnapshot returns root counts, tags, facet options, and aggregate online/missing counts for the session.
func (s *Session) CatalogSnapshot(ctx context.Context) (CatalogSnapshot, error) {
	if err := s.AcquireJob(); err != nil {
		return CatalogSnapshot{}, err
	}
	defer s.ReleaseJob()

	roots, err := s.readQueries().ListRootsWithCounts(ctx)
	if err != nil {
		return CatalogSnapshot{}, fmt.Errorf("list roots: %w", err)
	}
	tags, err := s.readQueries().ListTagsWithCounts(ctx)
	if err != nil {
		return CatalogSnapshot{}, fmt.Errorf("list tags: %w", err)
	}
	collections, err := listCollectionsWithMeta(ctx, s.readQueries())
	if err != nil {
		return CatalogSnapshot{}, err
	}
	facets, err := s.readStore().ListFacetOptions(ctx, time.Local)
	if err != nil {
		return CatalogSnapshot{}, fmt.Errorf("list facet options: %w", err)
	}
	var totalOnline, totalMissing int64
	for _, r := range roots {
		totalOnline += r.OnlineCount
		totalMissing += r.MissingCount
	}
	return CatalogSnapshot{
		Roots:        roots,
		Tags:         tags,
		Collections:  collections,
		Formats:      facets.Formats,
		Years:        facets.Years,
		TotalOnline:  totalOnline,
		TotalMissing: totalMissing,
	}, nil
}

// QueryAssets returns narrow grid-projection rows matching filter ordered by captured_at DESC, id DESC.
func (s *Session) QueryAssets(ctx context.Context, filter store.AssetFilter) ([]sqlcgen.ListGridAssetsRow, error) {
	if err := s.AcquireJob(); err != nil {
		return nil, err
	}
	defer s.ReleaseJob()

	rows, err := s.readStore().QueryGridAssets(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("query assets: %w", err)
	}
	return rows, nil
}

// ResolveThumbSource resolves an online asset and its source file path for the
// given UUID and revision. Callers must already hold AcquireThumbServeJob.
func (s *Session) ResolveThumbSource(ctx context.Context, assetUUID string, rev int64) (ThumbSource, error) {
	row, err := s.readQueries().GetThumbSourceByUUID(ctx, assetUUID)
	if err != nil {
		if store.IsNotFound(err) {
			return ThumbSource{}, ErrAssetNotFound
		}
		return ThumbSource{}, fmt.Errorf("lookup asset %s: %w", assetUUID, err)
	}
	if row.Rev != rev || row.Status != "online" {
		return ThumbSource{}, ErrAssetNotFound
	}
	if row.RootStatus != "online" {
		return ThumbSource{}, ErrRootUnavailable
	}

	relNative := filepath.FromSlash(row.RelPath)
	if !filepath.IsLocal(relNative) || relNative == "." {
		return ThumbSource{}, ErrAssetNotFound
	}

	return ThumbSource{
		AssetID:     row.ID,
		UUID:        row.Uuid,
		Rev:         row.Rev,
		RootID:      row.RootID,
		Format:      row.Format,
		SizeBytes:   row.SizeBytes,
		Width:       int(row.Width),
		Height:      int(row.Height),
		Orientation: int(row.Orientation),
		ColorSpace:  row.ColorSpace.String,
		Thumbhash:   row.Thumbhash,
		SourcePath:  filepath.Join(row.RootAbsPath, relNative),
	}, nil
}
