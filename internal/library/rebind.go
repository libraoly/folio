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

// RebindMissingAsset explicitly rebinds a missing asset to a new path (for
// example when a file was both moved and re-exported between scans), preserving
// uuid, curation metadata, tags, collections, and EXIF overrides.
func (s *Session) RebindMissingAsset(ctx context.Context, prober FileProber, assetID int64, rootID int64, relPath string) error {
	if prober == nil {
		prober = BasicImageProber{}
	}
	if err := s.AcquireJob(); err != nil {
		return err
	}
	defer s.ReleaseJob()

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
		return fmt.Errorf("asset %d is %s, not missing", assetID, existing.Status)
	}

	fullPath := filepath.Join(root.AbsPath, filepath.FromSlash(cleanRel))
	info, err := os.Lstat(fullPath)
	if err != nil {
		return fmt.Errorf("stat target file: %w", err)
	}
	if ShouldIgnore(info.Name(), info.Mode()) || info.IsDir() {
		return fmt.Errorf("target path is ignored or not a regular file: %s", fullPath)
	}
	format, mime, ok := ClassifyFormat(info.Name())
	if !ok {
		return fmt.Errorf("unsupported image format: %s", info.Name())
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

	return s.Store.WithWriteTx(ctx, func(ctx context.Context, q *sqlcgen.Queries) error {
		var override *sqlcgen.AssetExifOverride
		ov, ovErr := q.GetAssetExifOverride(ctx, assetID)
		if ovErr == nil {
			override = &ov
		} else if !store.IsNotFound(ovErr) {
			return fmt.Errorf("get exif override %d: %w", assetID, ovErr)
		}

		capturedAt := ResolveCapturedAt(mtimeNs, probeRes.Exif.CapturedAt, override)
		if err := q.RebindMissingAsset(ctx, sqlcgen.RebindMissingAssetParams{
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
		return q.UpsertAssetExif(ctx, upsertExifParams(assetID, probeRes.Exif))
	})
}
