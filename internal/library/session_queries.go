package library

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

// ErrAssetNotFound indicates that an asset does not exist, does not match the
// requested revision, is offline, or has an invalid relative path.
var ErrAssetNotFound = errors.New("asset not found")

// CatalogSnapshot captures the current root list with counts and library totals.
type CatalogSnapshot struct {
	Roots        []sqlcgen.ListRootsWithCountsRow
	TotalOnline  int64
	TotalMissing int64
}

// ThumbSource pairs an online asset row with its resolved absolute file path.
type ThumbSource struct {
	Asset      sqlcgen.Asset
	SourcePath string
}

// CatalogSnapshot returns root counts and aggregate online/missing counts for the session.
func (s *Session) CatalogSnapshot(ctx context.Context) (CatalogSnapshot, error) {
	if err := s.AcquireJob(); err != nil {
		return CatalogSnapshot{}, err
	}
	defer s.ReleaseJob()

	q := s.Store.Queries()
	roots, err := q.ListRootsWithCounts(ctx)
	if err != nil {
		return CatalogSnapshot{}, fmt.Errorf("list roots: %w", err)
	}
	totalOnline, err := q.CountOnlineAssets(ctx)
	if err != nil {
		return CatalogSnapshot{}, fmt.Errorf("count online assets: %w", err)
	}
	totalMissing, err := q.CountMissingAssets(ctx)
	if err != nil {
		return CatalogSnapshot{}, fmt.Errorf("count missing assets: %w", err)
	}
	return CatalogSnapshot{
		Roots:        roots,
		TotalOnline:  totalOnline,
		TotalMissing: totalMissing,
	}, nil
}

// ListAssets returns indexed photos for the session, or a specific root when rootID > 0.
func (s *Session) ListAssets(ctx context.Context, rootID int64) ([]sqlcgen.Asset, error) {
	if err := s.AcquireJob(); err != nil {
		return nil, err
	}
	defer s.ReleaseJob()

	var rows []sqlcgen.Asset
	var err error
	if rootID > 0 {
		rows, err = s.Store.Queries().ListAssetsByRoot(ctx, rootID)
	} else {
		rows, err = s.Store.Queries().ListAssets(ctx)
	}
	if err != nil {
		return nil, fmt.Errorf("list assets: %w", err)
	}
	return rows, nil
}

// ResolveThumbSource resolves an online asset and its source file path for the
// given UUID and revision. Callers must already hold AcquireThumbServeJob.
func (s *Session) ResolveThumbSource(ctx context.Context, assetUUID string, rev int64) (ThumbSource, error) {
	q := s.Store.Queries()
	asset, err := q.GetAssetByUUID(ctx, assetUUID)
	if err != nil {
		if store.IsNotFound(err) {
			return ThumbSource{}, ErrAssetNotFound
		}
		return ThumbSource{}, fmt.Errorf("lookup asset %s: %w", assetUUID, err)
	}
	if asset.Rev != rev || asset.Status != "online" {
		return ThumbSource{}, ErrAssetNotFound
	}

	root, err := q.GetRoot(ctx, asset.RootID)
	if err != nil {
		if store.IsNotFound(err) {
			return ThumbSource{}, ErrRootUnavailable
		}
		return ThumbSource{}, fmt.Errorf("lookup root %d: %w", asset.RootID, err)
	}
	if root.Status != "online" {
		return ThumbSource{}, ErrRootUnavailable
	}

	relNative := filepath.FromSlash(asset.RelPath)
	if !filepath.IsLocal(relNative) || relNative == "." {
		return ThumbSource{}, ErrAssetNotFound
	}

	return ThumbSource{
		Asset:      asset,
		SourcePath: filepath.Join(root.AbsPath, relNative),
	}, nil
}
