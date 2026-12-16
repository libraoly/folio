package desktop

import "context"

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
