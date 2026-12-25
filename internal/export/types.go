package export

import (
	"errors"
	"time"

	"folio/internal/media"
)

// CollisionPolicy controls how export handles existing files at the destination.
type CollisionPolicy string

const (
	CollisionSuffix    CollisionPolicy = "suffix"
	CollisionOverwrite CollisionPolicy = "overwrite"
	CollisionSkip      CollisionPolicy = "skip"
)

var (
	ErrUnsupportedFormat      = errors.New("unsupported export format")
	ErrInvalidQuality         = errors.New("invalid export quality")
	ErrInvalidScale           = errors.New("invalid export scale")
	ErrInvalidTemplate        = errors.New("invalid filename template")
	ErrInvalidDestination     = errors.New("invalid export destination")
	ErrDestinationNotWritable = errors.New("export destination is not writable")
	ErrNoExportableAssets     = errors.New("no online photos available to export")
	ErrInvalidWatermark       = errors.New("invalid watermark options")
	ErrInvalidWatermarkLogo   = errors.New("invalid watermark logo file")
	ErrInvalidFrame           = errors.New("invalid EXIF frame options")
)

// WatermarkMode controls whether and how a watermark is composited onto exported photos.
type WatermarkMode string

const (
	WatermarkNone WatermarkMode = "none"
	WatermarkText WatermarkMode = "text"
	WatermarkLogo WatermarkMode = "logo"
)

// WatermarkAnchor positions a watermark on a 9-grid layout over the photo.
type WatermarkAnchor string

const (
	AnchorTopLeft      WatermarkAnchor = "top-left"
	AnchorTopCenter    WatermarkAnchor = "top-center"
	AnchorTopRight     WatermarkAnchor = "top-right"
	AnchorMiddleLeft   WatermarkAnchor = "middle-left"
	AnchorCenter       WatermarkAnchor = "center"
	AnchorMiddleRight  WatermarkAnchor = "middle-right"
	AnchorBottomLeft   WatermarkAnchor = "bottom-left"
	AnchorBottomCenter WatermarkAnchor = "bottom-center"
	AnchorBottomRight  WatermarkAnchor = "bottom-right"
)

// WatermarkFont selects a builtin typeface style or discovered system font ID
// ("sans", "mono", "italic", or "sys:<hex>") for text watermarks.
type WatermarkFont string

// SystemFont describes a builtin or OS-discovered typeface available for text watermarks.
type SystemFont struct {
	ID        string
	Family    string
	Style     string
	Label     string
	CSSFamily string
	Builtin   bool
}

const (
	WatermarkFontSans   WatermarkFont = "sans"
	WatermarkFontMono   WatermarkFont = "mono"
	WatermarkFontItalic WatermarkFont = "italic"
)

// WatermarkColor selects the text watermark ink swatch.
type WatermarkColor string

const (
	WatermarkColorWhite  WatermarkColor = "white"
	WatermarkColorBlack  WatermarkColor = "black"
	WatermarkColorWarm   WatermarkColor = "warm"
	WatermarkColorSilver WatermarkColor = "silver"
)

// WatermarkOptions configures text or PNG logo watermark compositing.
type WatermarkOptions struct {
	Mode          WatermarkMode   `json:"mode"`
	Text          string          `json:"text,omitempty"`
	Font          WatermarkFont   `json:"font,omitempty"`
	Color         WatermarkColor  `json:"color,omitempty"`
	Shadow        bool            `json:"shadow,omitempty"`
	LogoPath      string          `json:"logo_path,omitempty"`
	SizePercent   float64         `json:"size_percent,omitempty"`
	Anchor        WatermarkAnchor `json:"anchor,omitempty"`
	MarginPercent float64         `json:"margin_percent,omitempty"`
	Opacity       int             `json:"opacity,omitempty"`
}

// FrameTemplate selects a built-in EXIF border frame style.
type FrameTemplate string

const (
	FrameNone     FrameTemplate = "none"
	FrameClassic  FrameTemplate = "classic"
	FrameGallery  FrameTemplate = "gallery"
	FrameDarkroom FrameTemplate = "darkroom"
	FrameInstant  FrameTemplate = "instant"
)

// FrameTone selects the matte paper or darkroom backdrop palette for a frame.
type FrameTone string

const (
	FrameTonePaper    FrameTone = "paper"
	FrameToneWarm     FrameTone = "warm"
	FrameToneDarkroom FrameTone = "darkroom"
)

// FrameFields toggles which resolved shooting metadata items appear in EXIF frames.
type FrameFields struct {
	Camera   bool `json:"camera"`
	Lens     bool `json:"lens"`
	Settings bool `json:"settings"`
	Date     bool `json:"date"`
	Title    bool `json:"title"`
}

// DefaultFrameFields returns the default field visibility for EXIF photo frames.
func DefaultFrameFields() FrameFields {
	return FrameFields{
		Camera:   true,
		Lens:     true,
		Settings: true,
		Date:     true,
		Title:    false,
	}
}

// FrameOptions configures EXIF border frame compositing.
type FrameOptions struct {
	Template FrameTemplate `json:"template"`
	Tone     FrameTone     `json:"tone,omitempty"`
	Fields   FrameFields   `json:"fields"`
}

// ExifMetadata holds effective shooting metadata resolved strictly from
// asset_exif_overrides -> asset_exif (never falling back to file mtime_ns).
type ExifMetadata struct {
	Make            string
	Model           string
	LensModel       string
	FocalLengthMM   *float64
	FocalLength35MM *int64
	Aperture        *float64
	ShutterSpeed    string
	ISO             *int64
	ExposureBias    *float64
	CapturedAt      *time.Time
}

// Options configures a batch or single-asset export run.
type Options struct {
	Format           media.Format
	Quality          int
	ScalePercent     int
	FilenameTemplate string
	CollisionPolicy  CollisionPolicy
	DestinationDir   string
	Watermark        WatermarkOptions
	Frame            FrameOptions
}

// Item describes one resolved source photo inside an export batch.
type Item struct {
	AssetID         int64
	UUID            string
	RootID          int64
	SourcePath      string
	Filename        string
	Title           string
	Width           int
	Height          int
	CapturedAt      *time.Time
	Exif            ExifMetadata
	CollectionTitle string
	Index           int
	Total           int
}

// ItemFailure records a single asset export failure without aborting the batch.
type ItemFailure struct {
	AssetID  int64
	Filename string
	Reason   string
}

// Progress describes live export execution state for UI and Activity monitoring.
type Progress struct {
	JobID           string
	LibraryUUID     string
	Active          bool
	Label           string
	DestinationDir  string
	Completed       int
	Succeeded       int
	Skipped         int
	Failed          int
	Total           int
	QueuedJobs      int
	CurrentFilename string
}

// Summary reports the final outcome of a finished or canceled export job.
type Summary struct {
	JobID          string
	LibraryUUID    string
	Label          string
	DestinationDir string
	Format         media.Format
	Total          int
	Succeeded      int
	Skipped        int
	Failed         int
	MissingSkipped int
	Canceled       bool
	Failures       []ItemFailure
}
