//go:build darwin

package media

import (
	"context"
	"database/sql"
	"fmt"
	"runtime"
)

func (darwinBackend) ReadMetadata(ctx context.Context, path string) (Metadata, error) {
	if err := ctx.Err(); err != nil {
		return Metadata{}, err
	}
	api, err := loadDarwinAPIs()
	if err != nil {
		return Metadata{}, err
	}

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)

	src, err := api.openImageSource(path)
	if err != nil {
		return Metadata{}, err
	}
	defer api.releaseCF(src)

	props := api.cgImageSourceCopyPropertiesAtIndex(src, 0, api.noCacheOpts)
	if props == 0 {
		return Metadata{}, fmt.Errorf("read image properties for %s: ImageIO returned nil", path)
	}
	defer api.releaseCF(props)

	meta := extractProperties(api, props)

	xmp := api.cgImageSourceCopyMetadataAtIndex(src, 0, api.noCacheOpts)
	if xmp != 0 {
		defer api.releaseCF(xmp)
		mergeXMPFallback(api, xmp, &meta)
	}

	return meta, nil
}

func extractProperties(api *darwinAPIs, props uintptr) Metadata {
	meta := Metadata{Orientation: 1}

	if w, ok := api.dictInt(props, api.kCGImagePropertyPixelWidth); ok {
		meta.Width = int(w)
	}
	if h, ok := api.dictInt(props, api.kCGImagePropertyPixelHeight); ok {
		meta.Height = int(h)
	}
	if hasAlpha, ok := api.readCFBool(api.dictValue(props, api.kCGImagePropertyHasAlpha)); ok {
		meta.HasAlpha = hasAlpha
	}
	if profile, ok := api.dictString(props, api.kCGImagePropertyProfileName); ok && profile != "" {
		meta.ColorSpace = profile
	} else if cm, ok := api.dictString(props, api.kCGImagePropertyColorModel); ok {
		meta.ColorSpace = cm
	}

	if orient, ok := api.dictInt(props, api.kCGImagePropertyOrientation); ok && orient >= 1 && orient <= 8 {
		meta.Orientation = int(orient)
	}

	var tiffDateTime string
	if tiffDict := api.dictValue(props, api.kCGImagePropertyTIFFDictionary); tiffDict != 0 {
		if makeStr, ok := api.dictString(tiffDict, api.kCGImagePropertyTIFFMake); ok && makeStr != "" {
			meta.Make = sql.NullString{String: makeStr, Valid: true}
		}
		if modelStr, ok := api.dictString(tiffDict, api.kCGImagePropertyTIFFModel); ok && modelStr != "" {
			meta.Model = sql.NullString{String: modelStr, Valid: true}
		}
		if meta.Orientation == 1 {
			if orient, ok := api.dictInt(tiffDict, api.kCGImagePropertyTIFFOrient); ok && orient >= 1 && orient <= 8 {
				meta.Orientation = int(orient)
			}
		}
		if dt, ok := api.dictString(tiffDict, api.kCGImagePropertyTIFFDateTime); ok {
			tiffDateTime = dt
		}
	}

	if meta.Orientation >= 5 && meta.Orientation <= 8 {
		meta.Width, meta.Height = meta.Height, meta.Width
	}

	if exifDict := api.dictValue(props, api.kCGImagePropertyExifDictionary); exifDict != 0 {
		if lens, ok := api.dictString(exifDict, api.kCGImagePropertyExifLensModel); ok && lens != "" {
			meta.LensModel = sql.NullString{String: lens, Valid: true}
		}
		if fl, ok := api.dictFloat(exifDict, api.kCGImagePropertyExifFocalLength); ok {
			meta.FocalLengthMM = sql.NullFloat64{Float64: fl, Valid: true}
		}
		if fl35, ok := api.dictInt(exifDict, api.kCGImagePropertyExifFocalLen35mm); ok {
			meta.FocalLength35MM = sql.NullInt64{Int64: fl35, Valid: true}
		}
		if ap, ok := api.dictFloat(exifDict, api.kCGImagePropertyExifFNumber); ok {
			meta.Aperture = sql.NullFloat64{Float64: ap, Valid: true}
		}
		if exp, ok := api.dictFloat(exifDict, api.kCGImagePropertyExifExposureTime); ok {
			if formatted := FormatShutterSpeed(exp); formatted != "" {
				meta.ShutterSpeed = sql.NullString{String: formatted, Valid: true}
			}
		}
		if iso, ok := extractISO(api, api.dictValue(exifDict, api.kCGImagePropertyExifISOSpeedRatings)); ok {
			meta.ISO = sql.NullInt64{Int64: iso, Valid: true}
		}
		if bias, ok := api.dictFloat(exifDict, api.kCGImagePropertyExifExposureBias); ok {
			meta.ExposureBias = sql.NullFloat64{Float64: bias, Valid: true}
		}
		if bodySerial, ok := api.dictString(exifDict, api.kCGImagePropertyExifBodySerial); ok && bodySerial != "" {
			meta.CameraSerial = sql.NullString{String: bodySerial, Valid: true}
		}
		if lensSerial, ok := api.dictString(exifDict, api.kCGImagePropertyExifLensSerial); ok && lensSerial != "" {
			meta.LensSerial = sql.NullString{String: lensSerial, Valid: true}
		}

		dtRaw, _ := api.dictString(exifDict, api.kCGImagePropertyExifDateTimeOriginal)
		if dtRaw == "" {
			dtRaw = tiffDateTime
		}
		offset, _ := api.dictString(exifDict, api.kCGImagePropertyExifOffsetTimeOrig)
		if ts, ok := ParseExifDateTime(dtRaw, offset); ok {
			meta.CapturedAt = sql.NullInt64{Int64: ts, Valid: true}
		}
	} else if ts, ok := ParseExifDateTime(tiffDateTime, ""); ok {
		meta.CapturedAt = sql.NullInt64{Int64: ts, Valid: true}
	}

	if auxDict := api.dictValue(props, api.kCGImagePropertyExifAuxDictionary); auxDict != 0 {
		if !meta.LensModel.Valid {
			if lens, ok := api.dictString(auxDict, api.kCGImagePropertyExifAuxLensModel); ok && lens != "" {
				meta.LensModel = sql.NullString{String: lens, Valid: true}
			}
		}
		if !meta.CameraSerial.Valid {
			if serial, ok := api.dictString(auxDict, api.kCGImagePropertyExifAuxSerial); ok && serial != "" {
				meta.CameraSerial = sql.NullString{String: serial, Valid: true}
			}
		}
		if !meta.LensSerial.Valid {
			if serial, ok := api.dictString(auxDict, api.kCGImagePropertyExifAuxLensSerial); ok && serial != "" {
				meta.LensSerial = sql.NullString{String: serial, Valid: true}
			}
		}
	}

	if gpsDict := api.dictValue(props, api.kCGImagePropertyGPSDictionary); gpsDict != 0 {
		if lat, ok := api.dictFloat(gpsDict, api.kCGImagePropertyGPSLatitude); ok {
			if ref, ok := api.dictString(gpsDict, api.kCGImagePropertyGPSLatitudeRef); ok && ref == "S" {
				lat = -lat
			}
			meta.GPSLat = sql.NullFloat64{Float64: lat, Valid: true}
		}
		if lon, ok := api.dictFloat(gpsDict, api.kCGImagePropertyGPSLongitude); ok {
			if ref, ok := api.dictString(gpsDict, api.kCGImagePropertyGPSLongitudeRef); ok && ref == "W" {
				lon = -lon
			}
			meta.GPSLon = sql.NullFloat64{Float64: lon, Valid: true}
		}
		if alt, ok := api.dictFloat(gpsDict, api.kCGImagePropertyGPSAltitude); ok {
			if ref, ok := api.dictInt(gpsDict, api.kCGImagePropertyGPSAltitudeRef); ok && ref == 1 {
				alt = -alt
			}
			meta.GPSAlt = sql.NullFloat64{Float64: alt, Valid: true}
		}
	}

	return meta
}

func extractISO(api *darwinAPIs, ref uintptr) (int64, bool) {
	if ref == 0 {
		return 0, false
	}
	if api.cfGetTypeID(ref) == api.cfTypeIDArray {
		if api.cfArrayGetCount(ref) > 0 {
			return api.readCFInt64(api.cfArrayGetValueAtIndex(ref, 0))
		}
		return 0, false
	}
	return api.readCFInt64(ref)
}

func mergeXMPFallback(api *darwinAPIs, xmp uintptr, meta *Metadata) {
	readPath := func(cfPath uintptr) (string, bool) {
		if cfPath == 0 {
			return "", false
		}
		val := api.cgImageMetadataCopyStringWithPath(xmp, 0, cfPath)
		if val == 0 {
			return "", false
		}
		defer api.releaseCF(val)
		return api.readCFString(val)
	}

	if !meta.Make.Valid {
		if v, ok := readPath(api.xmpTIFFMake); ok && v != "" {
			meta.Make = sql.NullString{String: v, Valid: true}
		}
	}
	if !meta.Model.Valid {
		if v, ok := readPath(api.xmpTIFFModel); ok && v != "" {
			meta.Model = sql.NullString{String: v, Valid: true}
		}
	}
	if !meta.LensModel.Valid {
		if v, ok := readPath(api.xmpLensModel); ok && v != "" {
			meta.LensModel = sql.NullString{String: v, Valid: true}
		} else if v, ok := readPath(api.xmpAuxLens); ok && v != "" {
			meta.LensModel = sql.NullString{String: v, Valid: true}
		}
	}
	if !meta.CapturedAt.Valid {
		if v, ok := readPath(api.xmpDateTimeOrig); ok && v != "" {
			if ts, ok := ParseExifDateTime(v, ""); ok {
				meta.CapturedAt = sql.NullInt64{Int64: ts, Valid: true}
			}
		}
	}
	if !meta.CameraSerial.Valid {
		if v, ok := readPath(api.xmpBodySerial); ok && v != "" {
			meta.CameraSerial = sql.NullString{String: v, Valid: true}
		} else if v, ok := readPath(api.xmpAuxSerial); ok && v != "" {
			meta.CameraSerial = sql.NullString{String: v, Valid: true}
		}
	}
	if !meta.LensSerial.Valid {
		if v, ok := readPath(api.xmpLensSerial); ok && v != "" {
			meta.LensSerial = sql.NullString{String: v, Valid: true}
		}
	}
}
