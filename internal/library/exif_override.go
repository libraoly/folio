package library

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"slices"
	"strings"
	"time"

	"folio/internal/export"
	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

// ErrInvalidExifValue indicates an EXIF override value is outside allowed bounds.
var ErrInvalidExifValue = errors.New("invalid EXIF value")

// Editable EXIF field names stored in asset_exif_overrides and cleared_fields.
const (
	ExifFieldMake            = "make"
	ExifFieldModel           = "model"
	ExifFieldLensModel       = "lens_model"
	ExifFieldFocalLengthMM   = "focal_length_mm"
	ExifFieldFocalLength35MM = "focal_length_35mm"
	ExifFieldAperture        = "aperture"
	ExifFieldShutterSpeed    = "shutter_speed"
	ExifFieldISO             = "iso"
	ExifFieldExposureBias    = "exposure_bias"
	ExifFieldCapturedAt      = "captured_at"
)

var validExifOverrideFields = map[string]struct{}{
	ExifFieldMake:            {},
	ExifFieldModel:           {},
	ExifFieldLensModel:       {},
	ExifFieldFocalLengthMM:   {},
	ExifFieldFocalLength35MM: {},
	ExifFieldAperture:        {},
	ExifFieldShutterSpeed:    {},
	ExifFieldISO:             {},
	ExifFieldExposureBias:    {},
	ExifFieldCapturedAt:      {},
}

// ExifOverridePatch updates, hides, or restores a single field in asset_exif_overrides.
type ExifOverridePatch struct {
	Field        string
	Restore      bool
	Hidden       bool
	StringValue  *string
	FloatValue   *float64
	IntValue     *int64
	CapturedAtNS *int64
}

// ParseClearedFields splits a comma-delimited cleared_fields string into a sorted,
// deduplicated slice of canonical EXIF field names.
func ParseClearedFields(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return []string{}
	}
	seen := make(map[string]struct{})
	out := make([]string, 0)
	for _, part := range strings.Split(raw, ",") {
		name := strings.TrimSpace(part)
		if name == "" {
			continue
		}
		if _, ok := validExifOverrideFields[name]; !ok {
			continue
		}
		if _, dup := seen[name]; dup {
			continue
		}
		seen[name] = struct{}{}
		out = append(out, name)
	}
	slices.Sort(out)
	return out
}

// FormatClearedFields normalizes fields into a sorted, deduplicated comma-delimited string.
func FormatClearedFields(fields []string) string {
	if len(fields) == 0 {
		return ""
	}
	seen := make(map[string]struct{}, len(fields))
	norm := make([]string, 0, len(fields))
	for _, f := range fields {
		name := strings.TrimSpace(f)
		if _, ok := validExifOverrideFields[name]; !ok {
			continue
		}
		if _, dup := seen[name]; dup {
			continue
		}
		seen[name] = struct{}{}
		norm = append(norm, name)
	}
	slices.Sort(norm)
	return strings.Join(norm, ",")
}

// UpdateAssetExifOverride updates, hides, or restores a shooting parameter override
// in asset_exif_overrides and keeps assets.captured_at synchronized inside the same transaction.
func (s *Session) UpdateAssetExifOverride(ctx context.Context, assetID int64, patch ExifOverridePatch) (AssetDetail, error) {
	if assetID <= 0 {
		return AssetDetail{}, ErrAssetNotFound
	}
	if _, ok := validExifOverrideFields[patch.Field]; !ok {
		return AssetDetail{}, fmt.Errorf("unsupported EXIF override field %q", patch.Field)
	}
	if !patch.Restore {
		if err := validateExifOverrideValue(patch); err != nil {
			return AssetDetail{}, err
		}
	}

	if err := s.AcquireJob(); err != nil {
		return AssetDetail{}, err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	if err := s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		asset, err := q.GetAssetByID(txCtx, assetID)
		if err != nil {
			if store.IsNotFound(err) {
				return ErrAssetNotFound
			}
			return fmt.Errorf("load asset %d: %w", assetID, err)
		}

		var exifCapturedAt sql.NullInt64
		exifRow, err := q.GetAssetExif(txCtx, assetID)
		if err == nil {
			exifCapturedAt = exifRow.CapturedAt
		} else if !store.IsNotFound(err) {
			return fmt.Errorf("load asset exif %d: %w", assetID, err)
		}

		next := sqlcgen.AssetExifOverride{
			AssetID: assetID,
		}
		existing, err := q.GetAssetExifOverride(txCtx, assetID)
		if err == nil {
			next = existing
		} else if !store.IsNotFound(err) {
			return fmt.Errorf("load exif override %d: %w", assetID, err)
		}

		cleared := ParseClearedFields(next.ClearedFields)
		switch {
		case patch.Restore:
			cleared = removeField(cleared, patch.Field)
			clearOverrideFieldValue(&next, patch.Field)
		case patch.Hidden:
			cleared = addField(cleared, patch.Field)
			if hasOverridePatchValue(patch) {
				applyOverrideFieldValue(&next, patch)
			}
		default:
			cleared = removeField(cleared, patch.Field)
			applyOverrideFieldValue(&next, patch)
		}

		next.ClearedFields = FormatClearedFields(cleared)
		next.UpdatedAt = now

		var effectiveOverride *sqlcgen.AssetExifOverride
		if isExifOverrideEmpty(next) {
			if err := q.DeleteAssetExifOverride(txCtx, assetID); err != nil {
				return fmt.Errorf("delete empty exif override %d: %w", assetID, err)
			}
		} else {
			saved, err := q.UpsertAssetExifOverride(txCtx, sqlcgen.UpsertAssetExifOverrideParams{
				AssetID:         assetID,
				Make:            next.Make,
				Model:           next.Model,
				LensModel:       next.LensModel,
				FocalLengthMm:   next.FocalLengthMm,
				FocalLength35mm: next.FocalLength35mm,
				Aperture:        next.Aperture,
				ShutterSpeed:    next.ShutterSpeed,
				Iso:             next.Iso,
				ExposureBias:    next.ExposureBias,
				CapturedAt:      next.CapturedAt,
				ClearedFields:   next.ClearedFields,
				UpdatedAt:       next.UpdatedAt,
			})
			if err != nil {
				return fmt.Errorf("upsert exif override %d: %w", assetID, err)
			}
			effectiveOverride = &saved
		}

		nextCapturedAt := ResolveCapturedAt(asset.MtimeNs, exifCapturedAt, effectiveOverride)
		if nextCapturedAt != asset.CapturedAt {
			if _, err := q.UpdateAssetCapturedAt(txCtx, sqlcgen.UpdateAssetCapturedAtParams{
				CapturedAt: nextCapturedAt,
				UpdatedAt:  now,
				ID:         assetID,
			}); err != nil {
				return fmt.Errorf("sync asset captured_at %d: %w", assetID, err)
			}
		}
		return nil
	}); err != nil {
		return AssetDetail{}, err
	}

	return s.loadAssetDetail(ctx, s.readQueries(), assetID)
}

func validateExifOverrideValue(patch ExifOverridePatch) error {
	switch patch.Field {
	case ExifFieldFocalLengthMM:
		if patch.FloatValue != nil {
			v := *patch.FloatValue
			if math.IsNaN(v) || math.IsInf(v, 0) || v <= 0 || v > 10000 {
				return fmt.Errorf("%w: focal length must be between 0 and 10000 mm", ErrInvalidExifValue)
			}
		}
	case ExifFieldFocalLength35MM:
		if patch.IntValue != nil {
			v := *patch.IntValue
			if v <= 0 || v > 10000 {
				return fmt.Errorf("%w: 35mm focal length must be between 1 and 10000 mm", ErrInvalidExifValue)
			}
		}
	case ExifFieldAperture:
		if patch.FloatValue != nil {
			v := *patch.FloatValue
			if math.IsNaN(v) || math.IsInf(v, 0) || v <= 0 || v > 256 {
				return fmt.Errorf("%w: aperture must be between 0 and 256", ErrInvalidExifValue)
			}
		}
	case ExifFieldISO:
		if patch.IntValue != nil {
			v := *patch.IntValue
			if v <= 0 || v > 10000000 {
				return fmt.Errorf("%w: ISO must be between 1 and 10000000", ErrInvalidExifValue)
			}
		}
	case ExifFieldExposureBias:
		if patch.FloatValue != nil {
			v := *patch.FloatValue
			if math.IsNaN(v) || math.IsInf(v, 0) || v < -20 || v > 20 {
				return fmt.Errorf("%w: exposure bias must be between -20 and +20 EV", ErrInvalidExifValue)
			}
		}
	}
	return nil
}

func hasOverridePatchValue(patch ExifOverridePatch) bool {
	return patch.StringValue != nil || patch.FloatValue != nil || patch.IntValue != nil || patch.CapturedAtNS != nil
}

func applyOverrideFieldValue(ov *sqlcgen.AssetExifOverride, patch ExifOverridePatch) {
	switch patch.Field {
	case ExifFieldMake:
		ov.Make = trimmedNullString(patch.StringValue)
	case ExifFieldModel:
		ov.Model = trimmedNullString(patch.StringValue)
	case ExifFieldLensModel:
		ov.LensModel = trimmedNullString(patch.StringValue)
	case ExifFieldShutterSpeed:
		ov.ShutterSpeed = trimmedNullString(patch.StringValue)
	case ExifFieldFocalLengthMM:
		if patch.FloatValue != nil {
			ov.FocalLengthMm = sql.NullFloat64{Float64: *patch.FloatValue, Valid: true}
		} else {
			ov.FocalLengthMm = sql.NullFloat64{}
		}
	case ExifFieldFocalLength35MM:
		if patch.IntValue != nil {
			ov.FocalLength35mm = sql.NullInt64{Int64: *patch.IntValue, Valid: true}
		} else {
			ov.FocalLength35mm = sql.NullInt64{}
		}
	case ExifFieldAperture:
		if patch.FloatValue != nil {
			ov.Aperture = sql.NullFloat64{Float64: *patch.FloatValue, Valid: true}
		} else {
			ov.Aperture = sql.NullFloat64{}
		}
	case ExifFieldISO:
		if patch.IntValue != nil {
			ov.Iso = sql.NullInt64{Int64: *patch.IntValue, Valid: true}
		} else {
			ov.Iso = sql.NullInt64{}
		}
	case ExifFieldExposureBias:
		if patch.FloatValue != nil {
			ov.ExposureBias = sql.NullFloat64{Float64: *patch.FloatValue, Valid: true}
		} else {
			ov.ExposureBias = sql.NullFloat64{}
		}
	case ExifFieldCapturedAt:
		if patch.CapturedAtNS != nil {
			ov.CapturedAt = sql.NullInt64{Int64: *patch.CapturedAtNS, Valid: true}
		} else {
			ov.CapturedAt = sql.NullInt64{}
		}
	}
}

func clearOverrideFieldValue(ov *sqlcgen.AssetExifOverride, field string) {
	switch field {
	case ExifFieldMake:
		ov.Make = sql.NullString{}
	case ExifFieldModel:
		ov.Model = sql.NullString{}
	case ExifFieldLensModel:
		ov.LensModel = sql.NullString{}
	case ExifFieldShutterSpeed:
		ov.ShutterSpeed = sql.NullString{}
	case ExifFieldFocalLengthMM:
		ov.FocalLengthMm = sql.NullFloat64{}
	case ExifFieldFocalLength35MM:
		ov.FocalLength35mm = sql.NullInt64{}
	case ExifFieldAperture:
		ov.Aperture = sql.NullFloat64{}
	case ExifFieldISO:
		ov.Iso = sql.NullInt64{}
	case ExifFieldExposureBias:
		ov.ExposureBias = sql.NullFloat64{}
	case ExifFieldCapturedAt:
		ov.CapturedAt = sql.NullInt64{}
	}
}

func trimmedNullString(ptr *string) sql.NullString {
	if ptr == nil {
		return sql.NullString{}
	}
	trimmed := strings.TrimSpace(*ptr)
	if trimmed == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: trimmed, Valid: true}
}

func isExifOverrideEmpty(ov sqlcgen.AssetExifOverride) bool {
	return ov.ClearedFields == "" &&
		!ov.Make.Valid &&
		!ov.Model.Valid &&
		!ov.LensModel.Valid &&
		!ov.FocalLengthMm.Valid &&
		!ov.FocalLength35mm.Valid &&
		!ov.Aperture.Valid &&
		!ov.ShutterSpeed.Valid &&
		!ov.Iso.Valid &&
		!ov.ExposureBias.Valid &&
		!ov.CapturedAt.Valid
}

func addField(fields []string, target string) []string {
	if slices.Contains(fields, target) {
		return fields
	}
	return append(fields, target)
}

func removeField(fields []string, target string) []string {
	out := make([]string, 0, len(fields))
	for _, f := range fields {
		if f != target {
			out = append(out, f)
		}
	}
	return out
}

// ResolveEffectiveExportExif resolves shooting metadata strictly from
// cleared_fields -> asset_exif_overrides -> asset_exif (never reading assets.captured_at or mtime_ns).
func ResolveEffectiveExportExif(exif *sqlcgen.AssetExif, ov *sqlcgen.AssetExifOverride) export.ExifMetadata {
	var row store.ExportAssetRow
	if exif != nil {
		row.ExifMake = exif.Make
		row.ExifModel = exif.Model
		row.ExifLensModel = exif.LensModel
		row.ExifFocalLengthMM = exif.FocalLengthMm
		row.ExifFocalLength35MM = exif.FocalLength35mm
		row.ExifAperture = exif.Aperture
		row.ExifShutterSpeed = exif.ShutterSpeed
		row.ExifISO = exif.Iso
		row.ExifExposureBias = exif.ExposureBias
		row.ExifCapturedAt = exif.CapturedAt
	}
	if ov != nil {
		row.OvMake = ov.Make
		row.OvModel = ov.Model
		row.OvLensModel = ov.LensModel
		row.OvFocalLengthMM = ov.FocalLengthMm
		row.OvFocalLength35MM = ov.FocalLength35mm
		row.OvAperture = ov.Aperture
		row.OvShutterSpeed = ov.ShutterSpeed
		row.OvISO = ov.Iso
		row.OvExposureBias = ov.ExposureBias
		row.OvCapturedAt = ov.CapturedAt
		row.OvClearedFields = sql.NullString{String: ov.ClearedFields, Valid: ov.ClearedFields != ""}
	}
	return resolveEffectiveExportExifFromRow(row)
}

func resolveEffectiveExportExifFromRow(row store.ExportAssetRow) export.ExifMetadata {
	clearedSet := make(map[string]struct{})
	if row.OvClearedFields.Valid && row.OvClearedFields.String != "" {
		for _, f := range ParseClearedFields(row.OvClearedFields.String) {
			clearedSet[f] = struct{}{}
		}
	}
	isCleared := func(field string) bool {
		_, ok := clearedSet[field]
		return ok
	}

	resolveString := func(field string, ovVal, exVal sql.NullString) string {
		if isCleared(field) {
			return ""
		}
		if ovVal.Valid {
			return strings.TrimSpace(ovVal.String)
		}
		if exVal.Valid {
			return strings.TrimSpace(exVal.String)
		}
		return ""
	}
	resolveFloat := func(field string, ovVal, exVal sql.NullFloat64) *float64 {
		if isCleared(field) {
			return nil
		}
		if ovVal.Valid {
			v := ovVal.Float64
			return &v
		}
		if exVal.Valid {
			v := exVal.Float64
			return &v
		}
		return nil
	}
	resolveInt := func(field string, ovVal, exVal sql.NullInt64) *int64 {
		if isCleared(field) {
			return nil
		}
		if ovVal.Valid {
			v := ovVal.Int64
			return &v
		}
		if exVal.Valid {
			v := exVal.Int64
			return &v
		}
		return nil
	}

	var captured *time.Time
	if !isCleared(ExifFieldCapturedAt) {
		var ns sql.NullInt64
		if row.OvCapturedAt.Valid {
			ns = row.OvCapturedAt
		} else if row.ExifCapturedAt.Valid {
			ns = row.ExifCapturedAt
		}
		if ns.Valid {
			t := time.Unix(0, ns.Int64).In(time.Local)
			captured = &t
		}
	}

	return export.ExifMetadata{
		Make:            resolveString(ExifFieldMake, row.OvMake, row.ExifMake),
		Model:           resolveString(ExifFieldModel, row.OvModel, row.ExifModel),
		LensModel:       resolveString(ExifFieldLensModel, row.OvLensModel, row.ExifLensModel),
		FocalLengthMM:   resolveFloat(ExifFieldFocalLengthMM, row.OvFocalLengthMM, row.ExifFocalLengthMM),
		FocalLength35MM: resolveInt(ExifFieldFocalLength35MM, row.OvFocalLength35MM, row.ExifFocalLength35MM),
		Aperture:        resolveFloat(ExifFieldAperture, row.OvAperture, row.ExifAperture),
		ShutterSpeed:    resolveString(ExifFieldShutterSpeed, row.OvShutterSpeed, row.ExifShutterSpeed),
		ISO:             resolveInt(ExifFieldISO, row.OvISO, row.ExifISO),
		ExposureBias:    resolveFloat(ExifFieldExposureBias, row.OvExposureBias, row.ExifExposureBias),
		CapturedAt:      captured,
	}
}
