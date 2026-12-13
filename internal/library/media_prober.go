package library

import (
	"context"
	"database/sql"

	"folio/internal/media"
)

type mediaProber struct {
	backend media.Backend
}

// NewMediaProber adapts a media.Backend into a scanner FileProber.
func NewMediaProber(backend media.Backend) FileProber {
	return mediaProber{backend: backend}
}

func (p mediaProber) Probe(ctx context.Context, path string, _ string) (ProbeResult, error) {
	meta, err := p.backend.ReadMetadata(ctx, path)
	if err != nil {
		return ProbeResult{Orientation: 1}, err
	}

	orient := meta.Orientation
	if orient < 1 || orient > 8 {
		orient = 1
	}

	return ProbeResult{
		Width:       int64(meta.Width),
		Height:      int64(meta.Height),
		Orientation: int64(orient),
		Exif: ExifSnapshot{
			Make:            meta.Make,
			Model:           meta.Model,
			LensModel:       meta.LensModel,
			FocalLengthMM:   meta.FocalLengthMM,
			FocalLength35MM: meta.FocalLength35MM,
			Aperture:        meta.Aperture,
			ShutterSpeed:    meta.ShutterSpeed,
			ISO:             meta.ISO,
			ExposureBias:    meta.ExposureBias,
			CapturedAt:      meta.CapturedAt,
			ColorSpace:      nullableString(meta.ColorSpace),
			GPSLat:          meta.GPSLat,
			GPSLon:          meta.GPSLon,
			GPSAlt:          meta.GPSAlt,
			CameraSerial:    meta.CameraSerial,
			LensSerial:      meta.LensSerial,
		},
	}, nil
}

func nullableString(s string) sql.NullString {
	if s == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: s, Valid: true}
}
