package library

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

// ErrOutsideIndexedRoots indicates a chosen file or directory does not reside inside any library root.
var ErrOutsideIndexedRoots = errors.New("target path must reside inside an indexed folder")

// ErrNotFile indicates a chosen target path is not a regular file.
var ErrNotFile = errors.New("target path is not a regular file")

// BatchTriagePatch updates rating and/or pick status for a set of assets.
type BatchTriagePatch struct {
	Rating     *int64
	PickStatus *string
}

// AssetTriageEntry records a single asset's rating and pick status for batch restore/undo.
type AssetTriageEntry struct {
	AssetID    int64
	Rating     int64
	PickStatus string
}

// PurgeMissingResult reports which missing asset IDs were removed from the catalog.
type PurgeMissingResult struct {
	PurgedIDs []int64
}

// RelocateMissingResult summarizes relocated assets and any selected IDs that stayed unmatched.
type RelocateMissingResult struct {
	Relocated    []sqlcgen.Asset
	UnmatchedIDs []int64
}

// BatchUpdateTriage updates rating and/or pick_status across assetIDs without firing FTS5 triggers.
func (s *Session) BatchUpdateTriage(ctx context.Context, assetIDs []int64, patch BatchTriagePatch) (int, error) {
	if patch.Rating == nil && patch.PickStatus == nil {
		return 0, nil
	}
	if patch.Rating != nil && (*patch.Rating < 0 || *patch.Rating > 5) {
		return 0, fmt.Errorf("rating %d out of range [0, 5]", *patch.Rating)
	}
	if patch.PickStatus != nil {
		switch *patch.PickStatus {
		case "none", "pick", "reject":
		default:
			return 0, fmt.Errorf("invalid pick status %q", *patch.PickStatus)
		}
	}

	ids := dedupePositiveIDs(assetIDs)
	if len(ids) == 0 {
		return 0, nil
	}

	if err := s.AcquireJob(); err != nil {
		return 0, err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	var updated int64

	if err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, _ *sqlcgen.Queries) error {
		for start := 0; start < len(ids); start += sqlIDChunkSize {
			chunk := ids[start:min(len(ids), start+sqlIDChunkSize)]
			placeholders, idArgs := idPlaceholdersAndArgs(chunk)

			var setClauses []string
			var args []any
			if patch.Rating != nil {
				setClauses = append(setClauses, "rating = ?")
				args = append(args, *patch.Rating)
			}
			if patch.PickStatus != nil {
				setClauses = append(setClauses, "pick_status = ?")
				args = append(args, *patch.PickStatus)
			}
			setClauses = append(setClauses, "updated_at = ?")
			args = append(args, now)
			args = append(args, idArgs...)

			// #nosec G201 -- placeholders and column names are fixed literals; values are bound as parameters.
			query := fmt.Sprintf(`UPDATE assets SET %s WHERE id IN (%s)`, strings.Join(setClauses, ", "), placeholders)
			res, err := conn.ExecContext(txCtx, query, args...)
			if err != nil {
				return fmt.Errorf("batch update triage: %w", err)
			}
			affected, err := res.RowsAffected()
			if err == nil {
				updated += affected
			}
		}
		return nil
	}); err != nil {
		return 0, err
	}

	return int(updated), nil
}

// RestoreAssetsTriage restores heterogeneous per-asset rating and pick_status values in one transaction.
func (s *Session) RestoreAssetsTriage(ctx context.Context, entries []AssetTriageEntry) error {
	if len(entries) == 0 {
		return nil
	}
	for _, e := range entries {
		if e.AssetID <= 0 {
			continue
		}
		if e.Rating < 0 || e.Rating > 5 {
			return fmt.Errorf("rating %d out of range [0, 5]", e.Rating)
		}
		switch e.PickStatus {
		case "none", "pick", "reject":
		default:
			return fmt.Errorf("invalid pick status %q", e.PickStatus)
		}
	}

	if err := s.AcquireJob(); err != nil {
		return err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	return s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, _ *sqlcgen.Queries) error {
		stmt, err := conn.PrepareContext(txCtx, `UPDATE assets SET rating = ?, pick_status = ?, updated_at = ? WHERE id = ?`)
		if err != nil {
			return fmt.Errorf("prepare restore triage: %w", err)
		}
		defer func() {
			_ = stmt.Close()
		}()

		for _, e := range entries {
			if e.AssetID <= 0 {
				continue
			}
			if _, err := stmt.ExecContext(txCtx, e.Rating, e.PickStatus, now, e.AssetID); err != nil {
				return fmt.Errorf("restore triage for asset %d: %w", e.AssetID, err)
			}
		}
		return nil
	})
}

// PurgeMissingAssets permanently deletes catalog records for selected assets whose
// status is 'missing', cleaning orphaned thumbnails without touching online assets or disk files.
func (s *Session) PurgeMissingAssets(ctx context.Context, assetIDs []int64) (PurgeMissingResult, error) {
	ids := dedupePositiveIDs(assetIDs)
	if len(ids) == 0 {
		return PurgeMissingResult{PurgedIDs: []int64{}}, nil
	}

	s.rootOpMu.Lock()
	defer s.rootOpMu.Unlock()

	if err := s.AcquireJob(); err != nil {
		return PurgeMissingResult{}, err
	}
	defer s.ReleaseJob()

	var purgedIDs []int64
	var purgedUUIDs []string

	s.scanCommitMu.Lock()
	err := s.Store.WithWriteTxConn(ctx, func(txCtx context.Context, conn *sql.Conn, _ *sqlcgen.Queries) error {
		for start := 0; start < len(ids); start += sqlIDChunkSize {
			chunk := ids[start:min(len(ids), start+sqlIDChunkSize)]
			placeholders, args := idPlaceholdersAndArgs(chunk)

			// #nosec G201 -- placeholders contains only "?,?" tokens; all IDs are bound as arguments.
			selQuery := fmt.Sprintf(`SELECT id, uuid FROM assets WHERE id IN (%s) AND status = 'missing'`, placeholders)
			rows, err := conn.QueryContext(txCtx, selQuery, args...)
			if err != nil {
				return fmt.Errorf("query missing assets for purge: %w", err)
			}
			var chunkIDs []int64
			for rows.Next() {
				var id int64
				var uuid string
				if scanErr := rows.Scan(&id, &uuid); scanErr != nil {
					_ = rows.Close()
					return fmt.Errorf("scan missing asset for purge: %w", scanErr)
				}
				chunkIDs = append(chunkIDs, id)
				purgedIDs = append(purgedIDs, id)
				purgedUUIDs = append(purgedUUIDs, uuid)
			}
			if err := rows.Err(); err != nil {
				_ = rows.Close()
				return fmt.Errorf("iterate missing assets for purge: %w", err)
			}
			if err := rows.Close(); err != nil {
				return fmt.Errorf("close missing assets rows: %w", err)
			}

			if len(chunkIDs) == 0 {
				continue
			}
			delPh, delArgs := idPlaceholdersAndArgs(chunkIDs)
			// #nosec G201 -- placeholders contains only "?,?" tokens; all IDs are bound as arguments.
			delQuery := fmt.Sprintf(`DELETE FROM assets WHERE id IN (%s) AND status = 'missing'`, delPh)
			if _, err := conn.ExecContext(txCtx, delQuery, delArgs...); err != nil {
				return fmt.Errorf("delete missing assets: %w", err)
			}
		}
		return nil
	})
	s.scanCommitMu.Unlock()
	if err != nil {
		return PurgeMissingResult{}, err
	}

	if purgedIDs == nil {
		purgedIDs = []int64{}
	}
	if s.media != nil && len(purgedUUIDs) > 0 {
		s.media.scheduleOrphanCleanup(nil, purgedUUIDs)
		s.media.refreshThumbhashProgress(true, true)
	}
	return PurgeMissingResult{PurgedIDs: purgedIDs}, nil
}

// RelocateMissingAssetToPath rebinds a single missing asset to an explicit file path
// located inside one of the library's indexed roots.
func (s *Session) RelocateMissingAssetToPath(ctx context.Context, assetID int64, absFilePath string) (sqlcgen.Asset, error) {
	if assetID <= 0 {
		return sqlcgen.Asset{}, ErrAssetNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return sqlcgen.Asset{}, err
	}
	defer s.ReleaseJob()

	resolvedFile, err := canonicalTargetFilePath(absFilePath)
	if err != nil {
		return sqlcgen.Asset{}, err
	}

	roots, err := s.readQueries().ListRoots(ctx)
	if err != nil {
		return sqlcgen.Asset{}, fmt.Errorf("list roots: %w", err)
	}
	targetRoot, relPath, ok := matchContainingRoot(roots, resolvedFile)
	if !ok {
		return sqlcgen.Asset{}, fmt.Errorf("%w: %s", ErrOutsideIndexedRoots, resolvedFile)
	}

	var prober FileProber
	if s.backend != nil {
		prober = NewMediaProber(s.backend)
	}
	if err := s.rebindMissingAsset(ctx, prober, assetID, targetRoot.ID, relPath); err != nil {
		return sqlcgen.Asset{}, err
	}
	updated, err := s.readQueries().GetAssetByID(ctx, assetID)
	if err != nil {
		return sqlcgen.Asset{}, fmt.Errorf("load rebound asset %d: %w", assetID, err)
	}
	return updated, nil
}

// BatchRelocateMissingAssets walks targetDir inside an indexed root and rebinds
// matching missing assets by exact relative path, unique filename, or xxhash tie-break.
func (s *Session) BatchRelocateMissingAssets(ctx context.Context, assetIDs []int64, targetDir string) (RelocateMissingResult, error) {
	ids := dedupePositiveIDs(assetIDs)
	if len(ids) == 0 {
		return RelocateMissingResult{
			Relocated:    []sqlcgen.Asset{},
			UnmatchedIDs: []int64{},
		}, nil
	}

	if err := s.AcquireJob(); err != nil {
		return RelocateMissingResult{}, err
	}
	defer s.ReleaseJob()

	canonDir, err := canonicalExistingDir(targetDir)
	if err != nil {
		return RelocateMissingResult{}, err
	}

	q := s.readQueries()
	roots, err := q.ListRoots(ctx)
	if err != nil {
		return RelocateMissingResult{}, fmt.Errorf("list roots: %w", err)
	}
	targetRoot, _, ok := matchContainingRoot(roots, canonDir)
	if !ok {
		return RelocateMissingResult{}, fmt.Errorf("%w: %s", ErrOutsideIndexedRoots, canonDir)
	}

	missingAssets := make([]sqlcgen.Asset, 0, len(ids))
	for _, id := range ids {
		asset, getErr := q.GetAssetByID(ctx, id)
		if getErr != nil {
			if store.IsNotFound(getErr) {
				continue
			}
			return RelocateMissingResult{}, fmt.Errorf("get asset %d: %w", id, getErr)
		}
		if asset.Status == "missing" {
			missingAssets = append(missingAssets, asset)
		}
	}
	if len(missingAssets) == 0 {
		return RelocateMissingResult{
			Relocated:    []sqlcgen.Asset{},
			UnmatchedIDs: []int64{},
		}, nil
	}

	existingRows, err := q.ListScanAssetsByRoot(ctx, targetRoot.ID)
	if err != nil {
		return RelocateMissingResult{}, fmt.Errorf("list scan assets for root %d: %w", targetRoot.ID, err)
	}
	occupiedRel := make(map[string]int64, len(existingRows))
	for _, r := range existingRows {
		occupiedRel[r.RelPath] = r.ID
	}

	type candidateFile struct {
		relPath  string
		fullPath string
		xxhash   string
		hashed   bool
		claimed  bool
	}
	byRelPath := make(map[string]*candidateFile)
	byLowerName := make(map[string][]*candidateFile)

	walkErr := filepath.WalkDir(canonDir, func(path string, d fs.DirEntry, wErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if wErr != nil {
			if path == canonDir {
				return wErr
			}
			return nil //nolint:nilerr -- skip unreadable sub-entries while scanning relocation folder
		}
		if d.Type()&fs.ModeSymlink != 0 {
			return nil
		}
		if path != canonDir && ShouldIgnore(d.Name(), d.Type()) {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			return nil
		}
		if _, _, supported := ClassifyFormat(d.Name()); !supported {
			return nil
		}
		relNative, relErr := filepath.Rel(targetRoot.AbsPath, path)
		if relErr != nil {
			return relErr
		}
		if !filepath.IsLocal(relNative) || relNative == "." {
			return nil
		}
		relSlash := filepath.ToSlash(relNative)
		cand := &candidateFile{
			relPath:  relSlash,
			fullPath: path,
		}
		byRelPath[relSlash] = cand
		lower := strings.ToLower(d.Name())
		byLowerName[lower] = append(byLowerName[lower], cand)
		return nil
	})
	if walkErr != nil {
		return RelocateMissingResult{}, fmt.Errorf("walk target folder: %w", walkErr)
	}

	isCandidateAvailable := func(cand *candidateFile, assetID int64) bool {
		if cand == nil || cand.claimed {
			return false
		}
		if ownerID, exists := occupiedRel[cand.relPath]; exists && ownerID != assetID {
			return false
		}
		return true
	}

	relocated := make([]sqlcgen.Asset, 0, len(missingAssets))
	unmatched := make([]int64, 0)

	for _, asset := range missingAssets {
		var chosen *candidateFile
		if exact, ok := byRelPath[asset.RelPath]; ok && isCandidateAvailable(exact, asset.ID) {
			chosen = exact
		} else {
			cands := byLowerName[strings.ToLower(asset.Filename)]
			available := make([]*candidateFile, 0, len(cands))
			for _, cand := range cands {
				if isCandidateAvailable(cand, asset.ID) {
					available = append(available, cand)
				}
			}
			if len(available) == 1 {
				chosen = available[0]
			} else if len(available) > 1 {
				var hashMatches []*candidateFile
				for _, cand := range available {
					if !cand.hashed {
						h, _, hErr := HashFile(cand.fullPath)
						if hErr == nil {
							cand.xxhash = h
						}
						cand.hashed = true
					}
					if cand.xxhash != "" && cand.xxhash == asset.Xxhash {
						hashMatches = append(hashMatches, cand)
					}
				}
				if len(hashMatches) == 1 {
					chosen = hashMatches[0]
				}
			}
		}

		if chosen == nil {
			unmatched = append(unmatched, asset.ID)
			continue
		}
		var prober FileProber
		if s.backend != nil {
			prober = NewMediaProber(s.backend)
		}
		if err := s.rebindMissingAsset(ctx, prober, asset.ID, targetRoot.ID, chosen.relPath); err != nil {
			unmatched = append(unmatched, asset.ID)
			continue
		}
		chosen.claimed = true
		occupiedRel[chosen.relPath] = asset.ID
		updated, err := q.GetAssetByID(ctx, asset.ID)
		if err != nil {
			return RelocateMissingResult{}, fmt.Errorf("load rebound asset %d: %w", asset.ID, err)
		}
		relocated = append(relocated, updated)
	}

	return RelocateMissingResult{
		Relocated:    relocated,
		UnmatchedIDs: unmatched,
	}, nil
}

func canonicalTargetFilePath(absFilePath string) (string, error) {
	abs, err := filepath.Abs(absFilePath)
	if err != nil {
		return "", fmt.Errorf("resolve file path: %w", err)
	}
	clean := filepath.Clean(abs)
	info, err := os.Lstat(clean)
	if err != nil {
		return "", fmt.Errorf("stat target file: %w", err)
	}
	if info.IsDir() {
		return "", fmt.Errorf("%w: %s", ErrNotFile, clean)
	}
	parentResolved, err := filepath.EvalSymlinks(filepath.Dir(clean))
	if err != nil {
		return "", fmt.Errorf("resolve parent symlinks: %w", err)
	}
	return filepath.Join(filepath.Clean(parentResolved), filepath.Base(clean)), nil
}

func matchContainingRoot(roots []sqlcgen.Root, target string) (sqlcgen.Root, string, bool) {
	for _, r := range roots {
		if !isAncestorOrEqual(r.AbsPath, target) {
			continue
		}
		rel, err := filepath.Rel(r.AbsPath, target)
		if err != nil {
			continue
		}
		return r, filepath.ToSlash(rel), true
	}
	return sqlcgen.Root{}, "", false
}
