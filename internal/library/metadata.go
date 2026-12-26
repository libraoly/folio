package library

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

// AssetDetail combines an indexed asset row with root metadata, tags,
// extracted EXIF, manual overrides, and normalized cleared field names.
type AssetDetail struct {
	Asset         sqlcgen.Asset
	RootLabel     string
	RootAbsPath   string
	RootStatus    string
	Tags          []sqlcgen.Tag
	Collections   []CollectionSummary
	Exif          *sqlcgen.AssetExif
	Override      *sqlcgen.AssetExifOverride
	ClearedFields []string
}

// AssetMetadataPatch updates editable curation and text metadata fields when non-nil.
type AssetMetadataPatch struct {
	Title      *string
	Caption    *string
	Alt        *string
	Rating     *int64
	PickStatus *string
}

// ResolveAssetAbsPath resolves assetID's absolute path inside its root and checks
// whether that file currently exists on disk.
func (s *Session) ResolveAssetAbsPath(ctx context.Context, assetID int64) (string, bool, error) {
	if assetID <= 0 {
		return "", false, ErrAssetNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return "", false, err
	}
	defer s.ReleaseJob()

	row, err := s.readQueries().GetAssetWithRootByID(ctx, assetID)
	if err != nil {
		if store.IsNotFound(err) {
			return "", false, ErrAssetNotFound
		}
		return "", false, fmt.Errorf("get asset %d: %w", assetID, err)
	}

	relNative := filepath.FromSlash(row.RelPath)
	if !filepath.IsLocal(relNative) || relNative == "." {
		return "", false, ErrAssetNotFound
	}

	absPath := filepath.Join(row.RootAbsPath, relNative)
	if row.Status != "online" || row.RootStatus != "online" {
		return absPath, false, nil
	}
	_, statErr := os.Stat(absPath)
	return absPath, statErr == nil, nil
}

// GetAssetDetail returns full asset metadata, root info, extracted EXIF, and manual overrides.
func (s *Session) GetAssetDetail(ctx context.Context, assetID int64) (AssetDetail, error) {
	if assetID <= 0 {
		return AssetDetail{}, ErrAssetNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return AssetDetail{}, err
	}
	defer s.ReleaseJob()

	return s.loadAssetDetail(ctx, s.readQueries(), assetID)
}

func (s *Session) loadAssetDetail(ctx context.Context, q *sqlcgen.Queries, assetID int64) (AssetDetail, error) {
	row, err := q.GetAssetWithRootByID(ctx, assetID)
	if err != nil {
		if store.IsNotFound(err) {
			return AssetDetail{}, ErrAssetNotFound
		}
		return AssetDetail{}, fmt.Errorf("get asset %d: %w", assetID, err)
	}

	asset := sqlcgen.Asset{
		ID:                 row.ID,
		Uuid:               row.Uuid,
		Rev:                row.Rev,
		RootID:             row.RootID,
		RelPath:            row.RelPath,
		Filename:           row.Filename,
		Status:             row.Status,
		MissingSince:       row.MissingSince,
		Format:             row.Format,
		Mime:               row.Mime,
		SizeBytes:          row.SizeBytes,
		MtimeNs:            row.MtimeNs,
		Xxhash:             row.Xxhash,
		Width:              row.Width,
		Height:             row.Height,
		Orientation:        row.Orientation,
		Thumbhash:          row.Thumbhash,
		Title:              row.Title,
		Caption:            row.Caption,
		Alt:                row.Alt,
		TagsText:           row.TagsText,
		Rating:             row.Rating,
		PickStatus:         row.PickStatus,
		CapturedAt:         row.CapturedAt,
		CreatedAt:          row.CreatedAt,
		UpdatedAt:          row.UpdatedAt,
		ThumbhashFailedRev: row.ThumbhashFailedRev,
	}

	var exifPtr *sqlcgen.AssetExif
	exifRow, err := q.GetAssetExif(ctx, assetID)
	if err == nil {
		exifPtr = &exifRow
	} else if !store.IsNotFound(err) {
		return AssetDetail{}, fmt.Errorf("get asset exif %d: %w", assetID, err)
	}

	var overridePtr *sqlcgen.AssetExifOverride
	var cleared []string
	ovRow, err := q.GetAssetExifOverride(ctx, assetID)
	switch {
	case err == nil:
		overridePtr = &ovRow
		cleared = ParseClearedFields(ovRow.ClearedFields)
	case store.IsNotFound(err):
		cleared = []string{}
	default:
		return AssetDetail{}, fmt.Errorf("get asset exif override %d: %w", assetID, err)
	}

	tags, err := q.ListTagsByAssetID(ctx, assetID)
	if err != nil {
		return AssetDetail{}, fmt.Errorf("list asset tags %d: %w", assetID, err)
	}

	colRows, err := q.ListCollectionsForAsset(ctx, assetID)
	if err != nil {
		return AssetDetail{}, fmt.Errorf("list asset collections %d: %w", assetID, err)
	}
	collections := make([]CollectionSummary, 0, len(colRows))
	for _, c := range colRows {
		collections = append(collections, CollectionSummary{
			ID:    c.ID,
			Title: c.Title,
		})
	}

	return AssetDetail{
		Asset:         asset,
		RootLabel:     row.RootLabel,
		RootAbsPath:   row.RootAbsPath,
		RootStatus:    row.RootStatus,
		Tags:          tags,
		Collections:   collections,
		Exif:          exifPtr,
		Override:      overridePtr,
		ClearedFields: cleared,
	}, nil
}

// UpdateAssetMetadata updates triage fields (rating, pick_status) and/or text fields
// (title, caption, alt) in SQLite. Triage-only updates avoid firing FTS5 triggers.
func (s *Session) UpdateAssetMetadata(ctx context.Context, assetID int64, patch AssetMetadataPatch) (AssetDetail, error) {
	if assetID <= 0 {
		return AssetDetail{}, ErrAssetNotFound
	}
	if patch.Rating != nil && (*patch.Rating < 0 || *patch.Rating > 5) {
		return AssetDetail{}, fmt.Errorf("rating %d out of range [0, 5]", *patch.Rating)
	}
	if patch.PickStatus != nil {
		switch *patch.PickStatus {
		case "none", "pick", "reject":
		default:
			return AssetDetail{}, fmt.Errorf("invalid pick status %q", *patch.PickStatus)
		}
	}

	if err := s.AcquireJob(); err != nil {
		return AssetDetail{}, err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	if err := s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		cur, err := q.GetAssetByID(txCtx, assetID)
		if err != nil {
			if store.IsNotFound(err) {
				return ErrAssetNotFound
			}
			return fmt.Errorf("load asset %d: %w", assetID, err)
		}

		nextRating := cur.Rating
		if patch.Rating != nil {
			nextRating = *patch.Rating
		}
		nextPick := cur.PickStatus
		if patch.PickStatus != nil {
			nextPick = *patch.PickStatus
		}
		if nextRating != cur.Rating || nextPick != cur.PickStatus {
			if _, err := q.UpdateAssetTriage(txCtx, sqlcgen.UpdateAssetTriageParams{
				Rating:     nextRating,
				PickStatus: nextPick,
				UpdatedAt:  now,
				ID:         assetID,
			}); err != nil {
				return fmt.Errorf("update asset triage %d: %w", assetID, err)
			}
		}

		nextTitle := cur.Title
		if patch.Title != nil {
			nextTitle = *patch.Title
		}
		nextCaption := cur.Caption
		if patch.Caption != nil {
			nextCaption = *patch.Caption
		}
		nextAlt := cur.Alt
		if patch.Alt != nil {
			nextAlt = *patch.Alt
		}
		if nextTitle != cur.Title || nextCaption != cur.Caption || nextAlt != cur.Alt {
			if _, err := q.UpdateAssetTextMetadata(txCtx, sqlcgen.UpdateAssetTextMetadataParams{
				Title:     nextTitle,
				Caption:   nextCaption,
				Alt:       nextAlt,
				UpdatedAt: now,
				ID:        assetID,
			}); err != nil {
				return fmt.Errorf("update asset text metadata %d: %w", assetID, err)
			}
		}
		return nil
	}); err != nil {
		return AssetDetail{}, err
	}

	return s.loadAssetDetail(ctx, s.readQueries(), assetID)
}
