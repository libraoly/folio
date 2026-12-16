package media

import (
	"context"
	"database/sql"
	"fmt"
	"image"
	"image/draw"
	"math"
	"strconv"
	"strings"
	"time"
)

// Format identifies a canonical still-image encoding format.
type Format string

const (
	FormatJPEG Format = "jpeg"
	FormatPNG  Format = "png"
	FormatHEIC Format = "heic"
	FormatWebP Format = "webp"
)

// Metadata holds normalized display dimensions, orientation, alpha presence,
// color profile info, and extracted EXIF/XMP shooting metadata.
type Metadata struct {
	Width           int
	Height          int
	Orientation     int
	HasAlpha        bool
	ColorSpace      string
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
	GPSLat          sql.NullFloat64
	GPSLon          sql.NullFloat64
	GPSAlt          sql.NullFloat64
	CameraSerial    sql.NullString
	LensSerial      sql.NullString
}

// DecodeOptions configures image decoding and optional downscaling.
type DecodeOptions struct {
	// MaxEdge limits the longest decoded edge in pixels (0 decodes full resolution).
	// Decoders never upscale smaller sources.
	MaxEdge int
	// PreferEmbeddedThumb allows decoders to use an embedded container thumbnail
	// (such as EXIF/HEIF/RAW thumbnails) when generating tiny placeholders.
	PreferEmbeddedThumb bool
}

// DecodedImage holds an sRGB straight-alpha image and whether any pixel has alpha < 255.
type DecodedImage struct {
	Image    *image.NRGBA
	HasAlpha bool
}

// EncodeOptions configures metadata-stripped image encoding.
type EncodeOptions struct {
	Format  Format
	Quality int
}

// MetadataReader extracts normalized EXIF and XMP metadata from media files.
type MetadataReader interface {
	ReadMetadata(ctx context.Context, path string) (Metadata, error)
}

// ImageDecoder decodes and color-converts media files into sRGB images.
type ImageDecoder interface {
	Decode(ctx context.Context, path string, opts DecodeOptions) (DecodedImage, error)
}

// ImageEncoder declares supported output formats and encodes sRGB images with
// all file metadata stripped.
type ImageEncoder interface {
	SupportedFormats() []Format
	Encode(img image.Image, opts EncodeOptions) ([]byte, error)
}

// Backend combines metadata extraction, decoding, and encoding for a platform.
type Backend interface {
	MetadataReader
	ImageDecoder
	ImageEncoder
}

// FormatShutterSpeed formats an exposure time in seconds into camera notation
// such as "1/250" or "2s".
func FormatShutterSpeed(seconds float64) string {
	if seconds <= 0 || math.IsNaN(seconds) || math.IsInf(seconds, 0) {
		return ""
	}
	if seconds <= 0.5 {
		denom := math.Round(1.0 / seconds)
		if denom >= 2 {
			return "1/" + strconv.FormatInt(int64(denom), 10)
		}
	}
	rounded := math.Round(seconds*10) / 10
	if math.Abs(rounded-math.Round(rounded)) < 0.05 {
		return strconv.FormatInt(int64(math.Round(rounded)), 10) + "s"
	}
	return strings.TrimRight(strings.TrimRight(fmt.Sprintf("%.1f", rounded), "0"), ".") + "s"
}

// ParseExifDateTime parses EXIF ("2006:01:02 15:04:05") or ISO-8601 XMP timestamps
// with an optional timezone offset into Unix epoch nanoseconds.
func ParseExifDateTime(raw, offset string) (int64, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0, false
	}
	off := strings.TrimSpace(offset)

	// Fast-path standard EXIF timestamps ("2006:01:02 15:04:05[.999999999]")
	// before trying ISO-8601 RFC3339 formats.
	if len(s) >= 19 && s[4] == ':' && s[7] == ':' {
		loc := time.UTC
		if off != "" {
			if parsedLoc, ok := parseOffsetLocation(off); ok {
				loc = parsedLoc
			}
		}
		layout := "2006:01:02 15:04:05.999999999"
		if len(s) == 19 {
			layout = "2006:01:02 15:04:05"
		}
		if t, err := time.ParseInLocation(layout, s, loc); err == nil {
			return t.UnixNano(), true
		}
	}

	// Try ISO-8601 forms that already embed a zone first.
	for _, layout := range []string{
		time.RFC3339Nano,
		time.RFC3339,
		"2006-01-02T15:04:05.999999999-0700",
		"2006-01-02T15:04:05-0700",
	} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.UnixNano(), true
		}
	}

	loc := time.UTC
	if off != "" {
		if parsedLoc, ok := parseOffsetLocation(off); ok {
			loc = parsedLoc
		}
	}

	for _, layout := range []string{
		"2006:01:02 15:04:05.999999999",
		"2006:01:02 15:04:05",
		"2006-01-02T15:04:05.999999999",
		"2006-01-02T15:04:05",
		"2006-01-02 15:04:05",
	} {
		if t, err := time.ParseInLocation(layout, s, loc); err == nil {
			return t.UnixNano(), true
		}
	}
	return 0, false
}

func parseOffsetLocation(off string) (*time.Location, bool) {
	if off == "Z" || off == "z" {
		return time.UTC, true
	}
	for _, layout := range []string{"-07:00", "-0700"} {
		if t, err := time.Parse(layout, off); err == nil {
			return t.Location(), true
		}
	}
	return nil, false
}

// HasTransparentPixel reports whether any pixel in img has alpha < 255.
func HasTransparentPixel(img *image.NRGBA) bool {
	if img == nil {
		return false
	}
	b := img.Bounds()
	w := b.Dx()
	h := b.Dy()
	for y := 0; y < h; y++ {
		row := img.Pix[y*img.Stride : y*img.Stride+w*4]
		for x := 0; x < w; x++ {
			if row[x*4+3] < 255 {
				return true
			}
		}
	}
	return false
}

func toNRGBAWithoutAlphaScan(img image.Image) *image.NRGBA {
	if nrgba, ok := img.(*image.NRGBA); ok {
		if nrgba.Rect.Min == (image.Point{}) {
			return nrgba
		}
		clone := image.NewNRGBA(image.Rect(0, 0, nrgba.Rect.Dx(), nrgba.Rect.Dy()))
		draw.Draw(clone, clone.Bounds(), nrgba, nrgba.Rect.Min, draw.Src)
		return clone
	}

	b := img.Bounds()
	dst := image.NewNRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(dst, dst.Bounds(), img, b.Min, draw.Src)
	return dst
}

// ToNRGBA normalizes any image.Image into a straight-alpha *image.NRGBA and
// reports whether it contains any non-opaque pixel.
func ToNRGBA(img image.Image) (*image.NRGBA, bool) {
	dst := toNRGBAWithoutAlphaScan(img)
	return dst, HasTransparentPixel(dst)
}
