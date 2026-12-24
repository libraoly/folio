package library

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

// ErrAssetPathConflict indicates that another indexed asset already occupies the target root and relative path.
var ErrAssetPathConflict = errors.New("target file is already indexed in this library")

// ErrUnsupportedFormat indicates that a file extension is not a supported photo format.
var ErrUnsupportedFormat = errors.New("unsupported image format")

// ErrAssetNotMissing indicates that an asset is not in missing status.
var ErrAssetNotMissing = errors.New("asset is not missing")

// RebindMissingAsset explicitly rebinds a missing asset to a new path (for
// example when a file was both moved and re-exported between scans), preserving
// uuid, curation metadata, tags, collections, and EXIF overrides.
func (s *Session) RebindMissingAsset(ctx context.Context, prober FileProber, assetID int64, rootID int64, relPath string) error {
	if err := s.AcquireJob(); err != nil {
		return err
	}
	defer s.ReleaseJob()

	return s.rebindMissingAsset(ctx, prober, assetID, rootID, relPath)
}

func (s *Session) rebindMissingAsset(ctx context.Context, prober FileProber, assetID int64, rootID int64, relPath string) error {
	if prober == nil {
		prober = BasicImageProber{}
	}

	cleanRel := filepath.ToSlash(filepath.Clean(relPath))
	if !filepath.IsLocal(filepath.FromSlash(cleanRel)) || cleanRel == "." {
		return fmt.Errorf("invalid relative path: %q", relPath)
	}

	root, err := s.readQueries().GetRoot(ctx, rootID)
	if err != nil {
		return fmt.Errorf("get target root %d: %w", rootID, err)
	}
	existing, err := s.readQueries().GetAssetByID(ctx, assetID)
	if err != nil {
		return fmt.Errorf("get asset %d: %w", assetID, err)
	}
	if existing.Status != "missing" {
		return fmt.Errorf("%w: asset %d is %s", ErrAssetNotMissing, assetID, existing.Status)
	}

	fullPath := filepath.Join(root.AbsPath, filepath.FromSlash(cleanRel))
	info, err := os.Lstat(fullPath)
	if err != nil {
		return fmt.Errorf("stat target file: %w", err)
	}
	if ShouldIgnore(info.Name(), info.Mode()) || info.IsDir() {
		return fmt.Errorf("%w: %s", ErrNotFile, fullPath)
	}
	format, mime, ok := ClassifyFormat(info.Name())
	if !ok {
		return fmt.Errorf("%w: %s", ErrUnsupportedFormat, info.Name())
	}

	hashHex, size, err := HashFile(fullPath)
	if err != nil {
		return err
	}
	probeRes, err := prober.Probe(ctx, fullPath, format)
	if err != nil {
		return err
	}
	if probeRes.Orientation < 1 || probeRes.Orientation > 8 {
		probeRes.Orientation = 1
	}

	now := time.Now().UnixNano()
	mtimeNs := info.ModTime().UnixNano()

	if err := s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		conflict, cErr := q.GetAssetByRootRelPath(txCtx, sqlcgen.GetAssetByRootRelPathParams{
			RootID:  rootID,
			RelPath: cleanRel,
		})
		if cErr == nil && conflict.ID != assetID {
			return fmt.Errorf("%w: %s", ErrAssetPathConflict, cleanRel)
		}
		if cErr != nil && !store.IsNotFound(cErr) {
			return fmt.Errorf("check target path %s: %w", cleanRel, cErr)
		}

		var override *sqlcgen.AssetExifOverride
		ov, ovErr := q.GetAssetExifOverride(txCtx, assetID)
		if ovErr == nil {
			override = &ov
		} else if !store.IsNotFound(ovErr) {
			return fmt.Errorf("get exif override %d: %w", assetID, ovErr)
		}

		capturedAt := ResolveCapturedAt(mtimeNs, probeRes.Exif.CapturedAt, override)
		if err := q.RebindMissingAsset(txCtx, sqlcgen.RebindMissingAssetParams{
			RootID:      rootID,
			RelPath:     cleanRel,
			Filename:    info.Name(),
			Format:      format,
			Mime:        mime,
			SizeBytes:   size,
			MtimeNs:     mtimeNs,
			Xxhash:      hashHex,
			Width:       probeRes.Width,
			Height:      probeRes.Height,
			Orientation: probeRes.Orientation,
			Thumbhash:   probeRes.Thumbhash,
			CapturedAt:  capturedAt,
			UpdatedAt:   now,
			ID:          assetID,
		}); err != nil {
			return fmt.Errorf("rebind missing asset %d: %w", assetID, err)
		}
		return q.UpsertAssetExif(txCtx, upsertExifParams(assetID, probeRes.Exif))
	}); err != nil {
		return err
	}

	if s.media != nil {
		if s.media.cache != nil {
			_ = s.media.cache.InvalidateAsset(existing.Uuid)
		}
		s.media.refreshThumbhashProgress(true, true)
	}
	return nil
}
