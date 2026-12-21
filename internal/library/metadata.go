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

	"folio/internal/store"
	"folio/internal/store/sqlcgen"
)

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

// AssetDetail combines an indexed asset row with root metadata, extracted EXIF,
// manual overrides, and normalized cleared field names.
type AssetDetail struct {
	Asset         sqlcgen.Asset
	RootLabel     string
	RootAbsPath   string
	RootStatus    string
	Exif          *sqlcgen.AssetExif
	Override      *sqlcgen.AssetExifOverride
	ClearedFields []string
}

// AssetMetadataPatch updates editable curation and text metadata fields when non-nil.
type AssetMetadataPatch struct {
	Title      *string
	Caption    *string
	Alt        *string
	Rating     *int64
	PickStatus *string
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

// GetAssetDetail returns full asset metadata, root info, extracted EXIF, and manual overrides.
func (s *Session) GetAssetDetail(ctx context.Context, assetID int64) (AssetDetail, error) {
	if assetID <= 0 {
		return AssetDetail{}, ErrAssetNotFound
	}
	if err := s.AcquireJob(); err != nil {
		return AssetDetail{}, err
	}
	defer s.ReleaseJob()

	return s.loadAssetDetail(ctx, s.readQueries(), assetID)
}

func (s *Session) loadAssetDetail(ctx context.Context, q *sqlcgen.Queries, assetID int64) (AssetDetail, error) {
	row, err := q.GetAssetWithRootByID(ctx, assetID)
	if err != nil {
		if store.IsNotFound(err) {
			return AssetDetail{}, ErrAssetNotFound
		}
		return AssetDetail{}, fmt.Errorf("get asset %d: %w", assetID, err)
	}

	asset := sqlcgen.Asset{
		ID:                 row.ID,
		Uuid:               row.Uuid,
		Rev:                row.Rev,
		RootID:             row.RootID,
		RelPath:            row.RelPath,
		Filename:           row.Filename,
		Status:             row.Status,
		MissingSince:       row.MissingSince,
		Format:             row.Format,
		Mime:               row.Mime,
		SizeBytes:          row.SizeBytes,
		MtimeNs:            row.MtimeNs,
		Xxhash:             row.Xxhash,
		Width:              row.Width,
		Height:             row.Height,
		Orientation:        row.Orientation,
		Thumbhash:          row.Thumbhash,
		Title:              row.Title,
		Caption:            row.Caption,
		Alt:                row.Alt,
		TagsText:           row.TagsText,
		Rating:             row.Rating,
		PickStatus:         row.PickStatus,
		CapturedAt:         row.CapturedAt,
		CreatedAt:          row.CreatedAt,
		UpdatedAt:          row.UpdatedAt,
		ThumbhashFailedRev: row.ThumbhashFailedRev,
	}

	var exifPtr *sqlcgen.AssetExif
	exifRow, err := q.GetAssetExif(ctx, assetID)
	if err == nil {
		exifPtr = &exifRow
	} else if !store.IsNotFound(err) {
		return AssetDetail{}, fmt.Errorf("get asset exif %d: %w", assetID, err)
	}

	var overridePtr *sqlcgen.AssetExifOverride
	var cleared []string
	ovRow, err := q.GetAssetExifOverride(ctx, assetID)
	switch {
	case err == nil:
		overridePtr = &ovRow
		cleared = ParseClearedFields(ovRow.ClearedFields)
	case store.IsNotFound(err):
		cleared = []string{}
	default:
		return AssetDetail{}, fmt.Errorf("get asset exif override %d: %w", assetID, err)
	}

	return AssetDetail{
		Asset:         asset,
		RootLabel:     row.RootLabel,
		RootAbsPath:   row.RootAbsPath,
		RootStatus:    row.RootStatus,
		Exif:          exifPtr,
		Override:      overridePtr,
		ClearedFields: cleared,
	}, nil
}

// UpdateAssetMetadata updates triage fields (rating, pick_status) and/or text fields
// (title, caption, alt) in SQLite. Triage-only updates avoid firing FTS5 triggers.
func (s *Session) UpdateAssetMetadata(ctx context.Context, assetID int64, patch AssetMetadataPatch) (AssetDetail, error) {
	if assetID <= 0 {
		return AssetDetail{}, ErrAssetNotFound
	}
	if patch.Rating != nil && (*patch.Rating < 0 || *patch.Rating > 5) {
		return AssetDetail{}, fmt.Errorf("rating %d out of range [0, 5]", *patch.Rating)
	}
	if patch.PickStatus != nil {
		switch *patch.PickStatus {
		case "none", "pick", "reject":
		default:
			return AssetDetail{}, fmt.Errorf("invalid pick status %q", *patch.PickStatus)
		}
	}

	if err := s.AcquireJob(); err != nil {
		return AssetDetail{}, err
	}
	defer s.ReleaseJob()

	now := time.Now().UnixNano()
	if err := s.Store.WithWriteTx(ctx, func(txCtx context.Context, q *sqlcgen.Queries) error {
		cur, err := q.GetAssetByID(txCtx, assetID)
		if err != nil {
			if store.IsNotFound(err) {
				return ErrAssetNotFound
			}
			return fmt.Errorf("load asset %d: %w", assetID, err)
		}

		nextRating := cur.Rating
		if patch.Rating != nil {
			nextRating = *patch.Rating
		}
		nextPick := cur.PickStatus
		if patch.PickStatus != nil {
			nextPick = *patch.PickStatus
		}
		if nextRating != cur.Rating || nextPick != cur.PickStatus {
			if _, err := q.UpdateAssetTriage(txCtx, sqlcgen.UpdateAssetTriageParams{
				Rating:     nextRating,
				PickStatus: nextPick,
				UpdatedAt:  now,
				ID:         assetID,
			}); err != nil {
				return fmt.Errorf("update asset triage %d: %w", assetID, err)
			}
		}

		nextTitle := cur.Title
		if patch.Title != nil {
			nextTitle = *patch.Title
		}
		nextCaption := cur.Caption
		if patch.Caption != nil {
			nextCaption = *patch.Caption
		}
		nextAlt := cur.Alt
		if patch.Alt != nil {
			nextAlt = *patch.Alt
		}
		if nextTitle != cur.Title || nextCaption != cur.Caption || nextAlt != cur.Alt {
			if _, err := q.UpdateAssetTextMetadata(txCtx, sqlcgen.UpdateAssetTextMetadataParams{
				Title:     nextTitle,
				Caption:   nextCaption,
				Alt:       nextAlt,
				UpdatedAt: now,
				ID:        assetID,
			}); err != nil {
				return fmt.Errorf("update asset text metadata %d: %w", assetID, err)
			}
		}
		return nil
	}); err != nil {
		return AssetDetail{}, err
	}

	return s.loadAssetDetail(ctx, s.readQueries(), assetID)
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
				return errors.New("focal length must be between 0 and 10000 mm")
			}
		}
	case ExifFieldFocalLength35MM:
		if patch.IntValue != nil {
			v := *patch.IntValue
			if v <= 0 || v > 10000 {
				return errors.New("35mm focal length must be between 1 and 10000 mm")
			}
		}
	case ExifFieldAperture:
		if patch.FloatValue != nil {
			v := *patch.FloatValue
			if math.IsNaN(v) || math.IsInf(v, 0) || v <= 0 || v > 256 {
				return errors.New("aperture must be between 0 and 256")
			}
		}
	case ExifFieldISO:
		if patch.IntValue != nil {
			v := *patch.IntValue
			if v <= 0 || v > 10000000 {
				return errors.New("ISO must be between 1 and 10000000")
			}
		}
	case ExifFieldExposureBias:
		if patch.FloatValue != nil {
			v := *patch.FloatValue
			if math.IsNaN(v) || math.IsInf(v, 0) || v < -20 || v > 20 {
				return errors.New("exposure bias must be between -20 and +20 EV")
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
