package library

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

const (
	maxCollectionTitleRunes       = 120
	maxCollectionDescriptionRunes = 1000
)

var (
	// ErrInvalidCollectionTitle indicates an empty or overly long collection title.
	ErrInvalidCollectionTitle = errors.New("collection title must be between 1 and 120 characters")
	// ErrInvalidCollectionDescription indicates a collection description exceeding 1000 characters.
	ErrInvalidCollectionDescription = errors.New("collection description must be at most 1000 characters")
	// ErrCollectionNotFound indicates the target collection does not exist.
	ErrCollectionNotFound = errors.New("collection not found")
	// ErrCoverAssetNotInCollection indicates the chosen cover photo is not in the collection.
	ErrCoverAssetNotInCollection = errors.New("cover photo must belong to the collection")
)

// CollectionMeta describes a curated collection along with item count and resolved cover info.
type CollectionMeta struct {
	ID                    int64
	Title                 string
	Description           string
	CoverAssetID          *int64
	EffectiveCoverAssetID *int64
	CoverUUID             string
	CoverRev              int64
	CoverThumbhash        string
	ItemCount             int64
	CreatedAt             int64
	UpdatedAt             int64
}

// CollectionSummary identifies a collection carrying an asset.
type CollectionSummary struct {
	ID    int64
	Title string
}

// CollectionMembershipCount describes how many selected assets belong to a collection.
type CollectionMembershipCount struct {
	CollectionID int64
	Title        string
	Count        int64
}

// AddCollectionItemsResult reports which assets were newly added vs already present.
type AddCollectionItemsResult struct {
	Collection   CollectionMeta
	AddedIDs     []int64
	AlreadyCount int
}

// RemovedCollectionItem records the prior position and timestamp of a removed member for Undo.
type RemovedCollectionItem struct {
	AssetID  int64
	Position int64
	AddedAt  int64
}

// RemoveCollectionItemsResult reports removed items and prior explicit cover for Undo.
type RemoveCollectionItemsResult struct {
	Collection      CollectionMeta
	Removed         []RemovedCollectionItem
	PreviousCoverID *int64
}

// NormalizeCollectionTitle collapses whitespace runs and validates title rune length.
func NormalizeCollectionTitle(raw string) (string, error) {
	normalized := strings.Join(strings.Fields(raw), " ")
	count := utf8.RuneCountInString(normalized)
	if count == 0 || count > maxCollectionTitleRunes {
		return "", ErrInvalidCollectionTitle
	}
	return normalized, nil
}

// NormalizeCollectionDescription trims outer whitespace while preserving internal newlines.
func NormalizeCollectionDescription(raw string) (string, error) {
	normalized := strings.TrimSpace(raw)
	if utf8.RuneCountInString(normalized) > maxCollectionDescriptionRunes {
		return "", ErrInvalidCollectionDescription
	}
	return normalized, nil
}

// ListCollections returns all collections in stable creation order with resolved cover info.
func (s *Session) ListCollections(ctx context.Context) ([]CollectionMeta, error) {
	if err := s.AcquireJob(); err != nil {
		return nil, err
	}
	defer s.ReleaseJob()

	return listCollectionsWithMeta(ctx, s.readQueries())
}

// CreateCollection creates a collection and optionally inserts existing initialAssetIDs in one transaction.
func (s *Session) CreateCollection(
	ctx context.Context,
	rawTitle string,
	rawDesc string,
	initialAssetIDs []int64,
) (CollectionMeta, error) {
	title, err := NormalizeCollectionTitle(rawTitle)
	if err != nil {
		return CollectionMeta{}, err
	}
	desc, err := NormalizeCollectionDescription(rawDesc)
	if err != nil {
		return CollectionMeta{}, err
	}
	if err := s.AcquireJob(); err != nil {
		return CollectionMeta{}, err
	}
	defer s.ReleaseJob()

	initialIDs := dedupePositiveIDs(initialAssetIDs)
	now := time.Now().UnixNano()
	var collectionID int64

	if err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		created, createErr := q.CreateCollection(txCtx, sqlcgen.CreateCollectionParams{
			Title:       title,
			Description: desc,
			CreatedAt:   now,
			UpdatedAt:   now,
		})
		if createErr != nil {
			return fmt.Errorf("create collection: %w", createErr)
		}
		collectionID = created.ID

		if len(initialIDs) == 0 {
			return nil
		}
		existingIDs, filterErr := filterExistingAssetIDsTx(txCtx, conn, initialIDs)
		if filterErr != nil {
			return filterErr
		}
		if len(existingIDs) == 0 {
			return nil
		}

		stmt, prepErr := conn.PrepareContext(
			txCtx,
			`INSERT INTO collection_items (collection_id, asset_id, position, added_at) VALUES (?, ?, ?, ?)`,
		)
		if prepErr != nil {
			return fmt.Errorf("prepare insert collection_items: %w", prepErr)
		}
		defer func() {
			_ = stmt.Close()
		}()

		for idx, aid := range existingIDs {
			if _, execErr := stmt.ExecContext(txCtx, collectionID, aid, int64(idx), now); execErr != nil {
				return fmt.Errorf("insert initial collection item (%d, %d): %w", collectionID, aid, execErr)
			}
		}
		return nil
	}); err != nil {
		return CollectionMeta{}, err
	}

	return s.findCollectionMeta(ctx, collectionID)
}

// UpdateCollection updates a collection's title and description.
func (s *Session) UpdateCollection(ctx context.Context, collectionID int64, rawTitle, rawDesc string) (CollectionMeta, error) {
	if collectionID <= 0 {
		return CollectionMeta{}, ErrCollectionNotFound
	}
	title, err := NormalizeCollectionTitle(rawTitle)
	if err != nil {
		return CollectionMeta{}, err
	}
	desc, err := NormalizeCollectionDescription(rawDesc)
	if err != nil {
		return CollectionMeta{}, err
	}
	if err := s.AcquireJob(); err != nil {
		return CollectionMeta{}, err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	if err := s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		if _, getErr := q.GetCollectionByID(txCtx, collectionID); getErr != nil {
			if store.IsNotFound(getErr) {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("get collection %d: %w", collectionID, getErr)
		}
		if _, updErr := q.UpdateCollectionMeta(txCtx, sqlcgen.UpdateCollectionMetaParams{
			Title:       title,
			Description: desc,
			UpdatedAt:   now,
			ID:          collectionID,
		}); updErr != nil {
			return fmt.Errorf("update collection %d: %w", collectionID, updErr)
		}
		return nil
	}); err != nil {
		return CollectionMeta{}, err
	}

	return s.findCollectionMeta(ctx, collectionID)
}

// DeleteCollection removes collectionID and its item links without touching assets or files.
func (s *Session) DeleteCollection(ctx context.Context, collectionID int64) error {
	if collectionID <= 0 {
		return ErrCollectionNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return err
	}
	defer s.ReleaseJob()

	return s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		if _, getErr := q.GetCollectionByID(txCtx, collectionID); getErr != nil {
			if store.IsNotFound(getErr) {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("get collection %d: %w", collectionID, getErr)
		}
		if delErr := q.DeleteCollection(txCtx, collectionID); delErr != nil {
			return fmt.Errorf("delete collection %d: %w", collectionID, delErr)
		}
		return nil
	})
}

// SetCollectionCover sets an explicit cover asset (which must belong to the collection)
// or clears it to nil/0 to fall back to the first item in collection order.
func (s *Session) SetCollectionCover(ctx context.Context, collectionID int64, assetID *int64) (CollectionMeta, error) {
	if collectionID <= 0 {
		return CollectionMeta{}, ErrCollectionNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return CollectionMeta{}, err
	}
	defer s.ReleaseJob()

	var coverParam sql.NullInt64
	if assetID != nil && *assetID > 0 {
		coverParam = sql.NullInt64{Int64: *assetID, Valid: true}
	}

	now := time.Now().UnixNano()
	if err := s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		if _, getErr := q.GetCollectionByID(txCtx, collectionID); getErr != nil {
			if store.IsNotFound(getErr) {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("get collection %d: %w", collectionID, getErr)
		}
		if coverParam.Valid {
			count, hasErr := q.HasCollectionItem(txCtx, sqlcgen.HasCollectionItemParams{
				CollectionID: collectionID,
				AssetID:      coverParam.Int64,
			})
			if hasErr != nil {
				return fmt.Errorf("check collection item (%d, %d): %w", collectionID, coverParam.Int64, hasErr)
			}
			if count == 0 {
				return ErrCoverAssetNotInCollection
			}
		}
		if _, updErr := q.UpdateCollectionCover(txCtx, sqlcgen.UpdateCollectionCoverParams{
			CoverAssetID: coverParam,
			UpdatedAt:    now,
			ID:           collectionID,
		}); updErr != nil {
			return fmt.Errorf("update collection cover %d: %w", collectionID, updErr)
		}
		return nil
	}); err != nil {
		return CollectionMeta{}, err
	}

	return s.findCollectionMeta(ctx, collectionID)
}

// AddAssetsToCollection appends non-duplicate assets to collectionID at the end of its order.
func (s *Session) AddAssetsToCollection(
	ctx context.Context,
	collectionID int64,
	assetIDs []int64,
) (AddCollectionItemsResult, error) {
	if collectionID <= 0 {
		return AddCollectionItemsResult{}, ErrCollectionNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return AddCollectionItemsResult{}, err
	}
	defer s.ReleaseJob()

	candidateIDs := dedupePositiveIDs(assetIDs)
	addedIDs := []int64{}
	alreadyCount := 0
	now := time.Now().UnixNano()

	if err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		if _, getErr := q.GetCollectionByID(txCtx, collectionID); getErr != nil {
			if store.IsNotFound(getErr) {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("get collection %d: %w", collectionID, getErr)
		}
		if len(candidateIDs) == 0 {
			return nil
		}

		existingIDs, filterErr := filterExistingAssetIDsTx(txCtx, conn, candidateIDs)
		if filterErr != nil {
			return filterErr
		}
		if len(existingIDs) == 0 {
			return nil
		}

		currentIDs, listErr := q.ListCollectionItemIDs(txCtx, collectionID)
		if listErr != nil {
			return fmt.Errorf("list collection items %d: %w", collectionID, listErr)
		}
		present := make(map[int64]struct{}, len(currentIDs))
		for _, id := range currentIDs {
			present[id] = struct{}{}
		}

		toInsert := make([]int64, 0, len(existingIDs))
		for _, aid := range existingIDs {
			if _, ok := present[aid]; ok {
				alreadyCount++
				continue
			}
			present[aid] = struct{}{}
			toInsert = append(toInsert, aid)
		}
		if len(toInsert) == 0 {
			return nil
		}

		maxPos, maxErr := q.GetCollectionMaxPosition(txCtx, collectionID)
		if maxErr != nil {
			return fmt.Errorf("get max position %d: %w", collectionID, maxErr)
		}
		nextPos := maxPos + 1

		stmt, prepErr := conn.PrepareContext(
			txCtx,
			`INSERT INTO collection_items (collection_id, asset_id, position, added_at) VALUES (?, ?, ?, ?)`,
		)
		if prepErr != nil {
			return fmt.Errorf("prepare insert collection item: %w", prepErr)
		}
		defer func() {
			_ = stmt.Close()
		}()

		for _, aid := range toInsert {
			if _, execErr := stmt.ExecContext(txCtx, collectionID, aid, nextPos, now); execErr != nil {
				return fmt.Errorf("insert collection item (%d, %d): %w", collectionID, aid, execErr)
			}
			addedIDs = append(addedIDs, aid)
			nextPos++
		}

		if touchErr := q.TouchCollectionUpdatedAt(txCtx, sqlcgen.TouchCollectionUpdatedAtParams{
			UpdatedAt: now,
			ID:        collectionID,
		}); touchErr != nil {
			return fmt.Errorf("touch collection %d: %w", collectionID, touchErr)
		}
		return nil
	}); err != nil {
		return AddCollectionItemsResult{}, err
	}

	meta, err := s.findCollectionMeta(ctx, collectionID)
	if err != nil {
		return AddCollectionItemsResult{}, err
	}
	return AddCollectionItemsResult{
		Collection:   meta,
		AddedIDs:     addedIDs,
		AlreadyCount: alreadyCount,
	}, nil
}

// RemoveAssetsFromCollection removes assetIDs from collectionID, compacts remaining positions,
// clears cover_asset_id if the explicit cover was removed, and returns exact Undo state.
func (s *Session) RemoveAssetsFromCollection(
	ctx context.Context,
	collectionID int64,
	assetIDs []int64,
) (RemoveCollectionItemsResult, error) {
	if collectionID <= 0 {
		return RemoveCollectionItemsResult{}, ErrCollectionNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return RemoveCollectionItemsResult{}, err
	}
	defer s.ReleaseJob()

	targetIDs := dedupePositiveIDs(assetIDs)
	removed := []RemovedCollectionItem{}
	var previousCoverID *int64
	now := time.Now().UnixNano()

	if err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		col, getErr := q.GetCollectionByID(txCtx, collectionID)
		if getErr != nil {
			if store.IsNotFound(getErr) {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("get collection %d: %w", collectionID, getErr)
		}
		if col.CoverAssetID.Valid {
			v := col.CoverAssetID.Int64
			previousCoverID = &v
		}
		if len(targetIDs) == 0 {
			return nil
		}

		currentItems, loadErr := loadCollectionItemsTx(txCtx, conn, collectionID)
		if loadErr != nil {
			return loadErr
		}

		removeSet := make(map[int64]struct{}, len(targetIDs))
		for _, id := range targetIDs {
			removeSet[id] = struct{}{}
		}

		remaining := make([]collectionItemRow, 0, len(currentItems))
		coverRemoved := false
		for _, item := range currentItems {
			if _, drop := removeSet[item.AssetID]; drop {
				removed = append(removed, RemovedCollectionItem(item))
				if previousCoverID != nil && *previousCoverID == item.AssetID {
					coverRemoved = true
				}
				continue
			}
			remaining = append(remaining, item)
		}
		if len(removed) == 0 {
			return nil
		}

		delStmt, prepErr := conn.PrepareContext(txCtx, `DELETE FROM collection_items WHERE collection_id = ? AND asset_id = ?`)
		if prepErr != nil {
			return fmt.Errorf("prepare delete collection item: %w", prepErr)
		}
		defer func() {
			_ = delStmt.Close()
		}()
		for _, item := range removed {
			if _, execErr := delStmt.ExecContext(txCtx, collectionID, item.AssetID); execErr != nil {
				return fmt.Errorf("delete collection item (%d, %d): %w", collectionID, item.AssetID, execErr)
			}
		}

		if err := compactCollectionPositionsTx(txCtx, conn, collectionID, remaining); err != nil {
			return err
		}

		if coverRemoved {
			if _, updErr := q.UpdateCollectionCover(txCtx, sqlcgen.UpdateCollectionCoverParams{
				CoverAssetID: sql.NullInt64{},
				UpdatedAt:    now,
				ID:           collectionID,
			}); updErr != nil {
				return fmt.Errorf("clear removed collection cover %d: %w", collectionID, updErr)
			}
		} else {
			if touchErr := q.TouchCollectionUpdatedAt(txCtx, sqlcgen.TouchCollectionUpdatedAtParams{
				UpdatedAt: now,
				ID:        collectionID,
			}); touchErr != nil {
				return fmt.Errorf("touch collection %d: %w", collectionID, touchErr)
			}
		}
		return nil
	}); err != nil {
		return RemoveCollectionItemsResult{}, err
	}

	meta, err := s.findCollectionMeta(ctx, collectionID)
	if err != nil {
		return RemoveCollectionItemsResult{}, err
	}
	return RemoveCollectionItemsResult{
		Collection:      meta,
		Removed:         removed,
		PreviousCoverID: previousCoverID,
	}, nil
}

// RestoreCollectionItems splices previously removed items back into collectionID at their
// recorded positions and optionally restores the explicit cover asset.
func (s *Session) RestoreCollectionItems(
	ctx context.Context,
	collectionID int64,
	items []RemovedCollectionItem,
	restoreCoverID *int64,
) (CollectionMeta, error) {
	if collectionID <= 0 {
		return CollectionMeta{}, ErrCollectionNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return CollectionMeta{}, err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	if err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		if _, getErr := q.GetCollectionByID(txCtx, collectionID); getErr != nil {
			if store.IsNotFound(getErr) {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("get collection %d: %w", collectionID, getErr)
		}

		currentItems, loadErr := loadCollectionItemsTx(txCtx, conn, collectionID)
		if loadErr != nil {
			return loadErr
		}

		existingSet := make(map[int64]struct{}, len(currentItems))
		for _, item := range currentItems {
			existingSet[item.AssetID] = struct{}{}
		}

		candidateIDs := make([]int64, 0, len(items))
		byID := make(map[int64]RemovedCollectionItem, len(items))
		for _, item := range items {
			if item.AssetID <= 0 {
				continue
			}
			if _, already := existingSet[item.AssetID]; already {
				continue
			}
			if _, dup := byID[item.AssetID]; dup {
				continue
			}
			byID[item.AssetID] = item
			candidateIDs = append(candidateIDs, item.AssetID)
		}

		validIDs, filterErr := filterExistingAssetIDsTx(txCtx, conn, candidateIDs)
		if filterErr != nil {
			return filterErr
		}

		toRestore := make([]RemovedCollectionItem, 0, len(validIDs))
		for _, aid := range validIDs {
			toRestore = append(toRestore, byID[aid])
		}
		slices.SortFunc(toRestore, func(a, b RemovedCollectionItem) int {
			if a.Position != b.Position {
				if a.Position < b.Position {
					return -1
				}
				return 1
			}
			if a.AssetID < b.AssetID {
				return -1
			}
			if a.AssetID > b.AssetID {
				return 1
			}
			return 0
		})

		merged := make([]collectionItemRow, len(currentItems), len(currentItems)+len(toRestore))
		copy(merged, currentItems)
		for _, item := range toRestore {
			pos := max(0, int(item.Position))
			if pos > len(merged) {
				pos = len(merged)
			}
			addedAt := item.AddedAt
			if addedAt <= 0 {
				addedAt = now
			}
			row := collectionItemRow{
				AssetID:  item.AssetID,
				Position: int64(pos),
				AddedAt:  addedAt,
			}
			merged = slices.Insert(merged, pos, row)
		}

		// Bump existing positions out of conflict before re-numbering and inserting restored rows.
		if len(toRestore) > 0 {
			insStmt, prepErr := conn.PrepareContext(
				txCtx,
				`INSERT INTO collection_items (collection_id, asset_id, position, added_at) VALUES (?, ?, ?, ?)`,
			)
			if prepErr != nil {
				return fmt.Errorf("prepare restore collection item: %w", prepErr)
			}
			defer func() {
				_ = insStmt.Close()
			}()

			tempPos := int64(len(merged) + 1)
			for _, item := range toRestore {
				addedAt := item.AddedAt
				if addedAt <= 0 {
					addedAt = now
				}
				if _, execErr := insStmt.ExecContext(txCtx, collectionID, item.AssetID, tempPos, addedAt); execErr != nil {
					return fmt.Errorf("restore insert collection item (%d, %d): %w", collectionID, item.AssetID, execErr)
				}
				tempPos++
			}
		}

		for idx := range merged {
			merged[idx].Position = -1 // Force position normalization pass for newly spliced rows.
		}
		// Reload original positions for existing rows so only genuinely shifted rows are updated.
		currentPosByID := make(map[int64]int64, len(currentItems))
		for _, item := range currentItems {
			currentPosByID[item.AssetID] = item.Position
		}
		for idx := range merged {
			if origPos, ok := currentPosByID[merged[idx].AssetID]; ok {
				merged[idx].Position = origPos
			}
		}
		if err := compactCollectionPositionsTx(txCtx, conn, collectionID, merged); err != nil {
			return err
		}

		if restoreCoverID != nil && *restoreCoverID > 0 {
			count, hasErr := q.HasCollectionItem(txCtx, sqlcgen.HasCollectionItemParams{
				CollectionID: collectionID,
				AssetID:      *restoreCoverID,
			})
			if hasErr != nil {
				return fmt.Errorf("check restored cover item (%d, %d): %w", collectionID, *restoreCoverID, hasErr)
			}
			if count > 0 {
				if _, updErr := q.UpdateCollectionCover(txCtx, sqlcgen.UpdateCollectionCoverParams{
					CoverAssetID: sql.NullInt64{Int64: *restoreCoverID, Valid: true},
					UpdatedAt:    now,
					ID:           collectionID,
				}); updErr != nil {
					return fmt.Errorf("restore collection cover %d: %w", collectionID, updErr)
				}
				return nil
			}
		}

		if len(toRestore) > 0 {
			if touchErr := q.TouchCollectionUpdatedAt(txCtx, sqlcgen.TouchCollectionUpdatedAtParams{
				UpdatedAt: now,
				ID:        collectionID,
			}); touchErr != nil {
				return fmt.Errorf("touch collection %d: %w", collectionID, touchErr)
			}
		}
		return nil
	}); err != nil {
		return CollectionMeta{}, err
	}

	return s.findCollectionMeta(ctx, collectionID)
}

// ReorderCollectionItems persists a full deterministic order for collectionID's items.
// Valid requested IDs are ordered first, followed by any current members omitted from orderedAssetIDs.
func (s *Session) ReorderCollectionItems(
	ctx context.Context,
	collectionID int64,
	orderedAssetIDs []int64,
) (CollectionMeta, error) {
	if collectionID <= 0 {
		return CollectionMeta{}, ErrCollectionNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return CollectionMeta{}, err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	if err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		if _, getErr := q.GetCollectionByID(txCtx, collectionID); getErr != nil {
			if store.IsNotFound(getErr) {
				return ErrCollectionNotFound
			}
			return fmt.Errorf("get collection %d: %w", collectionID, getErr)
		}

		currentItems, loadErr := loadCollectionItemsTx(txCtx, conn, collectionID)
		if loadErr != nil {
			return loadErr
		}
		if len(currentItems) == 0 {
			return nil
		}

		byID := make(map[int64]collectionItemRow, len(currentItems))
		for _, item := range currentItems {
			byID[item.AssetID] = item
		}

		finalOrder := make([]collectionItemRow, 0, len(currentItems))
		seen := make(map[int64]struct{}, len(currentItems))
		for _, aid := range orderedAssetIDs {
			if _, dup := seen[aid]; dup {
				continue
			}
			row, ok := byID[aid]
			if !ok {
				continue
			}
			seen[aid] = struct{}{}
			finalOrder = append(finalOrder, row)
		}
		for _, item := range currentItems {
			if _, ok := seen[item.AssetID]; ok {
				continue
			}
			finalOrder = append(finalOrder, item)
		}

		changed, err := compactCollectionPositionsTxWithFlag(txCtx, conn, collectionID, finalOrder)
		if err != nil {
			return err
		}
		if changed {
			if touchErr := q.TouchCollectionUpdatedAt(txCtx, sqlcgen.TouchCollectionUpdatedAtParams{
				UpdatedAt: now,
				ID:        collectionID,
			}); touchErr != nil {
				return fmt.Errorf("touch collection %d: %w", collectionID, touchErr)
			}
		}
		return nil
	}); err != nil {
		return CollectionMeta{}, err
	}

	return s.findCollectionMeta(ctx, collectionID)
}

// GetSelectionCollections returns membership counts per collection across assetIDs.
func (s *Session) GetSelectionCollections(ctx context.Context, assetIDs []int64) ([]CollectionMembershipCount, error) {
	if err := s.AcquireJob(); err != nil {
		return nil, err
	}
	defer s.ReleaseJob()

	ids := dedupePositiveIDs(assetIDs)
	if len(ids) == 0 {
		return []CollectionMembershipCount{}, nil
	}

	readDB := s.readStore().DB()
	conn, err := readDB.Conn(ctx)
	if err != nil {
		return nil, fmt.Errorf("acquire read conn: %w", err)
	}
	defer func() {
		_ = conn.Close()
	}()

	type agg struct {
		title     string
		createdAt int64
		count     int64
	}
	totals := make(map[int64]agg)

	for start := 0; start < len(ids); start += sqlIDChunkSize {
		chunk := ids[start:min(len(ids), start+sqlIDChunkSize)]
		placeholders, args := idPlaceholdersAndArgs(chunk)
		// #nosec G201 -- placeholders contains only "?,?" tokens; all IDs are bound as arguments.
		query := fmt.Sprintf(
			`SELECT c.id, c.title, c.created_at, COUNT(*) FROM collection_items ci JOIN collections c ON c.id = ci.collection_id WHERE ci.asset_id IN (%s) GROUP BY c.id, c.title, c.created_at`,
			placeholders,
		)
		rows, err := conn.QueryContext(ctx, query, args...)
		if err != nil {
			return nil, fmt.Errorf("query selection collections: %w", err)
		}
		for rows.Next() {
			var cid, createdAt, cnt int64
			var title string
			if scanErr := rows.Scan(&cid, &title, &createdAt, &cnt); scanErr != nil {
				_ = rows.Close()
				return nil, fmt.Errorf("scan selection collection: %w", scanErr)
			}
			cur := totals[cid]
			cur.title = title
			cur.createdAt = createdAt
			cur.count += cnt
			totals[cid] = cur
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return nil, fmt.Errorf("iterate selection collections: %w", err)
		}
		if err := rows.Close(); err != nil {
			return nil, fmt.Errorf("close selection collections: %w", err)
		}
	}

	type sortable struct {
		entry     CollectionMembershipCount
		createdAt int64
	}
	sortableOut := make([]sortable, 0, len(totals))
	for cid, item := range totals {
		sortableOut = append(sortableOut, sortable{
			entry: CollectionMembershipCount{
				CollectionID: cid,
				Title:        item.title,
				Count:        item.count,
			},
			createdAt: item.createdAt,
		})
	}
	slices.SortFunc(sortableOut, func(a, b sortable) int {
		if a.createdAt != b.createdAt {
			if a.createdAt < b.createdAt {
				return -1
			}
			return 1
		}
		if a.entry.CollectionID < b.entry.CollectionID {
			return -1
		}
		if a.entry.CollectionID > b.entry.CollectionID {
			return 1
		}
		return 0
	})

	out := make([]CollectionMembershipCount, 0, len(sortableOut))
	for _, sItem := range sortableOut {
		out = append(out, sItem.entry)
	}
	return out, nil
}

func (s *Session) findCollectionMeta(ctx context.Context, collectionID int64) (CollectionMeta, error) {
	all, err := listCollectionsWithMeta(ctx, s.readQueries())
	if err != nil {
		return CollectionMeta{}, err
	}
	for _, c := range all {
		if c.ID == collectionID {
			return c, nil
		}
	}
	return CollectionMeta{}, ErrCollectionNotFound
}

func listCollectionsWithMeta(ctx context.Context, q *sqlcgen.Queries) ([]CollectionMeta, error) {
	rows, err := q.ListCollectionsWithMeta(ctx)
	if err != nil {
		return nil, fmt.Errorf("list collections: %w", err)
	}
	out := make([]CollectionMeta, 0, len(rows))
	for _, r := range rows {
		var coverID *int64
		if r.CoverAssetID.Valid {
			v := r.CoverAssetID.Int64
			coverID = &v
		}
		var effCoverID *int64
		if r.EffectiveCoverAssetID.Valid {
			v := r.EffectiveCoverAssetID.Int64
			effCoverID = &v
		}
		out = append(out, CollectionMeta{
			ID:                    r.ID,
			Title:                 r.Title,
			Description:           r.Description,
			CoverAssetID:          coverID,
			EffectiveCoverAssetID: effCoverID,
			CoverUUID:             r.CoverUuid,
			CoverRev:              r.CoverRev,
			CoverThumbhash:        r.CoverThumbhash,
			ItemCount:             r.ItemCount,
			CreatedAt:             r.CreatedAt,
			UpdatedAt:             r.UpdatedAt,
		})
	}
	return out, nil
}

type collectionItemRow struct {
	AssetID  int64
	Position int64
	AddedAt  int64
}

func loadCollectionItemsTx(ctx context.Context, conn *sql.Conn, collectionID int64) ([]collectionItemRow, error) {
	rows, err := conn.QueryContext(
		ctx,
		`SELECT asset_id, position, added_at FROM collection_items WHERE collection_id = ? ORDER BY position ASC, added_at ASC, asset_id ASC`,
		collectionID,
	)
	if err != nil {
		return nil, fmt.Errorf("list collection items %d: %w", collectionID, err)
	}
	defer func() {
		_ = rows.Close()
	}()

	var items []collectionItemRow
	for rows.Next() {
		var item collectionItemRow
		if scanErr := rows.Scan(&item.AssetID, &item.Position, &item.AddedAt); scanErr != nil {
			return nil, fmt.Errorf("scan collection item: %w", scanErr)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate collection items %d: %w", collectionID, err)
	}
	if err := rows.Close(); err != nil {
		return nil, fmt.Errorf("close collection items %d: %w", collectionID, err)
	}
	return items, nil
}

func compactCollectionPositionsTx(
	ctx context.Context,
	conn *sql.Conn,
	collectionID int64,
	ordered []collectionItemRow,
) error {
	_, err := compactCollectionPositionsTxWithFlag(ctx, conn, collectionID, ordered)
	return err
}

func compactCollectionPositionsTxWithFlag(
	ctx context.Context,
	conn *sql.Conn,
	collectionID int64,
	ordered []collectionItemRow,
) (bool, error) {
	var updStmt *sql.Stmt
	changed := false
	for idx, item := range ordered {
		targetPos := int64(idx)
		if item.Position == targetPos {
			continue
		}
		if updStmt == nil {
			var prepErr error
			updStmt, prepErr = conn.PrepareContext(
				ctx,
				`UPDATE collection_items SET position = ? WHERE collection_id = ? AND asset_id = ?`,
			)
			if prepErr != nil {
				return false, fmt.Errorf("prepare update collection item position: %w", prepErr)
			}
			defer func() {
				_ = updStmt.Close()
			}()
		}
		if _, execErr := updStmt.ExecContext(ctx, targetPos, collectionID, item.AssetID); execErr != nil {
			return false, fmt.Errorf("update collection item position (%d, %d): %w", collectionID, item.AssetID, execErr)
		}
		changed = true
	}
	return changed, nil
}
