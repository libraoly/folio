package library

import (
	"cmp"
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
	maxTagNameRunes = 64
	sqlIDChunkSize  = 500
)

var (
	// ErrInvalidTagName indicates an empty or overly long tag name.
	ErrInvalidTagName = errors.New("tag name must be between 1 and 64 characters")
	// ErrTagExists indicates a case-insensitive duplicate tag name.
	ErrTagExists = errors.New("tag already exists")
	// ErrTagNotFound indicates the target tag does not exist.
	ErrTagNotFound = errors.New("tag not found")
)

// TagWithCount describes a flat tag and the number of assets carrying it.
type TagWithCount struct {
	ID         int64
	Name       string
	AssetCount int64
}

// SelectionTagCount describes a tag present on at least one asset in a selection.
type SelectionTagCount struct {
	TagID int64
	Name  string
	Count int64
}

// BatchTagDelta records which assets actually gained or lost a specific tag.
type BatchTagDelta struct {
	TagID    int64
	Name     string
	AssetIDs []int64
}

// BatchTagUpdate requests adding named tags and removing tag IDs across assetIDs.
type BatchTagUpdate struct {
	AssetIDs     []int64
	AddNames     []string
	RemoveTagIDs []int64
}

// BatchTagResult summarizes updated library tags, exact per-tag deltas, and selection tag counts.
type BatchTagResult struct {
	Tags          []TagWithCount
	Added         []BatchTagDelta
	Removed       []BatchTagDelta
	SelectionTags []SelectionTagCount
}

// TagRestoreOp describes an exact inverse operation for undoing a batch tag change.
type TagRestoreOp struct {
	TagID          int64
	Name           string
	AddAssetIDs    []int64
	RemoveAssetIDs []int64
}

// NormalizeTagName collapses internal whitespace runs and validates rune length.
func NormalizeTagName(raw string) (string, error) {
	normalized := strings.Join(strings.Fields(raw), " ")
	count := utf8.RuneCountInString(normalized)
	if count == 0 || count > maxTagNameRunes {
		return "", ErrInvalidTagName
	}
	return normalized, nil
}

// ListTags returns all library tags ordered by asset count descending, then name.
func (s *Session) ListTags(ctx context.Context) ([]TagWithCount, error) {
	if err := s.AcquireJob(); err != nil {
		return nil, err
	}
	defer s.ReleaseJob()

	return listTagsWithCounts(ctx, s.readQueries())
}

// CreateTag creates a flat tag or returns an existing case-insensitive match.
func (s *Session) CreateTag(ctx context.Context, rawName string) (TagWithCount, error) {
	name, err := NormalizeTagName(rawName)
	if err != nil {
		return TagWithCount{}, err
	}
	if err := s.AcquireJob(); err != nil {
		return TagWithCount{}, err
	}
	defer s.ReleaseJob()

	var tagID int64
	if err := s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		existing, err := q.ListAllTags(txCtx)
		if err != nil {
			return fmt.Errorf("list tags: %w", err)
		}
		for _, t := range existing {
			if strings.EqualFold(t.Name, name) {
				tagID = t.ID
				return nil
			}
		}
		created, err := q.CreateTag(txCtx, name)
		if err != nil {
			return fmt.Errorf("create tag %q: %w", name, err)
		}
		tagID = created.ID
		return nil
	}); err != nil {
		return TagWithCount{}, err
	}

	tags, err := listTagsWithCounts(ctx, s.readQueries())
	if err != nil {
		return TagWithCount{}, err
	}
	for _, t := range tags {
		if t.ID == tagID {
			return t, nil
		}
	}
	return TagWithCount{}, ErrTagNotFound
}

// RenameTag renames tagID and synchronizes assets.tags_text for tagged assets inside one transaction.
func (s *Session) RenameTag(ctx context.Context, tagID int64, rawName string) (TagWithCount, error) {
	if tagID <= 0 {
		return TagWithCount{}, ErrTagNotFound
	}
	name, err := NormalizeTagName(rawName)
	if err != nil {
		return TagWithCount{}, err
	}
	if err := s.AcquireJob(); err != nil {
		return TagWithCount{}, err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	if err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		cur, err := q.GetTagByID(txCtx, tagID)
		if err != nil {
			if store.IsNotFound(err) {
				return ErrTagNotFound
			}
			return fmt.Errorf("get tag %d: %w", tagID, err)
		}
		all, err := q.ListAllTags(txCtx)
		if err != nil {
			return fmt.Errorf("list tags: %w", err)
		}
		for _, t := range all {
			if t.ID != tagID && strings.EqualFold(t.Name, name) {
				return fmt.Errorf("%w: %s", ErrTagExists, name)
			}
		}
		if cur.Name == name {
			return nil
		}
		if _, err := q.UpdateTagName(txCtx, sqlcgen.UpdateTagNameParams{
			Name: name,
			ID:   tagID,
		}); err != nil {
			return fmt.Errorf("rename tag %d: %w", tagID, err)
		}
		assetIDs, err := q.ListAssetIDsByTagID(txCtx, tagID)
		if err != nil {
			return fmt.Errorf("list asset ids for tag %d: %w", tagID, err)
		}
		return syncAssetsTagsTextTx(txCtx, conn, assetIDs, now)
	}); err != nil {
		return TagWithCount{}, err
	}

	tags, err := listTagsWithCounts(ctx, s.readQueries())
	if err != nil {
		return TagWithCount{}, err
	}
	for _, t := range tags {
		if t.ID == tagID {
			return t, nil
		}
	}
	return TagWithCount{}, ErrTagNotFound
}

// DeleteTag removes tagID and synchronizes assets.tags_text for formerly tagged assets in one transaction.
func (s *Session) DeleteTag(ctx context.Context, tagID int64) error {
	if tagID <= 0 {
		return ErrTagNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	return s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		if _, err := q.GetTagByID(txCtx, tagID); err != nil {
			if store.IsNotFound(err) {
				return ErrTagNotFound
			}
			return fmt.Errorf("get tag %d: %w", tagID, err)
		}
		assetIDs, err := q.ListAssetIDsByTagID(txCtx, tagID)
		if err != nil {
			return fmt.Errorf("list asset ids for tag %d: %w", tagID, err)
		}
		if err := q.DeleteTag(txCtx, tagID); err != nil {
			return fmt.Errorf("delete tag %d: %w", tagID, err)
		}
		return syncAssetsTagsTextTx(txCtx, conn, assetIDs, now)
	})
}

// GetSelectionTags returns tag usage counts across the specified assetIDs.
func (s *Session) GetSelectionTags(ctx context.Context, assetIDs []int64) ([]SelectionTagCount, error) {
	if err := s.AcquireJob(); err != nil {
		return nil, err
	}
	defer s.ReleaseJob()

	ids := dedupePositiveIDs(assetIDs)
	if len(ids) == 0 {
		return []SelectionTagCount{}, nil
	}

	readDB := s.Store.DB()
	if s.ReadStore != nil {
		readDB = s.ReadStore.DB()
	}
	conn, err := readDB.Conn(ctx)
	if err != nil {
		return nil, fmt.Errorf("acquire read conn: %w", err)
	}
	defer func() {
		_ = conn.Close()
	}()

	return querySelectionTagsConn(ctx, conn, ids)
}

// BatchUpdateAssetTags applies tag additions and removals across assetIDs atomically,
// keeping assets.tags_text synchronized and returning exact per-tag deltas for Undo.
func (s *Session) BatchUpdateAssetTags(ctx context.Context, req BatchTagUpdate) (BatchTagResult, error) {
	if err := s.AcquireJob(); err != nil {
		return BatchTagResult{}, err
	}
	defer s.ReleaseJob()

	assetIDs := dedupePositiveIDs(req.AssetIDs)
	removeIDs := dedupePositiveIDs(req.RemoveTagIDs)

	normalizedAdds := make([]string, 0, len(req.AddNames))
	seenAdd := make(map[string]struct{}, len(req.AddNames))
	for _, raw := range req.AddNames {
		name, err := NormalizeTagName(raw)
		if err != nil {
			return BatchTagResult{}, err
		}
		key := strings.ToLower(name)
		if _, ok := seenAdd[key]; ok {
			continue
		}
		seenAdd[key] = struct{}{}
		normalizedAdds = append(normalizedAdds, name)
	}

	var addedDeltas []BatchTagDelta
	var removedDeltas []BatchTagDelta
	now := time.Now().UnixNano()

	if len(assetIDs) > 0 && (len(normalizedAdds) > 0 || len(removeIDs) > 0) {
		if err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
			existingAssetIDs, err := filterExistingAssetIDsTx(txCtx, conn, assetIDs)
			if err != nil {
				return err
			}
			if len(existingAssetIDs) == 0 {
				return nil
			}
			assetIDs = existingAssetIDs

			allTags, err := q.ListAllTags(txCtx)
			if err != nil {
				return fmt.Errorf("list tags: %w", err)
			}
			byFold := make(map[string]sqlcgen.Tag, len(allTags))
			byID := make(map[int64]sqlcgen.Tag, len(allTags))
			for _, t := range allTags {
				byFold[strings.ToLower(t.Name)] = t
				byID[t.ID] = t
			}

			addTags := make([]sqlcgen.Tag, 0, len(normalizedAdds))
			for _, name := range normalizedAdds {
				key := strings.ToLower(name)
				if existing, ok := byFold[key]; ok {
					addTags = append(addTags, existing)
					continue
				}
				created, err := q.CreateTag(txCtx, name)
				if err != nil {
					return fmt.Errorf("create tag %q: %w", name, err)
				}
				byFold[key] = created
				byID[created.ID] = created
				addTags = append(addTags, created)
			}

			removeSet := make(map[int64]struct{}, len(removeIDs))
			for _, id := range removeIDs {
				if _, ok := byID[id]; ok {
					removeSet[id] = struct{}{}
				}
			}

			// If the same tag appears in both add and remove, add wins.
			filteredAdds := make([]sqlcgen.Tag, 0, len(addTags))
			addIDSet := make(map[int64]struct{}, len(addTags))
			for _, t := range addTags {
				if _, dup := addIDSet[t.ID]; dup {
					continue
				}
				addIDSet[t.ID] = struct{}{}
				delete(removeSet, t.ID)
				filteredAdds = append(filteredAdds, t)
			}

			involvedTagIDs := make([]int64, 0, len(filteredAdds)+len(removeSet))
			for _, t := range filteredAdds {
				involvedTagIDs = append(involvedTagIDs, t.ID)
			}
			for id := range removeSet {
				involvedTagIDs = append(involvedTagIDs, id)
			}
			if len(involvedTagIDs) == 0 {
				return nil
			}

			presentPairs, err := loadAssetTagPairsTx(txCtx, conn, assetIDs, involvedTagIDs)
			if err != nil {
				return err
			}

			touchedAssets := make(map[int64]struct{})
			if len(filteredAdds) > 0 {
				insStmt, err := conn.PrepareContext(txCtx, `INSERT OR IGNORE INTO asset_tags (asset_id, tag_id) VALUES (?, ?)`)
				if err != nil {
					return fmt.Errorf("prepare insert asset_tags: %w", err)
				}
				defer func() {
					_ = insStmt.Close()
				}()

				for _, t := range filteredAdds {
					var deltaIDs []int64
					for _, aid := range assetIDs {
						if _, has := presentPairs[assetTagKey{assetID: aid, tagID: t.ID}]; has {
							continue
						}
						if _, err := insStmt.ExecContext(txCtx, aid, t.ID); err != nil {
							return fmt.Errorf("insert asset_tag (%d, %d): %w", aid, t.ID, err)
						}
						deltaIDs = append(deltaIDs, aid)
						touchedAssets[aid] = struct{}{}
					}
					if len(deltaIDs) > 0 {
						addedDeltas = append(addedDeltas, BatchTagDelta{
							TagID:    t.ID,
							Name:     t.Name,
							AssetIDs: deltaIDs,
						})
					}
				}
			}

			if len(removeSet) > 0 {
				delStmt, err := conn.PrepareContext(txCtx, `DELETE FROM asset_tags WHERE asset_id = ? AND tag_id = ?`)
				if err != nil {
					return fmt.Errorf("prepare delete asset_tags: %w", err)
				}
				defer func() {
					_ = delStmt.Close()
				}()

				sortedRemoveIDs := make([]int64, 0, len(removeSet))
				for id := range removeSet {
					sortedRemoveIDs = append(sortedRemoveIDs, id)
				}
				slices.Sort(sortedRemoveIDs)

				for _, tid := range sortedRemoveIDs {
					var deltaIDs []int64
					for _, aid := range assetIDs {
						if _, has := presentPairs[assetTagKey{assetID: aid, tagID: tid}]; !has {
							continue
						}
						if _, err := delStmt.ExecContext(txCtx, aid, tid); err != nil {
							return fmt.Errorf("delete asset_tag (%d, %d): %w", aid, tid, err)
						}
						deltaIDs = append(deltaIDs, aid)
						touchedAssets[aid] = struct{}{}
					}
					if len(deltaIDs) > 0 {
						removedDeltas = append(removedDeltas, BatchTagDelta{
							TagID:    tid,
							Name:     byID[tid].Name,
							AssetIDs: deltaIDs,
						})
					}
				}
			}

			if len(touchedAssets) == 0 {
				return nil
			}
			touchedList := make([]int64, 0, len(touchedAssets))
			for aid := range touchedAssets {
				touchedList = append(touchedList, aid)
			}
			return syncAssetsTagsTextTx(txCtx, conn, touchedList, now)
		}); err != nil {
			return BatchTagResult{}, err
		}
	}

	tags, err := listTagsWithCounts(ctx, s.readQueries())
	if err != nil {
		return BatchTagResult{}, err
	}
	selTags := []SelectionTagCount{}
	if len(assetIDs) > 0 {
		readDB := s.Store.DB()
		if s.ReadStore != nil {
			readDB = s.ReadStore.DB()
		}
		conn, err := readDB.Conn(ctx)
		if err != nil {
			return BatchTagResult{}, fmt.Errorf("acquire read conn: %w", err)
		}
		selTags, err = querySelectionTagsConn(ctx, conn, assetIDs)
		_ = conn.Close()
		if err != nil {
			return BatchTagResult{}, err
		}
	}

	if addedDeltas == nil {
		addedDeltas = []BatchTagDelta{}
	}
	if removedDeltas == nil {
		removedDeltas = []BatchTagDelta{}
	}

	return BatchTagResult{
		Tags:          tags,
		Added:         addedDeltas,
		Removed:       removedDeltas,
		SelectionTags: selTags,
	}, nil
}

// RestoreAssetTags replays exact tag add/remove deltas (for batch Undo) in one transaction.
func (s *Session) RestoreAssetTags(ctx context.Context, ops []TagRestoreOp) ([]TagWithCount, error) {
	if err := s.AcquireJob(); err != nil {
		return nil, err
	}
	defer s.ReleaseJob()

	if len(ops) == 0 {
		return listTagsWithCounts(ctx, s.readQueries())
	}

	now := time.Now().UnixNano()
	if err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, q *sqlcgen.Queries) error {
		allTags, err := q.ListAllTags(txCtx)
		if err != nil {
			return fmt.Errorf("list tags: %w", err)
		}
		byID := make(map[int64]sqlcgen.Tag, len(allTags))
		byFold := make(map[string]sqlcgen.Tag, len(allTags))
		for _, t := range allTags {
			byID[t.ID] = t
			byFold[strings.ToLower(t.Name)] = t
		}

		insStmt, err := conn.PrepareContext(txCtx, `INSERT OR IGNORE INTO asset_tags (asset_id, tag_id) VALUES (?, ?)`)
		if err != nil {
			return fmt.Errorf("prepare insert asset_tags: %w", err)
		}
		defer func() {
			_ = insStmt.Close()
		}()

		delStmt, err := conn.PrepareContext(txCtx, `DELETE FROM asset_tags WHERE asset_id = ? AND tag_id = ?`)
		if err != nil {
			return fmt.Errorf("prepare delete asset_tags: %w", err)
		}
		defer func() {
			_ = delStmt.Close()
		}()

		touched := make(map[int64]struct{})
		for _, op := range ops {
			addIDs := dedupePositiveIDs(op.AddAssetIDs)
			removeIDs := dedupePositiveIDs(op.RemoveAssetIDs)
			if len(addIDs) == 0 && len(removeIDs) == 0 {
				continue
			}

			var targetTagID int64
			if existing, ok := byID[op.TagID]; ok {
				targetTagID = existing.ID
			} else if op.Name != "" {
				name, normErr := NormalizeTagName(op.Name)
				if normErr != nil {
					return normErr
				}
				if existing, ok := byFold[strings.ToLower(name)]; ok {
					targetTagID = existing.ID
				} else if len(addIDs) > 0 {
					created, createErr := q.CreateTag(txCtx, name)
					if createErr != nil {
						return fmt.Errorf("recreate tag %q: %w", name, createErr)
					}
					byID[created.ID] = created
					byFold[strings.ToLower(created.Name)] = created
					targetTagID = created.ID
				}
			}
			if targetTagID == 0 {
				continue
			}

			if len(addIDs) > 0 {
				validAdds, err := filterExistingAssetIDsTx(txCtx, conn, addIDs)
				if err != nil {
					return err
				}
				for _, aid := range validAdds {
					if _, err := insStmt.ExecContext(txCtx, aid, targetTagID); err != nil {
						return fmt.Errorf("restore insert asset_tag (%d, %d): %w", aid, targetTagID, err)
					}
					touched[aid] = struct{}{}
				}
			}
			for _, aid := range removeIDs {
				if _, err := delStmt.ExecContext(txCtx, aid, targetTagID); err != nil {
					return fmt.Errorf("restore delete asset_tag (%d, %d): %w", aid, targetTagID, err)
				}
				touched[aid] = struct{}{}
			}
		}

		if len(touched) == 0 {
			return nil
		}
		touchedList := make([]int64, 0, len(touched))
		for aid := range touched {
			touchedList = append(touchedList, aid)
		}
		return syncAssetsTagsTextTx(txCtx, conn, touchedList, now)
	}); err != nil {
		return nil, err
	}

	return listTagsWithCounts(ctx, s.readQueries())
}

type assetTagKey struct {
	assetID int64
	tagID   int64
}

func listTagsWithCounts(ctx context.Context, q *sqlcgen.Queries) ([]TagWithCount, error) {
	rows, err := q.ListTagsWithCounts(ctx)
	if err != nil {
		return nil, fmt.Errorf("list tags with counts: %w", err)
	}
	out := make([]TagWithCount, 0, len(rows))
	for _, r := range rows {
		out = append(out, TagWithCount{
			ID:         r.ID,
			Name:       r.Name,
			AssetCount: r.AssetCount,
		})
	}
	return out, nil
}

func syncAssetsTagsTextTx(ctx context.Context, conn *sql.Conn, assetIDs []int64, now int64) error {
	ids := dedupePositiveIDs(assetIDs)
	if len(ids) == 0 {
		return nil
	}

	updateStmt, err := conn.PrepareContext(ctx, `UPDATE assets SET tags_text = ?, updated_at = ? WHERE id = ?`)
	if err != nil {
		return fmt.Errorf("prepare update tags_text: %w", err)
	}
	defer func() {
		_ = updateStmt.Close()
	}()

	for start := 0; start < len(ids); start += sqlIDChunkSize {
		chunk := ids[start:min(len(ids), start+sqlIDChunkSize)]
		placeholders, args := idPlaceholdersAndArgs(chunk)

		// #nosec G201 -- placeholders contains only "?,?" tokens; all IDs are bound as arguments.
		curQuery := fmt.Sprintf(`SELECT id, tags_text FROM assets WHERE id IN (%s)`, placeholders)
		curRows, err := conn.QueryContext(ctx, curQuery, args...)
		if err != nil {
			return fmt.Errorf("query asset tags_text: %w", err)
		}
		currentText := make(map[int64]string, len(chunk))
		for curRows.Next() {
			var id int64
			var text string
			if scanErr := curRows.Scan(&id, &text); scanErr != nil {
				_ = curRows.Close()
				return fmt.Errorf("scan asset tags_text: %w", scanErr)
			}
			currentText[id] = text
		}
		if err := curRows.Err(); err != nil {
			_ = curRows.Close()
			return fmt.Errorf("iterate asset tags_text: %w", err)
		}
		if err := curRows.Close(); err != nil {
			return fmt.Errorf("close asset tags_text rows: %w", err)
		}

		// #nosec G201 -- placeholders contains only "?,?" tokens; all IDs are bound as arguments.
		tagQuery := fmt.Sprintf(
			`SELECT at.asset_id, t.name FROM asset_tags at JOIN tags t ON t.id = at.tag_id WHERE at.asset_id IN (%s)`,
			placeholders,
		)
		tagRows, err := conn.QueryContext(ctx, tagQuery, args...)
		if err != nil {
			return fmt.Errorf("query asset tag names: %w", err)
		}
		namesByAsset := make(map[int64][]string, len(chunk))
		for tagRows.Next() {
			var aid int64
			var name string
			if scanErr := tagRows.Scan(&aid, &name); scanErr != nil {
				_ = tagRows.Close()
				return fmt.Errorf("scan asset tag name: %w", scanErr)
			}
			namesByAsset[aid] = append(namesByAsset[aid], name)
		}
		if err := tagRows.Err(); err != nil {
			_ = tagRows.Close()
			return fmt.Errorf("iterate asset tag names: %w", err)
		}
		if err := tagRows.Close(); err != nil {
			return fmt.Errorf("close asset tag name rows: %w", err)
		}

		for aid, prevText := range currentText {
			names := namesByAsset[aid]
			slices.SortFunc(names, func(a, b string) int {
				if c := cmp.Compare(strings.ToLower(a), strings.ToLower(b)); c != 0 {
					return c
				}
				return cmp.Compare(a, b)
			})
			nextText := strings.Join(names, " ")
			if nextText == prevText {
				continue
			}
			if _, err := updateStmt.ExecContext(ctx, nextText, now, aid); err != nil {
				return fmt.Errorf("update tags_text for asset %d: %w", aid, err)
			}
		}
	}

	return nil
}

func querySelectionTagsConn(ctx context.Context, conn *sql.Conn, ids []int64) ([]SelectionTagCount, error) {
	type agg struct {
		name  string
		count int64
	}
	totals := make(map[int64]agg)

	for start := 0; start < len(ids); start += sqlIDChunkSize {
		chunk := ids[start:min(len(ids), start+sqlIDChunkSize)]
		placeholders, args := idPlaceholdersAndArgs(chunk)
		// #nosec G201 -- placeholders contains only "?,?" tokens; all IDs are bound as arguments.
		query := fmt.Sprintf(
			`SELECT t.id, t.name, COUNT(*) FROM asset_tags at JOIN tags t ON t.id = at.tag_id WHERE at.asset_id IN (%s) GROUP BY t.id, t.name`,
			placeholders,
		)
		rows, err := conn.QueryContext(ctx, query, args...)
		if err != nil {
			return nil, fmt.Errorf("query selection tags: %w", err)
		}
		for rows.Next() {
			var tid int64
			var name string
			var cnt int64
			if scanErr := rows.Scan(&tid, &name, &cnt); scanErr != nil {
				_ = rows.Close()
				return nil, fmt.Errorf("scan selection tag: %w", scanErr)
			}
			cur := totals[tid]
			cur.name = name
			cur.count += cnt
			totals[tid] = cur
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return nil, fmt.Errorf("iterate selection tags: %w", err)
		}
		if err := rows.Close(); err != nil {
			return nil, fmt.Errorf("close selection tags: %w", err)
		}
	}

	out := make([]SelectionTagCount, 0, len(totals))
	for tid, item := range totals {
		out = append(out, SelectionTagCount{
			TagID: tid,
			Name:  item.name,
			Count: item.count,
		})
	}
	slices.SortFunc(out, func(a, b SelectionTagCount) int {
		if c := cmp.Compare(b.Count, a.Count); c != 0 {
			return c
		}
		if c := cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)); c != 0 {
			return c
		}
		return cmp.Compare(a.Name, b.Name)
	})
	return out, nil
}

func filterExistingAssetIDsTx(ctx context.Context, conn *sql.Conn, ids []int64) ([]int64, error) {
	exists := make(map[int64]struct{}, len(ids))
	for start := 0; start < len(ids); start += sqlIDChunkSize {
		chunk := ids[start:min(len(ids), start+sqlIDChunkSize)]
		placeholders, args := idPlaceholdersAndArgs(chunk)
		// #nosec G201 -- placeholders contains only "?,?" tokens; all IDs are bound as arguments.
		query := fmt.Sprintf(`SELECT id FROM assets WHERE id IN (%s)`, placeholders)
		rows, err := conn.QueryContext(ctx, query, args...)
		if err != nil {
			return nil, fmt.Errorf("query existing assets: %w", err)
		}
		for rows.Next() {
			var id int64
			if scanErr := rows.Scan(&id); scanErr != nil {
				_ = rows.Close()
				return nil, fmt.Errorf("scan existing asset id: %w", scanErr)
			}
			exists[id] = struct{}{}
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return nil, fmt.Errorf("iterate existing assets: %w", err)
		}
		if err := rows.Close(); err != nil {
			return nil, fmt.Errorf("close existing assets: %w", err)
		}
	}
	out := make([]int64, 0, len(exists))
	for _, id := range ids {
		if _, ok := exists[id]; ok {
			out = append(out, id)
		}
	}
	return out, nil
}

func loadAssetTagPairsTx(ctx context.Context, conn *sql.Conn, assetIDs []int64, tagIDs []int64) (map[assetTagKey]struct{}, error) {
	present := make(map[assetTagKey]struct{})
	if len(assetIDs) == 0 || len(tagIDs) == 0 {
		return present, nil
	}
	tagPh, tagArgs := idPlaceholdersAndArgs(tagIDs)
	for start := 0; start < len(assetIDs); start += sqlIDChunkSize {
		chunk := assetIDs[start:min(len(assetIDs), start+sqlIDChunkSize)]
		assetPh, assetArgs := idPlaceholdersAndArgs(chunk)
		args := make([]any, 0, len(assetArgs)+len(tagArgs))
		args = append(args, assetArgs...)
		args = append(args, tagArgs...)

		// #nosec G201 -- placeholders contain only "?,?" tokens; all IDs are bound as arguments.
		query := fmt.Sprintf(
			`SELECT asset_id, tag_id FROM asset_tags WHERE asset_id IN (%s) AND tag_id IN (%s)`,
			assetPh,
			tagPh,
		)
		rows, err := conn.QueryContext(ctx, query, args...)
		if err != nil {
			return nil, fmt.Errorf("query existing asset_tags: %w", err)
		}
		for rows.Next() {
			var aid, tid int64
			if scanErr := rows.Scan(&aid, &tid); scanErr != nil {
				_ = rows.Close()
				return nil, fmt.Errorf("scan asset_tag pair: %w", scanErr)
			}
			present[assetTagKey{assetID: aid, tagID: tid}] = struct{}{}
		}
		if err := rows.Err(); err != nil {
			_ = rows.Close()
			return nil, fmt.Errorf("iterate existing asset_tags: %w", err)
		}
		if err := rows.Close(); err != nil {
			return nil, fmt.Errorf("close existing asset_tags: %w", err)
		}
	}
	return present, nil
}

func dedupePositiveIDs(ids []int64) []int64 {
	if len(ids) == 0 {
		return nil
	}
	seen := make(map[int64]struct{}, len(ids))
	out := make([]int64, 0, len(ids))
	for _, id := range ids {
		if id <= 0 {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	return out
}

func idPlaceholdersAndArgs(ids []int64) (string, []any) {
	if len(ids) == 0 {
		return "", nil
	}
	var b strings.Builder
	args := make([]any, len(ids))
	for i, id := range ids {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteByte('?')
		args[i] = id
	}
	return b.String(), args
}
