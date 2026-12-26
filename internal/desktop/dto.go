package desktop

import (
	"database/sql"
	"strconv"
	"time"

	"folio/internal/export"
	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store/sqlcgen"
)

// LibraryDTO describes a registered library shown in the library switcher.
// Timestamps in desktop DTOs use Unix epoch milliseconds so JS numbers stay exact.
type LibraryDTO struct {
	UUID       string `json:"uuid"`
	Name       string `json:"name"`
	Dir        string `json:"dir"`
	LastOpened int64  `json:"lastOpened"`
	Active     bool   `json:"active"`
	Exists     bool   `json:"exists"`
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

// TagDTO describes a flat tag and the number of indexed assets using it.
type TagDTO struct {
	ID         int64  `json:"id"`
	Name       string `json:"name"`
	AssetCount int64  `json:"assetCount"`
}

// FormatFacetDTO describes a format facet value and its asset count.
type FormatFacetDTO struct {
	Format string `json:"format"`
	Count  int64  `json:"count"`
}

// YearFacetDTO describes a capture-year facet value and its asset count.
type YearFacetDTO struct {
	Year  int   `json:"year"`
	Count int64 `json:"count"`
}

// AssetFilterDTO specifies search terms and multi-facet constraints for QueryAssets.
type AssetFilterDTO struct {
	Query        string   `json:"query"`
	RootID       int64    `json:"rootId"`
	CollectionID int64    `json:"collectionId"`
	Status       string   `json:"status"`
	Formats      []string `json:"formats"`
	MinRating    int64    `json:"minRating"`
	PickStatuses []string `json:"pickStatuses"`
	TagIDs       []int64  `json:"tagIds"`
	CaptureYear  int      `json:"captureYear"`
}

// TagSummaryDTO describes a flat tag attached to a specific asset.
type TagSummaryDTO struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// CollectionSummaryDTO describes a collection containing a specific asset.
type CollectionSummaryDTO struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
}

// CollectionDTO describes a curated collection along with item count and resolved cover thumbnail.
type CollectionDTO struct {
	ID                    int64  `json:"id"`
	Title                 string `json:"title"`
	Description           string `json:"description"`
	CoverAssetID          *int64 `json:"coverAssetId,omitempty"`
	EffectiveCoverAssetID *int64 `json:"effectiveCoverAssetId,omitempty"`
	CoverThumbURL         string `json:"coverThumbUrl"`
	CoverThumbhash        string `json:"coverThumbhash"`
	ItemCount             int64  `json:"itemCount"`
	CreatedAt             int64  `json:"createdAt"`
	UpdatedAt             int64  `json:"updatedAt"`
}

// CreateCollectionRequestDTO creates a collection with optional initial member asset IDs.
type CreateCollectionRequestDTO struct {
	Title           string  `json:"title"`
	Description     string  `json:"description"`
	InitialAssetIDs []int64 `json:"initialAssetIds"`
}

// UpdateCollectionRequestDTO updates collection title and description.
type UpdateCollectionRequestDTO struct {
	CollectionID int64  `json:"collectionId"`
	Title        string `json:"title"`
	Description  string `json:"description"`
}

// AddCollectionItemsResultDTO reports collection state and exact newly added IDs.
type AddCollectionItemsResultDTO struct {
	Collection   CollectionDTO `json:"collection"`
	AddedIDs     []int64       `json:"addedIds"`
	AlreadyCount int           `json:"alreadyCount"`
}

// RemovedCollectionItemDTO records a removed collection item's prior order for Undo.
type RemovedCollectionItemDTO struct {
	AssetID  int64 `json:"assetId"`
	Position int64 `json:"position"`
	AddedAt  int64 `json:"addedAt"`
}

// RemoveCollectionItemsResultDTO reports removed items and prior explicit cover for Undo.
type RemoveCollectionItemsResultDTO struct {
	Collection      CollectionDTO              `json:"collection"`
	Removed         []RemovedCollectionItemDTO `json:"removed"`
	PreviousCoverID *int64                     `json:"previousCoverId,omitempty"`
}

// RestoreCollectionItemsRequestDTO restores previously removed items for Undo.
type RestoreCollectionItemsRequestDTO struct {
	CollectionID   int64                      `json:"collectionId"`
	Items          []RemovedCollectionItemDTO `json:"items"`
	RestoreCoverID *int64                     `json:"restoreCoverId,omitempty"`
}

// SelectionCollectionStateDTO describes how many assets in a selection belong to a collection.
type SelectionCollectionStateDTO struct {
	CollectionID int64  `json:"collectionId"`
	Title        string `json:"title"`
	Count        int64  `json:"count"`
}

// SelectionTagStateDTO describes how many assets in a selection carry a tag.
type SelectionTagStateDTO struct {
	TagID int64  `json:"tagId"`
	Name  string `json:"name"`
	Count int64  `json:"count"`
}

// BatchAssetTagsRequestDTO requests adding named tags and removing tag IDs across assetIDs.
type BatchAssetTagsRequestDTO struct {
	AssetIDs     []int64  `json:"assetIds"`
	AddNames     []string `json:"addNames"`
	RemoveTagIDs []int64  `json:"removeTagIds"`
}

// TagDeltaDTO records which assets actually gained or lost a specific tag.
type TagDeltaDTO struct {
	TagID    int64   `json:"tagId"`
	Name     string  `json:"name"`
	AssetIDs []int64 `json:"assetIds"`
}

// BatchAssetTagsResultDTO summarizes updated tags, exact per-tag deltas, and selection tag counts.
type BatchAssetTagsResultDTO struct {
	Tags          []TagDTO               `json:"tags"`
	Added         []TagDeltaDTO          `json:"added"`
	Removed       []TagDeltaDTO          `json:"removed"`
	SelectionTags []SelectionTagStateDTO `json:"selectionTags"`
}

// TagRestoreOpDTO describes an exact inverse operation for undoing a batch tag change.
type TagRestoreOpDTO struct {
	TagID          int64   `json:"tagId"`
	Name           string  `json:"name"`
	AddAssetIDs    []int64 `json:"addAssetIds"`
	RemoveAssetIDs []int64 `json:"removeAssetIds"`
}

// BatchTriageRequestDTO applies a rating and/or pick status patch across assetIDs.
type BatchTriageRequestDTO struct {
	AssetIDs   []int64 `json:"assetIds"`
	Rating     *int64  `json:"rating,omitempty"`
	PickStatus *string `json:"pickStatus,omitempty"`
}

// BatchTriageResultDTO summarizes a batch triage update.
type BatchTriageResultDTO struct {
	Updated int `json:"updated"`
}

// AssetTriageRestoreEntryDTO records an asset's prior rating and pick status for Undo.
type AssetTriageRestoreEntryDTO struct {
	AssetID    int64  `json:"assetId"`
	Rating     int64  `json:"rating"`
	PickStatus string `json:"pickStatus"`
}

// RelocateMissingResultDTO returns relocated assets, unmatched IDs, and refreshed AppState.
type RelocateMissingResultDTO struct {
	Relocated    []AssetDTO  `json:"relocated"`
	UnmatchedIDs []int64     `json:"unmatchedIds"`
	State        AppStateDTO `json:"state"`
}

// PurgeMissingResultDTO returns purged missing IDs and refreshed AppState.
type PurgeMissingResultDTO struct {
	PurgedIDs []int64     `json:"purgedIds"`
	State     AppStateDTO `json:"state"`
}

// ExportProgressDTO describes active batch export progress.
type ExportProgressDTO struct {
	LibraryUUID     string `json:"libraryUuid"`
	JobID           string `json:"jobId"`
	Active          bool   `json:"active"`
	Label           string `json:"label"`
	DestinationDir  string `json:"destinationDir"`
	Completed       int    `json:"completed"`
	Succeeded       int    `json:"succeeded"`
	Skipped         int    `json:"skipped"`
	Failed          int    `json:"failed"`
	Total           int    `json:"total"`
	QueuedJobs      int    `json:"queuedJobs"`
	CurrentFilename string `json:"currentFilename"`
}

// ExportFailureDTO records a single failed item inside an export summary.
type ExportFailureDTO struct {
	AssetID  int64  `json:"assetId"`
	Filename string `json:"filename"`
	Reason   string `json:"reason"`
}

// ExportSummaryDTO summarizes a finished or canceled export job.
type ExportSummaryDTO struct {
	LibraryUUID    string             `json:"libraryUuid"`
	JobID          string             `json:"jobId"`
	Label          string             `json:"label"`
	DestinationDir string             `json:"destinationDir"`
	Format         string             `json:"format"`
	Total          int                `json:"total"`
	Succeeded      int                `json:"succeeded"`
	Skipped        int                `json:"skipped"`
	Failed         int                `json:"failed"`
	MissingSkipped int                `json:"missingSkipped"`
	Canceled       bool               `json:"canceled"`
	Failures       []ExportFailureDTO `json:"failures"`
}

// WatermarkOptionsDTO configures text or PNG logo watermarking on export.
type WatermarkOptionsDTO struct {
	Mode          string  `json:"mode"`
	Text          string  `json:"text"`
	Font          string  `json:"font"`
	Color         string  `json:"color"`
	Shadow        bool    `json:"shadow"`
	LogoPath      string  `json:"logoPath"`
	SizePercent   float64 `json:"sizePercent"`
	Anchor        string  `json:"anchor"`
	MarginPercent float64 `json:"marginPercent"`
	Opacity       int     `json:"opacity"`
}

// FrameFieldsDTO toggles which effective EXIF items are shown in photo frames.
type FrameFieldsDTO struct {
	Camera   bool `json:"camera"`
	Lens     bool `json:"lens"`
	Settings bool `json:"settings"`
	Date     bool `json:"date"`
	Title    bool `json:"title"`
}

// FrameOptionsDTO configures built-in EXIF border frame rendering on export.
type FrameOptionsDTO struct {
	Template string         `json:"template"`
	Tone     string         `json:"tone"`
	Fields   FrameFieldsDTO `json:"fields"`
}

// WatermarkLogoDTO describes a validated PNG watermark logo registered for preview & export.
type WatermarkLogoDTO struct {
	LogoID         string `json:"logoId"`
	Path           string `json:"path"`
	Filename       string `json:"filename"`
	Width          int    `json:"width"`
	Height         int    `json:"height"`
	PreviewDataURL string `json:"previewDataUrl"`
}

// ExportExifSummaryDTO describes formatted effective shooting metadata for the preview photo.
type ExportExifSummaryDTO struct {
	Camera   string `json:"camera"`
	Lens     string `json:"lens"`
	Settings string `json:"settings"`
	Date     string `json:"date"`
	Title    string `json:"title"`
	HasAny   bool   `json:"hasAny"`
}

// ExportCollectionPreviewDTO describes the preview asset and JPEG-only status for a collection.
type ExportCollectionPreviewDTO struct {
	Asset   *AssetDTO `json:"asset"`
	AllJPEG bool      `json:"allJpeg"`
}

// ExportConflictCheckRequestDTO checks whether export outputs collide with existing files.
type ExportConflictCheckRequestDTO struct {
	AssetIDs         []int64 `json:"assetIds"`
	CollectionID     int64   `json:"collectionId"`
	Format           string  `json:"format"`
	FilenameTemplate string  `json:"filenameTemplate"`
	DestinationDir   string  `json:"destinationDir"`
}

// ExportConflictCheckResultDTO summarizes destination filename collisions.
type ExportConflictCheckResultDTO struct {
	ConflictCount int      `json:"conflictCount"`
	SampleNames   []string `json:"sampleNames"`
}

// SystemFontDTO describes a builtin or system font available for text watermarks.
type SystemFontDTO struct {
	ID        string `json:"id"`
	Family    string `json:"family"`
	Style     string `json:"style"`
	Label     string `json:"label"`
	CSSFamily string `json:"cssFamily"`
	Builtin   bool   `json:"builtin"`
}

// StartExportRequestDTO configures an export job from the desktop UI.
type StartExportRequestDTO struct {
	AssetIDs         []int64             `json:"assetIds"`
	CollectionID     int64               `json:"collectionId"`
	Label            string              `json:"label"`
	Format           string              `json:"format"`
	Quality          int                 `json:"quality"`
	ScalePercent     int                 `json:"scalePercent"`
	FilenameTemplate string              `json:"filenameTemplate"`
	CollisionPolicy  string              `json:"collisionPolicy"`
	DestinationDir   string              `json:"destinationDir"`
	Watermark        WatermarkOptionsDTO `json:"watermark"`
	Frame            FrameOptionsDTO     `json:"frame"`
}

// AppStateDTO captures active library state, registered folders, tags, collections, facets, and warnings.
type AppStateDTO struct {
	ActiveLibrary          LibraryDTO           `json:"activeLibrary"`
	Libraries              []LibraryDTO         `json:"libraries"`
	Roots                  []RootDTO            `json:"roots"`
	Tags                   []TagDTO             `json:"tags"`
	Collections            []CollectionDTO      `json:"collections"`
	Formats                []FormatFacetDTO     `json:"formats"`
	Years                  []YearFacetDTO       `json:"years"`
	TotalOnline            int64                `json:"totalOnline"`
	TotalMissing           int64                `json:"totalMissing"`
	Warnings               []string             `json:"warnings"`
	Scanning               bool                 `json:"scanning"`
	ScanProgress           ScanProgressDTO      `json:"scanProgress"`
	Prewarm                PrewarmProgressDTO   `json:"prewarm"`
	Thumbhash              ThumbhashProgressDTO `json:"thumbhash"`
	Export                 ExportProgressDTO    `json:"export"`
	SupportedExportFormats []string             `json:"supportedExportFormats"`
	DefaultExportDir       string               `json:"defaultExportDir"`
	Appearance             string               `json:"appearance"`
	Language               string               `json:"language"`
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

// AssetDetailDTO captures full inspector metadata, tags, extracted EXIF, and manual overrides.
type AssetDetailDTO struct {
	Asset         AssetDTO               `json:"asset"`
	Title         string                 `json:"title"`
	Caption       string                 `json:"caption"`
	Alt           string                 `json:"alt"`
	SizeBytes     int64                  `json:"sizeBytes"`
	MtimeMs       int64                  `json:"mtimeMs"`
	Orientation   int64                  `json:"orientation"`
	RootLabel     string                 `json:"rootLabel"`
	RootStatus    string                 `json:"rootStatus"`
	Tags          []TagSummaryDTO        `json:"tags"`
	Collections   []CollectionSummaryDTO `json:"collections"`
	Exif          ExifValuesDTO          `json:"exif"`
	ExifMeta      ExifReadOnlyDTO        `json:"exifMeta"`
	Overrides     ExifValuesDTO          `json:"overrides"`
	ClearedFields []string               `json:"clearedFields"`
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
	LibraryUUID           string   `json:"libraryUuid"`
	OnlineRoots           int      `json:"onlineRoots"`
	OfflineRoots          int      `json:"offlineRoots"`
	NewAssets             int      `json:"newAssets"`
	Relinked              int      `json:"relinked"`
	Updated               int      `json:"updated"`
	Touched               int      `json:"touched"`
	Missing               int      `json:"missing"`
	Canceled              bool     `json:"canceled"`
	UnreadableFiles       int      `json:"unreadableFiles"`
	UnreadableSampleNames []string `json:"unreadableSampleNames"`
	Errors                []string `json:"errors"`
}

func thumbURL(libUUID, assetUUID string, rev int64) string {
	return "/thumbs/" + libUUID + "/" + assetUUID + "/" + strconv.FormatInt(rev, 10) + "/grid"
}

func assetThumbAndPreviewURLs(libUUID, assetUUID string, rev int64) (string, string) {
	var stackBuf [256]byte
	buf := stackBuf[:0]
	buf = append(buf, "/thumbs/"...)
	buf = append(buf, libUUID...)
	buf = append(buf, '/')
	buf = append(buf, assetUUID...)
	buf = append(buf, '/')
	buf = strconv.AppendInt(buf, rev, 10)
	baseLen := len(buf)
	buf = append(buf, "/grid"...)
	thumbEnd := len(buf)
	buf = append(buf, buf[:baseLen]...)
	buf = append(buf, "/preview"...)
	combined := string(buf)
	return combined[:thumbEnd], combined[thumbEnd:]
}

// AssetToDTO converts a SQLite asset row into the frontend AssetDTO.
func AssetToDTO(libUUID string, a sqlcgen.Asset) AssetDTO {
	thumb, preview := assetThumbAndPreviewURLs(libUUID, a.Uuid, a.Rev)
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
		ThumbURL:   thumb,
		PreviewURL: preview,
	}
}

func gridAssetsToDTOs(libUUID string, rows []sqlcgen.ListGridAssetsRow) []AssetDTO {
	if len(rows) == 0 {
		return []AssetDTO{}
	}
	out := make([]AssetDTO, len(rows))
	for i := range rows {
		a := &rows[i]
		thumb, preview := assetThumbAndPreviewURLs(libUUID, a.Uuid, a.Rev)
		out[i] = AssetDTO{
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
			ThumbURL:   thumb,
			PreviewURL: preview,
		}
	}
	return out
}

func gridAssetToDTO(libUUID string, a sqlcgen.ListGridAssetsRow) AssetDTO {
	thumb, preview := assetThumbAndPreviewURLs(libUUID, a.Uuid, a.Rev)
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
		ThumbURL:   thumb,
		PreviewURL: preview,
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

	tags := make([]TagSummaryDTO, 0, len(d.Tags))
	for _, t := range d.Tags {
		tags = append(tags, TagSummaryDTO{
			ID:   t.ID,
			Name: t.Name,
		})
	}

	collections := make([]CollectionSummaryDTO, 0, len(d.Collections))
	for _, c := range d.Collections {
		collections = append(collections, CollectionSummaryDTO{
			ID:    c.ID,
			Title: c.Title,
		})
	}

	return AssetDetailDTO{
		Asset:         AssetToDTO(libUUID, d.Asset),
		Title:         d.Asset.Title,
		Caption:       d.Asset.Caption,
		Alt:           d.Asset.Alt,
		SizeBytes:     d.Asset.SizeBytes,
		MtimeMs:       unixNanoToMilli(d.Asset.MtimeNs),
		Orientation:   d.Asset.Orientation,
		RootLabel:     d.RootLabel,
		RootStatus:    d.RootStatus,
		Tags:          tags,
		Collections:   collections,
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
	ms := unixNanoToMilli(v.Int64)
	return &ms
}

func unixNanoToMilli(ns int64) int64 {
	if ns == 0 {
		return 0
	}
	if ns >= 0 {
		return ns / 1_000_000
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
	assets := make([]AssetDTO, len(batch.Assets))
	for i := range batch.Assets {
		assets[i] = AssetToDTO(batch.LibraryUUID, batch.Assets[i])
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

// ToPrewarmStateDTO converts a library prewarm progress snapshot into PrewarmStateDTO.
func ToPrewarmStateDTO(st library.ThumbPrewarmState) PrewarmStateDTO {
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

func collectionToDTO(libUUID string, c library.CollectionMeta) CollectionDTO {
	coverThumbURL := ""
	if c.CoverUUID != "" && c.CoverRev > 0 {
		coverThumbURL = thumbURL(libUUID, c.CoverUUID, c.CoverRev)
	}
	return CollectionDTO{
		ID:                    c.ID,
		Title:                 c.Title,
		Description:           c.Description,
		CoverAssetID:          c.CoverAssetID,
		EffectiveCoverAssetID: c.EffectiveCoverAssetID,
		CoverThumbURL:         coverThumbURL,
		CoverThumbhash:        c.CoverThumbhash,
		ItemCount:             c.ItemCount,
		CreatedAt:             unixNanoToMilli(c.CreatedAt),
		UpdatedAt:             unixNanoToMilli(c.UpdatedAt),
	}
}

func collectionsToDTO(libUUID string, rows []library.CollectionMeta) []CollectionDTO {
	out := make([]CollectionDTO, 0, len(rows))
	for _, c := range rows {
		out = append(out, collectionToDTO(libUUID, c))
	}
	return out
}

// ToScanSummaryDTO converts a library scan summary into the frontend ScanSummaryDTO using English diagnostics.
func ToScanSummaryDTO(summary library.ScanSummary) ScanSummaryDTO {
	return ToScanSummaryDTOForLocale(summary, LocaleEN)
}

// ToScanSummaryDTOForLocale converts a library scan summary into ScanSummaryDTO using locale.
func ToScanSummaryDTOForLocale(summary library.ScanSummary, locale Locale) ScanSummaryDTO {
	return ScanSummaryDTO{
		LibraryUUID:           summary.LibraryUUID,
		OnlineRoots:           summary.OnlineRoots,
		OfflineRoots:          summary.OfflineRoots,
		NewAssets:             summary.NewAssets,
		Relinked:              summary.Relinked,
		Updated:               summary.Updated,
		Touched:               summary.Touched,
		Missing:               summary.Missing,
		Canceled:              summary.Canceled,
		UnreadableFiles:       summary.UnreadableFiles,
		UnreadableSampleNames: summary.UnreadableSampleNames,
		Errors:                FormatScanSummaryErrorsForLocale(locale, summary.Errors),
	}
}

func toExportProgressDTO(p export.Progress) ExportProgressDTO {
	return ExportProgressDTO{
		LibraryUUID:     p.LibraryUUID,
		JobID:           p.JobID,
		Active:          p.Active,
		Label:           p.Label,
		DestinationDir:  p.DestinationDir,
		Completed:       p.Completed,
		Succeeded:       p.Succeeded,
		Skipped:         p.Skipped,
		Failed:          p.Failed,
		Total:           p.Total,
		QueuedJobs:      p.QueuedJobs,
		CurrentFilename: p.CurrentFilename,
	}
}

func toExportSummaryDTO(s export.Summary) ExportSummaryDTO {
	failures := make([]ExportFailureDTO, 0, len(s.Failures))
	for _, f := range s.Failures {
		failures = append(failures, ExportFailureDTO{
			AssetID:  f.AssetID,
			Filename: f.Filename,
			Reason:   f.Reason,
		})
	}
	return ExportSummaryDTO{
		LibraryUUID:    s.LibraryUUID,
		JobID:          s.JobID,
		Label:          s.Label,
		DestinationDir: s.DestinationDir,
		Format:         string(s.Format),
		Total:          s.Total,
		Succeeded:      s.Succeeded,
		Skipped:        s.Skipped,
		Failed:         s.Failed,
		MissingSkipped: s.MissingSkipped,
		Canceled:       s.Canceled,
		Failures:       failures,
	}
}

func toFormatStrings(formats []media.Format) []string {
	out := make([]string, 0, len(formats))
	for _, f := range formats {
		out = append(out, string(f))
	}
	return out
}

// WatermarkIdentityDTO carries the global default watermark text, font, and PNG logo path.
type WatermarkIdentityDTO struct {
	Text     string `json:"text"`
	Font     string `json:"font"`
	LogoPath string `json:"logoPath"`
}

// ExportPresetDTO describes a reusable named export preset stored globally.
type ExportPresetDTO struct {
	ID               string              `json:"id"`
	Name             string              `json:"name"`
	Format           string              `json:"format"`
	Quality          int                 `json:"quality"`
	ScalePercent     int                 `json:"scalePercent"`
	FilenameTemplate string              `json:"filenameTemplate"`
	CollisionPolicy  string              `json:"collisionPolicy"`
	Watermark        WatermarkOptionsDTO `json:"watermark"`
	Frame            FrameOptionsDTO     `json:"frame"`
}

// GlobalSettingsDTO describes application-wide preferences persisted in ~/.folio/config.json.
type GlobalSettingsDTO struct {
	Appearance        string               `json:"appearance"`
	Language          string               `json:"language"`
	WatermarkIdentity WatermarkIdentityDTO `json:"watermarkIdentity"`
	ExportPresets     []ExportPresetDTO    `json:"exportPresets"`
}

// LibrarySettingsDTO describes per-library settings stored in <libraryDir>/library.json.
type LibrarySettingsDTO struct {
	UUID             string `json:"uuid"`
	Name             string `json:"name"`
	Dir              string `json:"dir"`
	FormatVersion    int    `json:"formatVersion"`
	SchemaVersion    int    `json:"schemaVersion"`
	ThumbCapBytes    int64  `json:"thumbCapBytes"`
	DefaultExportDir string `json:"defaultExportDir"`
}

// UpdateLibrarySettingsRequestDTO carries partial updates to the active library's settings.
type UpdateLibrarySettingsRequestDTO struct {
	Name             *string `json:"name,omitempty"`
	ThumbCapBytes    *int64  `json:"thumbCapBytes,omitempty"`
	DefaultExportDir *string `json:"defaultExportDir,omitempty"`
}

// StorageStatsDTO summarizes local thumbnail cache usage and configured limit.
type StorageStatsDTO struct {
	UsedBytes int64  `json:"usedBytes"`
	FileCount int    `json:"fileCount"`
	CapBytes  int64  `json:"capBytes"`
	ThumbsDir string `json:"thumbsDir"`
}

// AppDataInfoDTO describes global Folio storage paths and override source.
type AppDataInfoDTO struct {
	AppDir       string `json:"appDir"`
	AppDirSource string `json:"appDirSource"`
	LogDir       string `json:"logDir"`
}

// AboutInfoDTO captures build version, runtime, and media capabilities.
type AboutInfoDTO struct {
	Version                string   `json:"version"`
	Commit                 string   `json:"commit"`
	GoVersion              string   `json:"goVersion"`
	OS                     string   `json:"os"`
	Arch                   string   `json:"arch"`
	MediaBackend           string   `json:"mediaBackend"`
	SupportedExportFormats []string `json:"supportedExportFormats"`
}

// SettingsSnapshotDTO bundles global settings, active library settings, paths, and about metadata.
type SettingsSnapshotDTO struct {
	Global  GlobalSettingsDTO  `json:"global"`
	Library LibrarySettingsDTO `json:"library"`
	AppData AppDataInfoDTO     `json:"appData"`
	About   AboutInfoDTO       `json:"about"`
}
