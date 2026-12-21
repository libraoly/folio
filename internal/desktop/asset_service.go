package desktop

import (
	"context"
	"time"

	"folio/internal/library"
)

// AssetService exposes indexed photo queries and metadata operations to the UI.
type AssetService struct {
	rt *Runtime
}

// NewAssetService constructs an AssetService bound to rt.
func NewAssetService(rt *Runtime) *AssetService {
	return &AssetService{rt: rt}
}

// ListAssets returns indexed photos for the active library, or a specific root when rootID > 0.
func (s *AssetService) ListAssets(ctx context.Context, rootID int64) ([]AssetDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, err
	}

	rows, err := sess.ListAssets(ctx, rootID)
	if err != nil {
		return nil, err
	}

	out := make([]AssetDTO, 0, len(rows))
	for _, a := range rows {
		out = append(out, gridAssetToDTO(sess.Meta.UUID, a))
	}
	return out, nil
}

// GetAssetDetail returns full asset metadata, extracted EXIF, and manual EXIF overrides.
func (s *AssetService) GetAssetDetail(ctx context.Context, assetID int64) (AssetDetailDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return AssetDetailDTO{}, err
	}

	detail, err := sess.GetAssetDetail(ctx, assetID)
	if err != nil {
		return AssetDetailDTO{}, err
	}
	return assetDetailToDTO(sess.Meta.UUID, detail), nil
}

// UpdateAssetMetadata updates editable curation and text metadata fields on assetID.
func (s *AssetService) UpdateAssetMetadata(ctx context.Context, assetID int64, patch AssetMetadataPatchDTO) (AssetDetailDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return AssetDetailDTO{}, err
	}

	detail, err := sess.UpdateAssetMetadata(ctx, assetID, library.AssetMetadataPatch{
		Title:      patch.Title,
		Caption:    patch.Caption,
		Alt:        patch.Alt,
		Rating:     patch.Rating,
		PickStatus: patch.PickStatus,
	})
	if err != nil {
		return AssetDetailDTO{}, err
	}
	return assetDetailToDTO(sess.Meta.UUID, detail), nil
}

// UpdateAssetExifOverride updates, hides, or restores one EXIF shooting parameter override.
func (s *AssetService) UpdateAssetExifOverride(ctx context.Context, assetID int64, patch ExifOverridePatchDTO) (AssetDetailDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return AssetDetailDTO{}, err
	}

	var capturedAtNS *int64
	if patch.CapturedAtMs != nil {
		ns := time.UnixMilli(*patch.CapturedAtMs).UnixNano()
		capturedAtNS = &ns
	}

	detail, err := sess.UpdateAssetExifOverride(ctx, assetID, library.ExifOverridePatch{
		Field:        patch.Field,
		Restore:      patch.Restore,
		Hidden:       patch.Hidden,
		StringValue:  patch.StringValue,
		FloatValue:   patch.FloatValue,
		IntValue:     patch.IntValue,
		CapturedAtNS: capturedAtNS,
	})
	if err != nil {
		return AssetDetailDTO{}, err
	}
	return assetDetailToDTO(sess.Meta.UUID, detail), nil
}
