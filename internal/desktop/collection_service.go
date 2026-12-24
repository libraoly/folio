package desktop

import (
	"context"

	"folio/internal/library"
)

// CollectionService exposes curated collection CRUD, membership, cover, and ordering operations to the UI.
type CollectionService struct {
	rt *Runtime
}

// NewCollectionService constructs a CollectionService bound to rt.
func NewCollectionService(rt *Runtime) *CollectionService {
	return &CollectionService{rt: rt}
}

// ListCollections returns all collections in the active library.
func (s *CollectionService) ListCollections(ctx context.Context) ([]CollectionDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, s.rt.userError("list collections", err)
	}
	rows, err := sess.ListCollections(ctx)
	if err != nil {
		return nil, s.rt.userError("list collections", err)
	}
	return collectionsToDTO(sess.Meta.UUID, rows), nil
}

// CreateCollection creates a new collection and optionally adds initial assets.
func (s *CollectionService) CreateCollection(ctx context.Context, req CreateCollectionRequestDTO) (CollectionDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return CollectionDTO{}, s.rt.userError("create collection", err)
	}
	created, err := sess.CreateCollection(ctx, req.Title, req.Description, req.InitialAssetIDs)
	if err != nil {
		return CollectionDTO{}, s.rt.userError("create collection", err)
	}
	return collectionToDTO(sess.Meta.UUID, created), nil
}

// UpdateCollection updates a collection's title and description.
func (s *CollectionService) UpdateCollection(ctx context.Context, req UpdateCollectionRequestDTO) (CollectionDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return CollectionDTO{}, s.rt.userError("update collection", err)
	}
	updated, err := sess.UpdateCollection(ctx, req.CollectionID, req.Title, req.Description)
	if err != nil {
		return CollectionDTO{}, s.rt.userError("update collection", err)
	}
	return collectionToDTO(sess.Meta.UUID, updated), nil
}

// DeleteCollection removes a collection without touching indexed photos or disk files.
func (s *CollectionService) DeleteCollection(ctx context.Context, collectionID int64) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return s.rt.userError("delete collection", err)
	}
	if err := sess.DeleteCollection(ctx, collectionID); err != nil {
		return s.rt.userError("delete collection", err)
	}
	return nil
}

// SetCollectionCover sets an explicit cover asset (or nil/0 to fall back to the first item).
func (s *CollectionService) SetCollectionCover(ctx context.Context, collectionID int64, assetID *int64) (CollectionDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return CollectionDTO{}, s.rt.userError("set collection cover", err)
	}
	updated, err := sess.SetCollectionCover(ctx, collectionID, assetID)
	if err != nil {
		return CollectionDTO{}, s.rt.userError("set collection cover", err)
	}
	return collectionToDTO(sess.Meta.UUID, updated), nil
}

// AddAssetsToCollection appends assetIDs to collectionID, skipping duplicates.
func (s *CollectionService) AddAssetsToCollection(
	ctx context.Context,
	collectionID int64,
	assetIDs []int64,
) (AddCollectionItemsResultDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return AddCollectionItemsResultDTO{}, s.rt.userError("add to collection", err)
	}
	res, err := sess.AddAssetsToCollection(ctx, collectionID, assetIDs)
	if err != nil {
		return AddCollectionItemsResultDTO{}, s.rt.userError("add to collection", err)
	}
	added := res.AddedIDs
	if added == nil {
		added = []int64{}
	}
	return AddCollectionItemsResultDTO{
		Collection:   collectionToDTO(sess.Meta.UUID, res.Collection),
		AddedIDs:     added,
		AlreadyCount: res.AlreadyCount,
	}, nil
}

// RemoveAssetsFromCollection removes assetIDs from collectionID and returns Undo state.
func (s *CollectionService) RemoveAssetsFromCollection(
	ctx context.Context,
	collectionID int64,
	assetIDs []int64,
) (RemoveCollectionItemsResultDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return RemoveCollectionItemsResultDTO{}, s.rt.userError("remove from collection", err)
	}
	res, err := sess.RemoveAssetsFromCollection(ctx, collectionID, assetIDs)
	if err != nil {
		return RemoveCollectionItemsResultDTO{}, s.rt.userError("remove from collection", err)
	}
	removed := make([]RemovedCollectionItemDTO, 0, len(res.Removed))
	for _, item := range res.Removed {
		removed = append(removed, RemovedCollectionItemDTO(item))
	}
	return RemoveCollectionItemsResultDTO{
		Collection:      collectionToDTO(sess.Meta.UUID, res.Collection),
		Removed:         removed,
		PreviousCoverID: res.PreviousCoverID,
	}, nil
}

// RestoreCollectionItems replays removed collection items and optional cover for Undo.
func (s *CollectionService) RestoreCollectionItems(
	ctx context.Context,
	req RestoreCollectionItemsRequestDTO,
) (CollectionDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return CollectionDTO{}, s.rt.userError("restore collection items", err)
	}
	libItems := make([]library.RemovedCollectionItem, 0, len(req.Items))
	for _, item := range req.Items {
		libItems = append(libItems, library.RemovedCollectionItem(item))
	}
	restored, err := sess.RestoreCollectionItems(ctx, req.CollectionID, libItems, req.RestoreCoverID)
	if err != nil {
		return CollectionDTO{}, s.rt.userError("restore collection items", err)
	}
	return collectionToDTO(sess.Meta.UUID, restored), nil
}

// ReorderCollectionItems persists the manual display order for collectionID.
func (s *CollectionService) ReorderCollectionItems(
	ctx context.Context,
	collectionID int64,
	orderedAssetIDs []int64,
) (CollectionDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return CollectionDTO{}, s.rt.userError("reorder collection", err)
	}
	updated, err := sess.ReorderCollectionItems(ctx, collectionID, orderedAssetIDs)
	if err != nil {
		return CollectionDTO{}, s.rt.userError("reorder collection", err)
	}
	return collectionToDTO(sess.Meta.UUID, updated), nil
}

// GetSelectionCollections returns membership counts per collection across assetIDs.
func (s *CollectionService) GetSelectionCollections(
	ctx context.Context,
	assetIDs []int64,
) ([]SelectionCollectionStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, s.rt.userError("get selection collections", err)
	}
	rows, err := sess.GetSelectionCollections(ctx, assetIDs)
	if err != nil {
		return nil, s.rt.userError("get selection collections", err)
	}
	out := make([]SelectionCollectionStateDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, SelectionCollectionStateDTO(r))
	}
	return out, nil
}
