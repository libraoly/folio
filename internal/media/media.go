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

// FileExtension returns the canonical lowercase file extension (including the dot)
// for format, defaulting to ".jpg".
func FileExtension(format Format) string {
	switch format {
	case FormatPNG:
		return ".png"
	case FormatHEIC:
		return ".heic"
	case FormatWebP:
		return ".webp"
	default:
		return ".jpg"
	}
}

// ParseFormat normalizes a format name or extension ("jpg"/"jpeg", "png", "heic", "webp").
func ParseFormat(s string) (Format, bool) {
	switch strings.ToLower(strings.TrimPrefix(strings.TrimSpace(s), ".")) {
	case "jpeg", "jpg":
		return FormatJPEG, true
	case "png":
		return FormatPNG, true
	case "heic":
		return FormatHEIC, true
	case "webp":
		return FormatWebP, true
	default:
		return "", false
	}
}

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

	if ts, ok := parseDateTimeASCIIFast(s, off); ok {
		return ts, true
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

func parseTwoDigits(s string) (int, bool) {
	d0 := s[0] - '0'
	d1 := s[1] - '0'
	if d0 > 9 || d1 > 9 {
		return 0, false
	}
	return int(d0)*10 + int(d1), true
}

func parseFourDigits(s string) (int, bool) {
	hi, ok1 := parseTwoDigits(s[:2])
	lo, ok2 := parseTwoDigits(s[2:4])
	if !ok1 || !ok2 {
		return 0, false
	}
	return hi*100 + lo, true
}

func parseASCIIOffsetSeconds(off string) (int, bool) {
	if off == "" || off == "Z" || off == "z" {
		return 0, off != ""
	}
	sign := 1
	switch off[0] {
	case '+':
	case '-':
		sign = -1
	default:
		return 0, false
	}
	rest := off[1:]
	var hh, mm int
	var ok1, ok2 bool
	switch len(rest) {
	case 5:
		if rest[2] != ':' {
			return 0, false
		}
		hh, ok1 = parseTwoDigits(rest[:2])
		mm, ok2 = parseTwoDigits(rest[3:5])
	case 4:
		hh, ok1 = parseTwoDigits(rest[:2])
		mm, ok2 = parseTwoDigits(rest[2:4])
	default:
		return 0, false
	}
	if !ok1 || !ok2 || hh > 23 || mm > 59 {
		return 0, false
	}
	return sign * (hh*3600 + mm*60), true
}

func parseDateTimeASCIIFast(s, off string) (int64, bool) {
	if len(s) < 19 {
		return 0, false
	}
	sep := s[4]
	if (sep != ':' && sep != '-') || s[7] != sep || (s[10] != ' ' && s[10] != 'T') || s[13] != ':' || s[16] != ':' {
		return 0, false
	}
	year, okY := parseFourDigits(s[0:4])
	month, okM := parseTwoDigits(s[5:7])
	day, okD := parseTwoDigits(s[8:10])
	hour, okH := parseTwoDigits(s[11:13])
	minVal, okMin := parseTwoDigits(s[14:16])
	sec, okSec := parseTwoDigits(s[17:19])
	if !okY || !okM || !okD || !okH || !okMin || !okSec {
		return 0, false
	}
	if month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minVal > 59 || sec > 59 {
		return 0, false
	}

	tail := s[19:]
	var nsec int
	if len(tail) > 0 && tail[0] == '.' {
		tail = tail[1:]
		digits := 0
		mult := 100_000_000
		for digits < len(tail) && tail[digits] >= '0' && tail[digits] <= '9' {
			if digits >= 9 {
				return 0, false
			}
			nsec += int(tail[digits]-'0') * mult
			mult /= 10
			digits++
		}
		if digits == 0 {
			return 0, false
		}
		tail = tail[digits:]
	}

	var offsetSec int
	if len(tail) > 0 {
		parsedOff, ok := parseASCIIOffsetSeconds(tail)
		if !ok {
			return 0, false
		}
		offsetSec = parsedOff
	} else if off != "" {
		if parsedOff, ok := parseASCIIOffsetSeconds(off); ok {
			offsetSec = parsedOff
		}
	}

	t := time.Date(year, time.Month(month), day, hour, minVal, sec, nsec, time.UTC)
	if t.Year() != year || int(t.Month()) != month || t.Day() != day {
		return 0, false
	}
	return t.UnixNano() - int64(offsetSec)*int64(time.Second), true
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
	if w <= 0 || h <= 0 {
		return false
	}
	rowBytes := w * 4
	for y := 0; y < h; y++ {
		row := img.Pix[y*img.Stride : y*img.Stride+rowBytes]
		_ = row[rowBytes-1]
		i := 0
		for ; i+15 < rowBytes; i += 16 {
			if row[i+3]&row[i+7]&row[i+11]&row[i+15] != 255 {
				return true
			}
		}
		for ; i < rowBytes; i += 4 {
			if row[i+3] < 255 {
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

// FlattenAlphaOnWhite composites a straight-alpha *image.NRGBA over solid white
// into a new opaque *image.NRGBA without mutating src.
func FlattenAlphaOnWhite(src *image.NRGBA) *image.NRGBA {
	if src == nil {
		return nil
	}
	b := src.Bounds()
	w := b.Dx()
	h := b.Dy()
	dst := image.NewNRGBA(image.Rect(0, 0, w, h))
	if w <= 0 || h <= 0 {
		return dst
	}
	rowBytes := w * 4
	for y := range h {
		srcRow := src.Pix[y*src.Stride : y*src.Stride+rowBytes]
		dstRow := dst.Pix[y*dst.Stride : y*dst.Stride+rowBytes]
		_ = srcRow[rowBytes-1]
		_ = dstRow[rowBytes-1]
		for off := 0; off < rowBytes; off += 4 {
			a := int(srcRow[off+3])
			if a == 255 {
				dstRow[off] = srcRow[off]
				dstRow[off+1] = srcRow[off+1]
				dstRow[off+2] = srcRow[off+2]
				dstRow[off+3] = 255
				continue
			}
			if a == 0 {
				dstRow[off] = 255
				dstRow[off+1] = 255
				dstRow[off+2] = 255
				dstRow[off+3] = 255
				continue
			}
			whiteTerm := 255*(255-a) + 127
			xr := int(srcRow[off])*a + whiteTerm
			xg := int(srcRow[off+1])*a + whiteTerm
			xb := int(srcRow[off+2])*a + whiteTerm
			dstRow[off] = uint8((xr + 1 + (xr >> 8)) >> 8)   // #nosec G115 -- bounded in [0, 255].
			dstRow[off+1] = uint8((xg + 1 + (xg >> 8)) >> 8) // #nosec G115 -- bounded in [0, 255].
			dstRow[off+2] = uint8((xb + 1 + (xb >> 8)) >> 8) // #nosec G115 -- bounded in [0, 255].
			dstRow[off+3] = 255
		}
	}
	return dst
}

// EncodeDecoded encodes a DecodedImage using backend's fast decoded path when
// available so opaque buffers do not re-scan for transparency.
func EncodeDecoded(backend Backend, decoded DecodedImage, opts EncodeOptions) ([]byte, error) {
	if decEnc, ok := backend.(decodedEncoder); ok {
		return decEnc.encodeDecoded(decoded, opts)
	}
	return backend.Encode(decoded.Image, opts)
}

// stripJPEGMetadataSegments removes APP1 (EXIF/XMP), APP12, APP13 (IPTC/Photoshop),
// and COM marker segments before Start Of Scan while preserving JFIF/SOF/DQT/DHT/SOS.
// Compacts in place inside data to avoid a second allocation.
func stripJPEGMetadataSegments(data []byte) []byte {
	if len(data) < 4 || data[0] != 0xFF || data[1] != 0xD8 {
		return data
	}

	pos := 2
	wPos := -1
	lastCopied := 0

	for pos < len(data) {
		if data[pos] != 0xFF {
			return data
		}
		markerPos := pos
		for pos < len(data) && data[pos] == 0xFF {
			pos++
		}
		if pos >= len(data) {
			break
		}
		marker := data[pos]
		pos++

		if marker == 0xD9 || marker == 0x00 || marker == 0x01 || (marker >= 0xD0 && marker <= 0xD7) || marker == 0xD8 {
			continue
		}
		if marker == 0xDA {
			if wPos < 0 {
				return data
			}
			n := copy(data[wPos:], data[lastCopied:])
			return data[:wPos+n]
		}
		if pos+2 > len(data) {
			return data
		}
		segLen := int(data[pos])<<8 | int(data[pos+1])
		if segLen < 2 || pos+segLen > len(data) {
			return data
		}
		segEnd := pos + segLen

		if marker == 0xE1 || marker == 0xEC || marker == 0xED || marker == 0xFE {
			if wPos < 0 {
				wPos = markerPos
			} else if lastCopied < markerPos {
				wPos += copy(data[wPos:], data[lastCopied:markerPos])
			}
			lastCopied = segEnd
		}
		pos = segEnd
	}

	if wPos < 0 {
		return data
	}
	if lastCopied < len(data) {
		wPos += copy(data[wPos:], data[lastCopied:])
	}
	return data[:wPos]
}

// stripPNGMetadataChunks removes eXIf, tEXt, iTXt, and zTXt chunks while
// preserving IHDR, sRGB/gAMA/cHRM/pHYs, IDAT, and IEND intact.
// Compacts in place inside data to avoid a second allocation.
func stripPNGMetadataChunks(data []byte) []byte {
	const pngSig = "\x89PNG\r\n\x1a\n"
	if len(data) < len(pngSig) || string(data[:len(pngSig)]) != pngSig {
		return data
	}

	pos := len(pngSig)
	wPos := -1
	lastCopied := 0

	for pos+12 <= len(data) {
		chunkLen := int(uint32(data[pos])<<24 | uint32(data[pos+1])<<16 | uint32(data[pos+2])<<8 | uint32(data[pos+3]))
		if chunkLen < 0 || pos+12+chunkLen > len(data) {
			return data
		}
		chunkType := string(data[pos+4 : pos+8])
		chunkEnd := pos + 12 + chunkLen

		switch chunkType {
		case "eXIf", "tEXt", "iTXt", "zTXt":
			if wPos < 0 {
				wPos = pos
			} else if lastCopied < pos {
				wPos += copy(data[wPos:], data[lastCopied:pos])
			}
			lastCopied = chunkEnd
		case "IEND":
			if wPos < 0 {
				return data
			}
			n := copy(data[wPos:], data[lastCopied:chunkEnd])
			return data[:wPos+n]
		}
		pos = chunkEnd
	}

	if wPos < 0 {
		return data
	}
	if lastCopied < len(data) {
		wPos += copy(data[wPos:], data[lastCopied:])
	}
	return data[:wPos]
}
