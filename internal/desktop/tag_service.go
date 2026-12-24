package desktop

import (
	"context"

	"folio/internal/library"
)

// TagService exposes flat tag CRUD and batch asset tagging operations to the UI.
type TagService struct {
	rt *Runtime
}

// NewTagService constructs a TagService bound to rt.
func NewTagService(rt *Runtime) *TagService {
	return &TagService{rt: rt}
}

// ListTags returns all flat tags with asset counts for the active library.
func (s *TagService) ListTags(ctx context.Context) ([]TagDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, s.rt.userError("list tags", err)
	}
	rows, err := sess.ListTags(ctx)
	if err != nil {
		return nil, s.rt.userError("list tags", err)
	}
	return tagsWithCountToDTO(rows), nil
}

// CreateTag creates a new flat tag (or returns an existing case-insensitive match).
func (s *TagService) CreateTag(ctx context.Context, name string) (TagDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return TagDTO{}, s.rt.userError("create tag", err)
	}
	created, err := sess.CreateTag(ctx, name)
	if err != nil {
		return TagDTO{}, s.rt.userError("create tag", err)
	}
	return TagDTO(created), nil
}

// RenameTag renames tagID and keeps assets.tags_text synchronized.
func (s *TagService) RenameTag(ctx context.Context, tagID int64, name string) (TagDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return TagDTO{}, s.rt.userError("rename tag", err)
	}
	updated, err := sess.RenameTag(ctx, tagID, name)
	if err != nil {
		return TagDTO{}, s.rt.userError("rename tag", err)
	}
	return TagDTO(updated), nil
}

// DeleteTag deletes tagID and updates assets.tags_text for affected assets.
func (s *TagService) DeleteTag(ctx context.Context, tagID int64) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return s.rt.userError("delete tag", err)
	}
	if err := sess.DeleteTag(ctx, tagID); err != nil {
		return s.rt.userError("delete tag", err)
	}
	return nil
}

// GetSelectionTags returns tag usage counts across the specified assetIDs.
func (s *TagService) GetSelectionTags(ctx context.Context, assetIDs []int64) ([]SelectionTagStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, s.rt.userError("get selection tags", err)
	}
	rows, err := sess.GetSelectionTags(ctx, assetIDs)
	if err != nil {
		return nil, s.rt.userError("get selection tags", err)
	}
	return selectionTagsToDTO(rows), nil
}

// BatchUpdateAssetTags adds named tags and removes tag IDs across selected assets.
func (s *TagService) BatchUpdateAssetTags(ctx context.Context, req BatchAssetTagsRequestDTO) (BatchAssetTagsResultDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return BatchAssetTagsResultDTO{}, s.rt.userError("update tags", err)
	}
	res, err := sess.BatchUpdateAssetTags(ctx, library.BatchTagUpdate{
		AssetIDs:     req.AssetIDs,
		AddNames:     req.AddNames,
		RemoveTagIDs: req.RemoveTagIDs,
	})
	if err != nil {
		return BatchAssetTagsResultDTO{}, s.rt.userError("update tags", err)
	}
	return BatchAssetTagsResultDTO{
		Tags:          tagsWithCountToDTO(res.Tags),
		Added:         tagDeltasToDTO(res.Added),
		Removed:       tagDeltasToDTO(res.Removed),
		SelectionTags: selectionTagsToDTO(res.SelectionTags),
	}, nil
}

// RestoreAssetTags replays exact tag add/remove deltas for batch Undo.
func (s *TagService) RestoreAssetTags(ctx context.Context, ops []TagRestoreOpDTO) ([]TagDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, s.rt.userError("restore tags", err)
	}
	libOps := make([]library.TagRestoreOp, 0, len(ops))
	for _, op := range ops {
		libOps = append(libOps, library.TagRestoreOp{
			TagID:          op.TagID,
			Name:           op.Name,
			AddAssetIDs:    op.AddAssetIDs,
			RemoveAssetIDs: op.RemoveAssetIDs,
		})
	}
	tags, err := sess.RestoreAssetTags(ctx, libOps)
	if err != nil {
		return nil, s.rt.userError("restore tags", err)
	}
	return tagsWithCountToDTO(tags), nil
}

func tagsWithCountToDTO(rows []library.TagWithCount) []TagDTO {
	out := make([]TagDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, TagDTO(r))
	}
	return out
}

func selectionTagsToDTO(rows []library.SelectionTagCount) []SelectionTagStateDTO {
	out := make([]SelectionTagStateDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, SelectionTagStateDTO(r))
	}
	return out
}

func tagDeltasToDTO(rows []library.BatchTagDelta) []TagDeltaDTO {
	out := make([]TagDeltaDTO, 0, len(rows))
	for _, r := range rows {
		ids := r.AssetIDs
		if ids == nil {
			ids = []int64{}
		}
		out = append(out, TagDeltaDTO{
			TagID:    r.TagID,
			Name:     r.Name,
			AssetIDs: ids,
		})
	}
	return out
}
