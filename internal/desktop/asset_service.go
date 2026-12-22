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

// ListAssetsByTag returns indexed photos carrying tagID in the active library.
func (s *AssetService) ListAssetsByTag(ctx context.Context, tagID int64) ([]AssetDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, err
	}
	rows, err := sess.ListAssetsByTag(ctx, tagID)
	if err != nil {
		return nil, err
	}
	out := make([]AssetDTO, 0, len(rows))
	for _, a := range rows {
		out = append(out, gridAssetToDTO(sess.Meta.UUID, a))
	}
	return out, nil
}

// BatchUpdateTriage applies rating and/or pick status across req.AssetIDs.
func (s *AssetService) BatchUpdateTriage(ctx context.Context, req BatchTriageRequestDTO) (BatchTriageResultDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return BatchTriageResultDTO{}, err
	}
	updated, err := sess.BatchUpdateTriage(ctx, req.AssetIDs, library.BatchTriagePatch{
		Rating:     req.Rating,
		PickStatus: req.PickStatus,
	})
	if err != nil {
		return BatchTriageResultDTO{}, err
	}
	return BatchTriageResultDTO{Updated: updated}, nil
}

// RestoreAssetsTriage restores heterogeneous rating and pick status values for batch Undo.
func (s *AssetService) RestoreAssetsTriage(ctx context.Context, entries []AssetTriageRestoreEntryDTO) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return err
	}
	libEntries := make([]library.AssetTriageEntry, 0, len(entries))
	for _, e := range entries {
		libEntries = append(libEntries, library.AssetTriageEntry{
			AssetID:    e.AssetID,
			Rating:     e.Rating,
			PickStatus: e.PickStatus,
		})
	}
	return sess.RestoreAssetsTriage(ctx, libEntries)
}

// RelocateMissingAssetDialog prompts for a replacement file and rebinds assetID.
// Returns nil without error when the user cancels the file picker.
func (s *AssetService) RelocateMissingAssetDialog(ctx context.Context, assetID int64) (*RelocateMissingResultDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, err
	}
	chosen, err := s.rt.PickFile(ctx, "Relocate Missing Photo")
	if err != nil {
		return nil, err
	}
	if chosen == "" {
		return nil, nil
	}
	updated, err := sess.RelocateMissingAssetToPath(ctx, assetID, chosen)
	if err != nil {
		return nil, err
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return nil, err
	}
	return &RelocateMissingResultDTO{
		Relocated:    []AssetDTO{assetToDTO(sess.Meta.UUID, updated)},
		UnmatchedIDs: []int64{},
		State:        state,
	}, nil
}

// BatchRelocateMissingAssetsDialog prompts for a folder and rebinds matching missing assets inside it.
// Returns nil without error when the user cancels the folder picker.
func (s *AssetService) BatchRelocateMissingAssetsDialog(ctx context.Context, assetIDs []int64) (*RelocateMissingResultDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, err
	}
	chosen, err := s.rt.PickDirectory(ctx, "Choose Folder for Missing Photos")
	if err != nil {
		return nil, err
	}
	if chosen == "" {
		return nil, nil
	}
	res, err := sess.BatchRelocateMissingAssets(ctx, assetIDs, chosen)
	if err != nil {
		return nil, err
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return nil, err
	}
	relocated := make([]AssetDTO, 0, len(res.Relocated))
	for _, a := range res.Relocated {
		relocated = append(relocated, assetToDTO(sess.Meta.UUID, a))
	}
	unmatched := res.UnmatchedIDs
	if unmatched == nil {
		unmatched = []int64{}
	}
	return &RelocateMissingResultDTO{
		Relocated:    relocated,
		UnmatchedIDs: unmatched,
		State:        state,
	}, nil
}

// PurgeMissingAssets removes catalog entries for missing assets in assetIDs without touching online assets or disk files.
func (s *AssetService) PurgeMissingAssets(ctx context.Context, assetIDs []int64) (PurgeMissingResultDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return PurgeMissingResultDTO{}, err
	}
	res, err := sess.PurgeMissingAssets(ctx, assetIDs)
	if err != nil {
		return PurgeMissingResultDTO{}, err
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return PurgeMissingResultDTO{}, err
	}
	purged := res.PurgedIDs
	if purged == nil {
		purged = []int64{}
	}
	return PurgeMissingResultDTO{
		PurgedIDs: purged,
		State:     state,
	}, nil
}
