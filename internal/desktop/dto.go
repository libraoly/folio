package desktop

import (
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"folio/internal/library"
	"folio/internal/store/sqlcgen"

	"github.com/google/uuid"
)

// LibraryDTO describes a registered library shown in the library switcher.
// Timestamps in desktop DTOs use Unix epoch milliseconds so JS numbers stay exact.
type LibraryDTO struct {
	UUID       string `json:"uuid"`
	Name       string `json:"name"`
	Dir        string `json:"dir"`
	LastOpened int64  `json:"lastOpened"`
	Active     bool   `json:"active"`
}

// RootDTO describes a registered source folder and its online/missing counts.
// LastScanAt is Unix epoch milliseconds (0 if never scanned).
type RootDTO struct {
	ID           int64  `json:"id"`
	AbsPath      string `json:"absPath"`
	Label        string `json:"label"`
	Status       string `json:"status"`
	OnlineCount  int64  `json:"onlineCount"`
	MissingCount int64  `json:"missingCount"`
	LastScanAt   int64  `json:"lastScanAt"`
	Scanning     bool   `json:"scanning"`
	Prewarming   bool   `json:"prewarming"`
}

// ScanProgressDTO describes active catalog scanning progress.
type ScanProgressDTO struct {
	Active  bool `json:"active"`
	Scanned int  `json:"scanned"`
	Total   int  `json:"total"`
}

// PrewarmProgressDTO describes background thumbnail prewarming progress.
type PrewarmProgressDTO struct {
	Active    bool `json:"active"`
	Manual    bool `json:"manual"`
	Completed int  `json:"completed"`
	Total     int  `json:"total"`
}

// ThumbhashProgressDTO describes library-wide background ThumbHash backfill progress.
type ThumbhashProgressDTO struct {
	Active    bool `json:"active"`
	Completed int  `json:"completed"`
	Total     int  `json:"total"`
}

// AppStateDTO captures active library state, registered folders, and warnings.
type AppStateDTO struct {
	ActiveLibrary LibraryDTO           `json:"activeLibrary"`
	Libraries     []LibraryDTO         `json:"libraries"`
	Roots         []RootDTO            `json:"roots"`
	TotalOnline   int64                `json:"totalOnline"`
	TotalMissing  int64                `json:"totalMissing"`
	Warnings      []string             `json:"warnings"`
	Scanning      bool                 `json:"scanning"`
	ScanProgress  ScanProgressDTO      `json:"scanProgress"`
	Prewarm       PrewarmProgressDTO   `json:"prewarm"`
	Thumbhash     ThumbhashProgressDTO `json:"thumbhash"`
}

// RootCountDTO carries updated counts for a folder after a streaming scan commit.
type RootCountDTO struct {
	RootID       int64  `json:"rootId"`
	Status       string `json:"status"`
	OnlineCount  int64  `json:"onlineCount"`
	MissingCount int64  `json:"missingCount"`
}

// ScanBatchDTO carries an incremental batch committed during streaming scan.
type ScanBatchDTO struct {
	LibraryUUID  string         `json:"libraryUuid"`
	Assets       []AssetDTO     `json:"assets"`
	MissingIDs   []int64        `json:"missingIds"`
	Scanned      int            `json:"scanned"`
	Total        int            `json:"total"`
	Roots        []RootCountDTO `json:"roots"`
	TotalOnline  int64          `json:"totalOnline"`
	TotalMissing int64          `json:"totalMissing"`
}

// PrewarmStateDTO describes active low-priority background thumbnail prewarming.
type PrewarmStateDTO struct {
	LibraryUUID string  `json:"libraryUuid"`
	Active      bool    `json:"active"`
	Manual      bool    `json:"manual"`
	Completed   int     `json:"completed"`
	Total       int     `json:"total"`
	RootIDs     []int64 `json:"rootIds"`
}

// ThumbhashStateDTO describes library-wide background ThumbHash backfill progress.
type ThumbhashStateDTO struct {
	LibraryUUID string `json:"libraryUuid"`
	Active      bool   `json:"active"`
	Completed   int    `json:"completed"`
	Total       int    `json:"total"`
}

// ThumbhashUpdateDTO carries an updated base64 ThumbHash for a single asset.
type ThumbhashUpdateDTO struct {
	ID        int64  `json:"id"`
	Thumbhash string `json:"thumbhash"`
}

// ThumbhashBatchDTO carries a batch of persisted ThumbHashes for a library.
type ThumbhashBatchDTO struct {
	LibraryUUID string               `json:"libraryUuid"`
	Updates     []ThumbhashUpdateDTO `json:"updates"`
}

// AssetDTO represents an indexed photo row rendered in the browse grid.
// CapturedAt is Unix epoch milliseconds (0 when unset).
type AssetDTO struct {
	ID         int64  `json:"id"`
	UUID       string `json:"uuid"`
	Rev        int64  `json:"rev"`
	RootID     int64  `json:"rootId"`
	RelPath    string `json:"relPath"`
	Filename   string `json:"filename"`
	Status     string `json:"status"`
	Format     string `json:"format"`
	Width      int64  `json:"width"`
	Height     int64  `json:"height"`
	Thumbhash  string `json:"thumbhash"`
	Rating     int64  `json:"rating"`
	PickStatus string `json:"pickStatus"`
	CapturedAt int64  `json:"capturedAt"`
	ThumbURL   string `json:"thumbUrl"`
	PreviewURL string `json:"previewUrl"`
}

// ExifValuesDTO holds nullable extracted or overridden shooting parameters.
// CapturedAt is Unix epoch milliseconds when present.
type ExifValuesDTO struct {
	Make            *string  `json:"make,omitempty"`
	Model           *string  `json:"model,omitempty"`
	LensModel       *string  `json:"lensModel,omitempty"`
	FocalLengthMM   *float64 `json:"focalLengthMm,omitempty"`
	FocalLength35MM *int64   `json:"focalLength35mm,omitempty"`
	Aperture        *float64 `json:"aperture,omitempty"`
	ShutterSpeed    *string  `json:"shutterSpeed,omitempty"`
	ISO             *int64   `json:"iso,omitempty"`
	ExposureBias    *float64 `json:"exposureBias,omitempty"`
	CapturedAt      *int64   `json:"capturedAt,omitempty"`
}

// ExifReadOnlyDTO carries read-only diagnostic EXIF/GPS/serial fields.
type ExifReadOnlyDTO struct {
	ColorSpace   string   `json:"colorSpace"`
	GPSLat       *float64 `json:"gpsLat,omitempty"`
	GPSLon       *float64 `json:"gpsLon,omitempty"`
	GPSAlt       *float64 `json:"gpsAlt,omitempty"`
	CameraSerial string   `json:"cameraSerial"`
	LensSerial   string   `json:"lensSerial"`
}

// AssetDetailDTO captures full inspector metadata, extracted EXIF, and manual overrides.
type AssetDetailDTO struct {
	Asset         AssetDTO        `json:"asset"`
	Title         string          `json:"title"`
	Caption       string          `json:"caption"`
	Alt           string          `json:"alt"`
	SizeBytes     int64           `json:"sizeBytes"`
	MtimeMs       int64           `json:"mtimeMs"`
	Orientation   int64           `json:"orientation"`
	RootLabel     string          `json:"rootLabel"`
	RootStatus    string          `json:"rootStatus"`
	Exif          ExifValuesDTO   `json:"exif"`
	ExifMeta      ExifReadOnlyDTO `json:"exifMeta"`
	Overrides     ExifValuesDTO   `json:"overrides"`
	ClearedFields []string        `json:"clearedFields"`
}

// AssetMetadataPatchDTO carries partial metadata edits from the Inspector or keyboard triage.
type AssetMetadataPatchDTO struct {
	Title      *string `json:"title,omitempty"`
	Caption    *string `json:"caption,omitempty"`
	Alt        *string `json:"alt,omitempty"`
	Rating     *int64  `json:"rating,omitempty"`
	PickStatus *string `json:"pickStatus,omitempty"`
}

// ExifOverridePatchDTO updates, hides, or restores one EXIF shooting parameter override.
type ExifOverridePatchDTO struct {
	Field        string   `json:"field"`
	Restore      bool     `json:"restore"`
	Hidden       bool     `json:"hidden"`
	StringValue  *string  `json:"stringValue,omitempty"`
	FloatValue   *float64 `json:"floatValue,omitempty"`
	IntValue     *int64   `json:"intValue,omitempty"`
	CapturedAtMs *int64   `json:"capturedAtMs,omitempty"`
}

// ScanSummaryDTO summarizes a completed or canceled catalog scan pass.
type ScanSummaryDTO struct {
	LibraryUUID  string   `json:"libraryUuid"`
	OnlineRoots  int      `json:"onlineRoots"`
	OfflineRoots int      `json:"offlineRoots"`
	NewAssets    int      `json:"newAssets"`
	Relinked     int      `json:"relinked"`
	Updated      int      `json:"updated"`
	Touched      int      `json:"touched"`
	Missing      int      `json:"missing"`
	Canceled     bool     `json:"canceled"`
	Errors       []string `json:"errors"`
}

func thumbURL(libUUID, assetUUID string, rev int64) string {
	return "/thumbs/" + libUUID + "/" + assetUUID + "/" + strconv.FormatInt(rev, 10) + "/grid"
}

func previewURL(libUUID, assetUUID string, rev int64) string {
	return "/thumbs/" + libUUID + "/" + assetUUID + "/" + strconv.FormatInt(rev, 10) + "/preview"
}

func assetToDTO(libUUID string, a sqlcgen.Asset) AssetDTO {
	return AssetDTO{
		ID:         a.ID,
		UUID:       a.Uuid,
		Rev:        a.Rev,
		RootID:     a.RootID,
		RelPath:    a.RelPath,
		Filename:   a.Filename,
		Status:     a.Status,
		Format:     a.Format,
		Width:      a.Width,
		Height:     a.Height,
		Thumbhash:  a.Thumbhash,
		Rating:     a.Rating,
		PickStatus: a.PickStatus,
		CapturedAt: nullableUnixNanoToMilli(a.CapturedAt),
		ThumbURL:   thumbURL(libUUID, a.Uuid, a.Rev),
		PreviewURL: previewURL(libUUID, a.Uuid, a.Rev),
	}
}

func gridAssetToDTO(libUUID string, a sqlcgen.ListGridAssetsRow) AssetDTO {
	return AssetDTO{
		ID:         a.ID,
		UUID:       a.Uuid,
		Rev:        a.Rev,
		RootID:     a.RootID,
		RelPath:    a.RelPath,
		Filename:   a.Filename,
		Status:     a.Status,
		Format:     a.Format,
		Width:      a.Width,
		Height:     a.Height,
		Thumbhash:  a.Thumbhash,
		Rating:     a.Rating,
		PickStatus: a.PickStatus,
		CapturedAt: nullableUnixNanoToMilli(a.CapturedAt),
		ThumbURL:   thumbURL(libUUID, a.Uuid, a.Rev),
		PreviewURL: previewURL(libUUID, a.Uuid, a.Rev),
	}
}

func assetDetailToDTO(libUUID string, d library.AssetDetail) AssetDetailDTO {
	cleared := d.ClearedFields
	if cleared == nil {
		cleared = []string{}
	}

	var exifValues ExifValuesDTO
	var exifMeta ExifReadOnlyDTO
	if d.Exif != nil {
		exifValues = ExifValuesDTO{
			Make:            nullStringPtr(d.Exif.Make),
			Model:           nullStringPtr(d.Exif.Model),
			LensModel:       nullStringPtr(d.Exif.LensModel),
			FocalLengthMM:   nullFloatPtr(d.Exif.FocalLengthMm),
			FocalLength35MM: nullIntPtr(d.Exif.FocalLength35mm),
			Aperture:        nullFloatPtr(d.Exif.Aperture),
			ShutterSpeed:    nullStringPtr(d.Exif.ShutterSpeed),
			ISO:             nullIntPtr(d.Exif.Iso),
			ExposureBias:    nullFloatPtr(d.Exif.ExposureBias),
			CapturedAt:      nullableUnixNanoToMilliPtr(d.Exif.CapturedAt),
		}
		exifMeta = ExifReadOnlyDTO{
			ColorSpace:   d.Exif.ColorSpace.String,
			GPSLat:       nullFloatPtr(d.Exif.GpsLat),
			GPSLon:       nullFloatPtr(d.Exif.GpsLon),
			GPSAlt:       nullFloatPtr(d.Exif.GpsAlt),
			CameraSerial: d.Exif.CameraSerial.String,
			LensSerial:   d.Exif.LensSerial.String,
		}
	}

	var overrideValues ExifValuesDTO
	if d.Override != nil {
		overrideValues = ExifValuesDTO{
			Make:            nullStringPtr(d.Override.Make),
			Model:           nullStringPtr(d.Override.Model),
			LensModel:       nullStringPtr(d.Override.LensModel),
			FocalLengthMM:   nullFloatPtr(d.Override.FocalLengthMm),
			FocalLength35MM: nullIntPtr(d.Override.FocalLength35mm),
			Aperture:        nullFloatPtr(d.Override.Aperture),
			ShutterSpeed:    nullStringPtr(d.Override.ShutterSpeed),
			ISO:             nullIntPtr(d.Override.Iso),
			ExposureBias:    nullFloatPtr(d.Override.ExposureBias),
			CapturedAt:      nullableUnixNanoToMilliPtr(d.Override.CapturedAt),
		}
	}

	return AssetDetailDTO{
		Asset:         assetToDTO(libUUID, d.Asset),
		Title:         d.Asset.Title,
		Caption:       d.Asset.Caption,
		Alt:           d.Asset.Alt,
		SizeBytes:     d.Asset.SizeBytes,
		MtimeMs:       unixNanoToMilli(d.Asset.MtimeNs),
		Orientation:   d.Asset.Orientation,
		RootLabel:     d.RootLabel,
		RootStatus:    d.RootStatus,
		Exif:          exifValues,
		ExifMeta:      exifMeta,
		Overrides:     overrideValues,
		ClearedFields: cleared,
	}
}

func nullStringPtr(v sql.NullString) *string {
	if !v.Valid {
		return nil
	}
	val := v.String
	return &val
}

func nullFloatPtr(v sql.NullFloat64) *float64 {
	if !v.Valid {
		return nil
	}
	val := v.Float64
	return &val
}

func nullIntPtr(v sql.NullInt64) *int64 {
	if !v.Valid {
		return nil
	}
	val := v.Int64
	return &val
}

func nullableUnixNanoToMilliPtr(v sql.NullInt64) *int64 {
	if !v.Valid {
		return nil
	}
	ms := time.Unix(0, v.Int64).UnixMilli()
	return &ms
}

func unixNanoToMilli(ns int64) int64 {
	if ns == 0 {
		return 0
	}
	return time.Unix(0, ns).UnixMilli()
}

func nullableUnixNanoToMilli(v sql.NullInt64) int64 {
	if !v.Valid {
		return 0
	}
	return unixNanoToMilli(v.Int64)
}

func toScanBatchDTO(batch library.ScanBatchEvent) ScanBatchDTO {
	assets := make([]AssetDTO, 0, len(batch.Assets))
	for _, a := range batch.Assets {
		assets = append(assets, assetToDTO(batch.LibraryUUID, a))
	}
	roots := make([]RootCountDTO, 0, len(batch.Roots))
	for _, r := range batch.Roots {
		roots = append(roots, RootCountDTO{
			RootID:       r.RootID,
			Status:       r.Status,
			OnlineCount:  r.OnlineCount,
			MissingCount: r.MissingCount,
		})
	}
	return ScanBatchDTO{
		LibraryUUID:  batch.LibraryUUID,
		Assets:       assets,
		MissingIDs:   batch.MissingIDs,
		Scanned:      batch.Scanned,
		Total:        batch.Total,
		Roots:        roots,
		TotalOnline:  batch.TotalOnline,
		TotalMissing: batch.TotalMissing,
	}
}

func toPrewarmStateDTO(st library.ThumbPrewarmState) PrewarmStateDTO {
	return PrewarmStateDTO{
		LibraryUUID: st.LibraryUUID,
		Active:      st.Active,
		Manual:      st.Manual,
		Completed:   st.Completed,
		Total:       st.Total,
		RootIDs:     st.RootIDs,
	}
}

func toThumbhashStateDTO(st library.ThumbhashState) ThumbhashStateDTO {
	return ThumbhashStateDTO{
		LibraryUUID: st.LibraryUUID,
		Active:      st.Active,
		Completed:   st.Completed,
		Total:       st.Total,
	}
}

func toThumbhashBatchDTO(batch library.ThumbhashBatchEvent) ThumbhashBatchDTO {
	updates := make([]ThumbhashUpdateDTO, 0, len(batch.Updates))
	for _, u := range batch.Updates {
		updates = append(updates, ThumbhashUpdateDTO{
			ID:        u.AssetID,
			Thumbhash: u.Thumbhash,
		})
	}
	return ThumbhashBatchDTO{
		LibraryUUID: batch.LibraryUUID,
		Updates:     updates,
	}
}

func toScanSummaryDTO(summary library.ScanSummary) ScanSummaryDTO {
	return ScanSummaryDTO{
		LibraryUUID:  summary.LibraryUUID,
		OnlineRoots:  summary.OnlineRoots,
		OfflineRoots: summary.OfflineRoots,
		NewAssets:    summary.NewAssets,
		Relinked:     summary.Relinked,
		Updated:      summary.Updated,
		Touched:      summary.Touched,
		Missing:      summary.Missing,
		Canceled:     summary.Canceled,
		Errors:       summary.Errors,
	}
}

func resolveUniqueLibraryDir(librariesDir, name string) string {
	slug := sanitizeSlug(name)
	candidate := filepath.Join(librariesDir, slug)
	if _, err := os.Stat(candidate); errors.Is(err, os.ErrNotExist) {
		return candidate
	}
	short := uuid.NewString()[:8]
	return filepath.Join(librariesDir, slug+"-"+short)
}

func sanitizeSlug(name string) string {
	var b strings.Builder
	prevDash := false
	for _, r := range strings.ToLower(strings.TrimSpace(name)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	slug := strings.Trim(b.String(), "-")
	if slug == "" {
		return "library"
	}
	return slug
}

func mergeWarnings(groups ...[]string) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0)
	for _, group := range groups {
		for _, w := range group {
			if w == "" {
				continue
			}
			if _, ok := seen[w]; ok {
				continue
			}
			seen[w] = struct{}{}
			out = append(out, w)
		}
	}
	return out
}
