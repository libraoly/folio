package library

import (
	"context"
	"database/sql"
	"image"
	_ "image/jpeg" // Register JPEG dimension decoding for BasicImageProber.
	_ "image/png"  // Register PNG dimension decoding for BasicImageProber.
	"os"
	"strings"

	"folio/internal/store/sqlcgen"
)

// ExifSnapshot holds read-only EXIF/XMP metadata extracted from a media file.
type ExifSnapshot struct {
	Make            sql.NullString
	Model           sql.NullString
	LensModel       sql.NullString
	FocalLengthMM   sql.NullFloat64
	FocalLength35MM sql.NullInt64
	Aperture        sql.NullFloat64
	ShutterSpeed    sql.NullString
	ISO             sql.NullInt64
	ExposureBias    sql.NullFloat64
	CapturedAt      sql.NullInt64
	ColorSpace      sql.NullString
	GPSLat          sql.NullFloat64
	GPSLon          sql.NullFloat64
	GPSAlt          sql.NullFloat64
	CameraSerial    sql.NullString
	LensSerial      sql.NullString
}

// ProbeResult holds normalized dimensions, EXIF orientation, optional ThumbHash,
// and extracted EXIF fields returned by a FileProber.
type ProbeResult struct {
	Width       int64
	Height      int64
	Orientation int64
	Thumbhash   string
	Exif        ExifSnapshot
}

// FileProber extracts dimensions, ThumbHash, and EXIF metadata during scans.
type FileProber interface {
	Probe(ctx context.Context, path string, format string) (ProbeResult, error)
}

// BasicImageProber decodes PNG/JPEG header dimensions in pure Go until
// internal/media provides full ImageIO/CoreGraphics decoding.
type BasicImageProber struct{}

// Probe inspects image dimensions for PNG/JPEG files and defaults orientation to 1.
func (BasicImageProber) Probe(_ context.Context, path string, format string) (ProbeResult, error) {
	res := ProbeResult{Orientation: 1}
	if format != "png" && format != "jpeg" {
		return res, nil
	}

	f, err := os.Open(path) // #nosec G304 -- path comes from a validated library root scan.
	if err != nil {
		return res, err
	}
	defer func() {
		_ = f.Close()
	}()

	cfg, _, err := image.DecodeConfig(f)
	if err != nil {
		return res, nil
	}
	res.Width = int64(cfg.Width)
	res.Height = int64(cfg.Height)
	return res, nil
}

// ResolveCapturedAt computes effective assets.captured_at strictly following:
// cleared_fields("captured_at") -> NULL -> override.captured_at -> exif.captured_at -> mtime_ns.
func ResolveCapturedAt(mtimeNS int64, exifCapturedAt sql.NullInt64, override *sqlcgen.AssetExifOverride) sql.NullInt64 {
	if override != nil {
		for _, field := range strings.Split(override.ClearedFields, ",") {
			if strings.TrimSpace(field) == "captured_at" {
				return sql.NullInt64{}
			}
		}
		if override.CapturedAt.Valid {
			return override.CapturedAt
		}
	}
	if exifCapturedAt.Valid {
		return exifCapturedAt
	}
	return sql.NullInt64{Int64: mtimeNS, Valid: true}
}

func upsertExifParams(assetID int64, exif ExifSnapshot) sqlcgen.UpsertAssetExifParams {
	return sqlcgen.UpsertAssetExifParams{
		AssetID:         assetID,
		Make:            exif.Make,
		Model:           exif.Model,
		LensModel:       exif.LensModel,
		FocalLengthMm:   exif.FocalLengthMM,
		FocalLength35mm: exif.FocalLength35MM,
		Aperture:        exif.Aperture,
		ShutterSpeed:    exif.ShutterSpeed,
		Iso:             exif.ISO,
		ExposureBias:    exif.ExposureBias,
		CapturedAt:      exif.CapturedAt,
		ColorSpace:      exif.ColorSpace,
		GpsLat:          exif.GPSLat,
		GpsLon:          exif.GPSLon,
		GpsAlt:          exif.GPSAlt,
		CameraSerial:    exif.CameraSerial,
		LensSerial:      exif.LensSerial,
	}
}
