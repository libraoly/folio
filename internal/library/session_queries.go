package library

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"path/filepath"
	"strconv"
	"time"

	"folio/internal/export"
	"folio/internal/store"
	"folio/internal/store/sqlcgen"

	"golang.org/x/sync/errgroup"
)

// ErrAssetNotFound indicates that an asset does not exist, does not match the
// requested revision, is offline, or has an invalid relative path.
var ErrAssetNotFound = errors.New("asset not found")

// CatalogSnapshot captures the current root list with counts, tags, facets, and library totals.
type CatalogSnapshot struct {
	Roots        []sqlcgen.ListRootsWithCountsRow
	Tags         []sqlcgen.ListTagsWithCountsRow
	Collections  []CollectionMeta
	Formats      []store.FormatFacet
	Years        []store.YearFacet
	TotalOnline  int64
	TotalMissing int64
}

func (s *Session) readStore() *store.Store {
	if s.ReadStore != nil {
		return s.ReadStore
	}
	return s.Store
}

// ThumbSource pairs an online asset's minimal identity and cache fields with its
// resolved absolute source file path.
type ThumbSource struct {
	AssetID     int64
	UUID        string
	Rev         int64
	RootID      int64
	Format      string
	SizeBytes   int64
	Width       int
	Height      int
	Orientation int
	ColorSpace  string
	Thumbhash   string
	SourcePath  string
}

// CatalogSnapshot returns root counts, tags, facet options, and aggregate online/missing counts for the session.
func (s *Session) CatalogSnapshot(ctx context.Context) (CatalogSnapshot, error) {
	if err := s.AcquireJob(); err != nil {
		return CatalogSnapshot{}, err
	}
	defer s.ReleaseJob()

	var (
		roots       []sqlcgen.ListRootsWithCountsRow
		tags        []sqlcgen.ListTagsWithCountsRow
		collections []CollectionMeta
		facets      store.FacetOptions
	)

	g, gCtx := errgroup.WithContext(ctx)
	g.Go(func() error {
		var err error
		roots, err = s.readQueries().ListRootsWithCounts(gCtx)
		if err != nil {
			return fmt.Errorf("list roots: %w", err)
		}
		return nil
	})
	g.Go(func() error {
		var err error
		tags, err = s.readQueries().ListTagsWithCounts(gCtx)
		if err != nil {
			return fmt.Errorf("list tags: %w", err)
		}
		return nil
	})
	g.Go(func() error {
		var err error
		collections, err = listCollectionsWithMeta(gCtx, s.readQueries())
		return err
	})
	g.Go(func() error {
		var err error
		facets, err = s.readStore().ListFacetOptions(gCtx, time.Local)
		if err != nil {
			return fmt.Errorf("list facet options: %w", err)
		}
		return nil
	})
	if err := g.Wait(); err != nil {
		return CatalogSnapshot{}, err
	}

	var totalOnline, totalMissing int64
	for _, r := range roots {
		totalOnline += r.OnlineCount
		totalMissing += r.MissingCount
	}
	return CatalogSnapshot{
		Roots:        roots,
		Tags:         tags,
		Collections:  collections,
		Formats:      facets.Formats,
		Years:        facets.Years,
		TotalOnline:  totalOnline,
		TotalMissing: totalMissing,
	}, nil
}

// QueryAssets returns narrow grid-projection rows matching filter ordered by captured_at DESC, id DESC.
func (s *Session) QueryAssets(ctx context.Context, filter store.AssetFilter) ([]sqlcgen.ListGridAssetsRow, error) {
	if err := s.AcquireJob(); err != nil {
		return nil, err
	}
	defer s.ReleaseJob()

	rows, err := s.readStore().QueryGridAssets(ctx, filter)
	if err != nil {
		return nil, fmt.Errorf("query assets: %w", err)
	}
	return rows, nil
}

// ResolveThumbSource resolves an online asset and its source file path for the
// given UUID and revision. Callers must already hold AcquireThumbServeJob.
func (s *Session) ResolveThumbSource(ctx context.Context, assetUUID string, rev int64) (ThumbSource, error) {
	row, err := s.readQueries().GetThumbSourceByUUID(ctx, assetUUID)
	if err != nil {
		if store.IsNotFound(err) {
			return ThumbSource{}, ErrAssetNotFound
		}
		return ThumbSource{}, fmt.Errorf("lookup asset %s: %w", assetUUID, err)
	}
	if row.Rev != rev || row.Status != "online" {
		return ThumbSource{}, ErrAssetNotFound
	}
	if row.RootStatus != "online" {
		return ThumbSource{}, ErrRootUnavailable
	}

	relNative := filepath.FromSlash(row.RelPath)
	if !filepath.IsLocal(relNative) || relNative == "." {
		return ThumbSource{}, ErrAssetNotFound
	}

	return ThumbSource{
		AssetID:     row.ID,
		UUID:        row.Uuid,
		Rev:         row.Rev,
		RootID:      row.RootID,
		Format:      row.Format,
		SizeBytes:   row.SizeBytes,
		Width:       int(row.Width),
		Height:      int(row.Height),
		Orientation: int(row.Orientation),
		ColorSpace:  row.ColorSpace.String,
		Thumbhash:   row.Thumbhash,
		SourcePath:  filepath.Join(row.RootAbsPath, relNative),
	}, nil
}

// ExportPreviewSource carries everything needed to render an export preview
// (watermark + EXIF frame) matching the full-resolution export pipeline.
type ExportPreviewSource struct {
	ThumbSource
	Title           string
	Exif            export.ExifMetadata
	ExifFingerprint string
}

// ResolveExportPreviewSource resolves the source file, title, and strictly resolved
// EXIF metadata for assetUUID at rev. Callers must already hold AcquireThumbServeJob.
func (s *Session) ResolveExportPreviewSource(ctx context.Context, assetUUID string, rev int64) (ExportPreviewSource, error) {
	row, err := s.readQueries().GetExportPreviewSourceByUUID(ctx, assetUUID)
	if err != nil {
		if store.IsNotFound(err) {
			return ExportPreviewSource{}, ErrAssetNotFound
		}
		return ExportPreviewSource{}, fmt.Errorf("lookup export preview asset %s: %w", assetUUID, err)
	}
	if row.Rev != rev || row.Status != "online" {
		return ExportPreviewSource{}, ErrAssetNotFound
	}
	if row.RootStatus != "online" {
		return ExportPreviewSource{}, ErrRootUnavailable
	}

	relNative := filepath.FromSlash(row.RelPath)
	if !filepath.IsLocal(relNative) || relNative == "." {
		return ExportPreviewSource{}, ErrAssetNotFound
	}

	exifMeta := resolveEffectiveExportExifFromRow(store.ExportAssetRow{
		ExifMake:            row.ExifMake,
		ExifModel:           row.ExifModel,
		ExifLensModel:       row.ExifLensModel,
		ExifFocalLengthMM:   row.ExifFocalLengthMm,
		ExifFocalLength35MM: row.ExifFocalLength35mm,
		ExifAperture:        row.ExifAperture,
		ExifShutterSpeed:    row.ExifShutterSpeed,
		ExifISO:             row.ExifIso,
		ExifExposureBias:    row.ExifExposureBias,
		ExifCapturedAt:      row.ExifCapturedAt,
		OvMake:              row.OvMake,
		OvModel:             row.OvModel,
		OvLensModel:         row.OvLensModel,
		OvFocalLengthMM:     row.OvFocalLengthMm,
		OvFocalLength35MM:   row.OvFocalLength35mm,
		OvAperture:          row.OvAperture,
		OvShutterSpeed:      row.OvShutterSpeed,
		OvISO:               row.OvIso,
		OvExposureBias:      row.OvExposureBias,
		OvCapturedAt:        row.OvCapturedAt,
		OvClearedFields:     row.OvClearedFields,
	})

	return ExportPreviewSource{
		ThumbSource: ThumbSource{
			AssetID:     row.ID,
			UUID:        row.Uuid,
			Rev:         row.Rev,
			RootID:      row.RootID,
			Format:      row.Format,
			SizeBytes:   row.SizeBytes,
			Width:       int(row.Width),
			Height:      int(row.Height),
			Orientation: int(row.Orientation),
			ColorSpace:  row.ColorSpace.String,
			Thumbhash:   row.Thumbhash,
			SourcePath:  filepath.Join(row.RootAbsPath, relNative),
		},
		Title:           row.Title,
		Exif:            exifMeta,
		ExifFingerprint: fingerprintExportExif(row.Title, exifMeta),
	}, nil
}

// ExportCollectionPreview returns the first online asset in collectionID (in manual
// order) and whether all online assets in the collection are JPEG.
func (s *Session) ExportCollectionPreview(ctx context.Context, collectionID int64) (first *sqlcgen.ListGridAssetsRow, allJPEG bool, err error) {
	if collectionID <= 0 {
		return nil, false, ErrCollectionNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return nil, false, err
	}
	defer s.ReleaseJob()

	rows, err := s.readQueries().ListOnlineCollectionAssets(ctx, collectionID)
	if err != nil {
		return nil, false, fmt.Errorf("list online collection asset: %w", err)
	}
	if len(rows) == 0 {
		return nil, false, nil
	}
	readSt := s.ReadStore
	if readSt == nil {
		readSt = s.Store
	}
	hasNonJPEG, err := readSt.CollectionHasNonJPEGOnlineAsset(ctx, collectionID)
	if err != nil {
		return nil, false, err
	}
	r := sqlcgen.ListGridAssetsRow(rows[0])
	return &r, !hasNonJPEG, nil
}

// ResolveAssetExportExif returns the title and strictly resolved EXIF metadata
// for assetID (used to show effective frame metadata in the Export dialog).
func (s *Session) ResolveAssetExportExif(ctx context.Context, assetID int64) (title string, exif export.ExifMetadata, err error) {
	if assetID <= 0 {
		return "", export.ExifMetadata{}, ErrAssetNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return "", export.ExifMetadata{}, err
	}
	defer s.ReleaseJob()

	assetRow, err := s.readQueries().GetAssetByID(ctx, assetID)
	if err != nil {
		if store.IsNotFound(err) {
			return "", export.ExifMetadata{}, ErrAssetNotFound
		}
		return "", export.ExifMetadata{}, fmt.Errorf("get asset %d: %w", assetID, err)
	}
	exifMeta, _, err := s.loadEffectiveExifAndFingerprint(ctx, assetID, assetRow.Title)
	if err != nil {
		return "", export.ExifMetadata{}, err
	}
	return assetRow.Title, exifMeta, nil
}

func (s *Session) loadEffectiveExifAndFingerprint(ctx context.Context, assetID int64, title string) (export.ExifMetadata, string, error) {
	q := s.readQueries()
	var exifPtr *sqlcgen.AssetExif
	exifRow, err := q.GetAssetExif(ctx, assetID)
	if err == nil {
		exifPtr = &exifRow
	} else if !store.IsNotFound(err) {
		return export.ExifMetadata{}, "", fmt.Errorf("get asset exif %d: %w", assetID, err)
	}

	var ovPtr *sqlcgen.AssetExifOverride
	ovRow, err := q.GetAssetExifOverride(ctx, assetID)
	if err == nil {
		ovPtr = &ovRow
	} else if !store.IsNotFound(err) {
		return export.ExifMetadata{}, "", fmt.Errorf("get asset exif override %d: %w", assetID, err)
	}

	meta := ResolveEffectiveExportExif(exifPtr, ovPtr)
	return meta, fingerprintExportExif(title, meta), nil
}

func fingerprintExportExif(title string, m export.ExifMetadata) string {
	h := sha256.New()
	writePart := func(s string) {
		_, _ = h.Write([]byte(s))
		_, _ = h.Write([]byte{0})
	}
	writePart(title)
	writePart(m.Make)
	writePart(m.Model)
	writePart(m.LensModel)
	if m.FocalLengthMM != nil {
		writePart(strconv.FormatFloat(*m.FocalLengthMM, 'g', -1, 64))
	} else {
		writePart("")
	}
	if m.FocalLength35MM != nil {
		writePart(strconv.FormatInt(*m.FocalLength35MM, 10))
	} else {
		writePart("")
	}
	if m.Aperture != nil {
		writePart(strconv.FormatFloat(*m.Aperture, 'g', -1, 64))
	} else {
		writePart("")
	}
	writePart(m.ShutterSpeed)
	if m.ISO != nil {
		writePart(strconv.FormatInt(*m.ISO, 10))
	} else {
		writePart("")
	}
	if m.ExposureBias != nil {
		writePart(strconv.FormatFloat(*m.ExposureBias, 'g', -1, 64))
	} else {
		writePart("")
	}
	if m.CapturedAt != nil {
		writePart(strconv.FormatInt(m.CapturedAt.UnixNano(), 10))
	} else {
		writePart("")
	}
	return hex.EncodeToString(h.Sum(nil)[:8])
}
