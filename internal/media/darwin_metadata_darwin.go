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

	scratch := acquireCFScratch()
	defer releaseCFScratch(scratch)

	meta := extractProperties(api, props, scratch)

	if needsXMPFallback(&meta) {
		if xmp := api.cgImageSourceCopyMetadataAtIndex(src, 0, api.noCacheOpts); xmp != 0 {
			mergeXMPFallback(api, xmp, &meta, scratch)
			api.releaseCF(xmp)
		}
	}

	return meta, nil
}

func needsXMPFallback(meta *Metadata) bool {
	return !meta.Make.Valid ||
		!meta.Model.Valid ||
		!meta.LensModel.Valid ||
		!meta.CapturedAt.Valid ||
		!meta.CameraSerial.Valid ||
		!meta.LensSerial.Valid
}

func extractProperties(api *darwinAPIs, props uintptr, scratch *cfScratch) Metadata {
	meta := Metadata{Orientation: 1}
	propsDict := api.asDict(props)
	if propsDict == 0 {
		return meta
	}

	if w, ok := api.dictIntUnchecked(propsDict, api.kCGImagePropertyPixelWidth, scratch); ok {
		meta.Width = int(w)
	}
	if h, ok := api.dictIntUnchecked(propsDict, api.kCGImagePropertyPixelHeight, scratch); ok {
		meta.Height = int(h)
	}
	if hasAlpha, ok := api.readCFBool(api.cfDictionaryGetValue(propsDict, api.kCGImagePropertyHasAlpha)); ok {
		meta.HasAlpha = hasAlpha
	}
	if profile, ok := api.dictStringUnchecked(propsDict, api.kCGImagePropertyProfileName, scratch); ok && profile != "" {
		meta.ColorSpace = profile
	} else if cm, ok := api.dictStringUnchecked(propsDict, api.kCGImagePropertyColorModel, scratch); ok {
		meta.ColorSpace = cm
	}

	if orient, ok := api.dictIntUnchecked(propsDict, api.kCGImagePropertyOrientation, scratch); ok && orient >= 1 && orient <= 8 {
		meta.Orientation = int(orient)
	}

	var tiffDateTime string
	if tiffDict := api.subDict(propsDict, api.kCGImagePropertyTIFFDictionary); tiffDict != 0 {
		if makeStr, ok := api.dictStringUnchecked(tiffDict, api.kCGImagePropertyTIFFMake, scratch); ok && makeStr != "" {
			meta.Make = sql.NullString{String: makeStr, Valid: true}
		}
		if modelStr, ok := api.dictStringUnchecked(tiffDict, api.kCGImagePropertyTIFFModel, scratch); ok && modelStr != "" {
			meta.Model = sql.NullString{String: modelStr, Valid: true}
		}
		if meta.Orientation == 1 {
			if orient, ok := api.dictIntUnchecked(tiffDict, api.kCGImagePropertyTIFFOrient, scratch); ok && orient >= 1 && orient <= 8 {
				meta.Orientation = int(orient)
			}
		}
		if dt, ok := api.dictStringUnchecked(tiffDict, api.kCGImagePropertyTIFFDateTime, scratch); ok {
			tiffDateTime = dt
		}
	}

	if meta.Orientation >= 5 && meta.Orientation <= 8 {
		meta.Width, meta.Height = meta.Height, meta.Width
	}

	if exifDict := api.subDict(propsDict, api.kCGImagePropertyExifDictionary); exifDict != 0 {
		if lens, ok := api.dictStringUnchecked(exifDict, api.kCGImagePropertyExifLensModel, scratch); ok && lens != "" {
			meta.LensModel = sql.NullString{String: lens, Valid: true}
		}
		if fl, ok := api.dictFloatUnchecked(exifDict, api.kCGImagePropertyExifFocalLength, scratch); ok {
			meta.FocalLengthMM = sql.NullFloat64{Float64: fl, Valid: true}
		}
		if fl35, ok := api.dictIntUnchecked(exifDict, api.kCGImagePropertyExifFocalLen35mm, scratch); ok {
			meta.FocalLength35MM = sql.NullInt64{Int64: fl35, Valid: true}
		}
		if ap, ok := api.dictFloatUnchecked(exifDict, api.kCGImagePropertyExifFNumber, scratch); ok {
			meta.Aperture = sql.NullFloat64{Float64: ap, Valid: true}
		}
		if exp, ok := api.dictFloatUnchecked(exifDict, api.kCGImagePropertyExifExposureTime, scratch); ok {
			if formatted := FormatShutterSpeed(exp); formatted != "" {
				meta.ShutterSpeed = sql.NullString{String: formatted, Valid: true}
			}
		}
		if iso, ok := extractISO(api, api.cfDictionaryGetValue(exifDict, api.kCGImagePropertyExifISOSpeedRatings), scratch); ok {
			meta.ISO = sql.NullInt64{Int64: iso, Valid: true}
		}
		if bias, ok := api.dictFloatUnchecked(exifDict, api.kCGImagePropertyExifExposureBias, scratch); ok {
			meta.ExposureBias = sql.NullFloat64{Float64: bias, Valid: true}
		}
		if bodySerial, ok := api.dictStringUnchecked(exifDict, api.kCGImagePropertyExifBodySerial, scratch); ok && bodySerial != "" {
			meta.CameraSerial = sql.NullString{String: bodySerial, Valid: true}
		}
		if lensSerial, ok := api.dictStringUnchecked(exifDict, api.kCGImagePropertyExifLensSerial, scratch); ok && lensSerial != "" {
			meta.LensSerial = sql.NullString{String: lensSerial, Valid: true}
		}

		dtRaw, _ := api.dictStringUnchecked(exifDict, api.kCGImagePropertyExifDateTimeOriginal, scratch)
		if dtRaw == "" {
			dtRaw = tiffDateTime
		}
		offset, _ := api.dictStringUnchecked(exifDict, api.kCGImagePropertyExifOffsetTimeOrig, scratch)
		if ts, ok := ParseExifDateTime(dtRaw, offset); ok {
			meta.CapturedAt = sql.NullInt64{Int64: ts, Valid: true}
		}
	} else if ts, ok := ParseExifDateTime(tiffDateTime, ""); ok {
		meta.CapturedAt = sql.NullInt64{Int64: ts, Valid: true}
	}

	if auxDict := api.subDict(propsDict, api.kCGImagePropertyExifAuxDictionary); auxDict != 0 {
		if !meta.LensModel.Valid {
			if lens, ok := api.dictStringUnchecked(auxDict, api.kCGImagePropertyExifAuxLensModel, scratch); ok && lens != "" {
				meta.LensModel = sql.NullString{String: lens, Valid: true}
			}
		}
		if !meta.CameraSerial.Valid {
			if serial, ok := api.dictStringUnchecked(auxDict, api.kCGImagePropertyExifAuxSerial, scratch); ok && serial != "" {
				meta.CameraSerial = sql.NullString{String: serial, Valid: true}
			}
		}
		if !meta.LensSerial.Valid {
			if serial, ok := api.dictStringUnchecked(auxDict, api.kCGImagePropertyExifAuxLensSerial, scratch); ok && serial != "" {
				meta.LensSerial = sql.NullString{String: serial, Valid: true}
			}
		}
	}

	if gpsDict := api.subDict(propsDict, api.kCGImagePropertyGPSDictionary); gpsDict != 0 {
		if lat, ok := api.dictFloatUnchecked(gpsDict, api.kCGImagePropertyGPSLatitude, scratch); ok {
			if ref, ok := api.dictStringUnchecked(gpsDict, api.kCGImagePropertyGPSLatitudeRef, scratch); ok && ref == "S" {
				lat = -lat
			}
			meta.GPSLat = sql.NullFloat64{Float64: lat, Valid: true}
		}
		if lon, ok := api.dictFloatUnchecked(gpsDict, api.kCGImagePropertyGPSLongitude, scratch); ok {
			if ref, ok := api.dictStringUnchecked(gpsDict, api.kCGImagePropertyGPSLongitudeRef, scratch); ok && ref == "W" {
				lon = -lon
			}
			meta.GPSLon = sql.NullFloat64{Float64: lon, Valid: true}
		}
		if alt, ok := api.dictFloatUnchecked(gpsDict, api.kCGImagePropertyGPSAltitude, scratch); ok {
			if ref, ok := api.dictIntUnchecked(gpsDict, api.kCGImagePropertyGPSAltitudeRef, scratch); ok && ref == 1 {
				alt = -alt
			}
			meta.GPSAlt = sql.NullFloat64{Float64: alt, Valid: true}
		}
	}

	return meta
}

func extractISO(api *darwinAPIs, ref uintptr, scratch *cfScratch) (int64, bool) {
	if ref == 0 {
		return 0, false
	}
	if api.cfGetTypeID(ref) == api.cfTypeIDArray {
		if api.cfArrayGetCount(ref) > 0 {
			return api.readCFInt64WithScratch(api.cfArrayGetValueAtIndex(ref, 0), scratch)
		}
		return 0, false
	}
	return api.readCFInt64WithScratch(ref, scratch)
}

func mergeXMPFallback(api *darwinAPIs, xmp uintptr, meta *Metadata, scratch *cfScratch) {
	readPath := func(cfPath uintptr) (string, bool) {
		if cfPath == 0 {
			return "", false
		}
		val := api.cgImageMetadataCopyStringWithPath(xmp, 0, cfPath)
		if val == 0 {
			return "", false
		}
		defer api.releaseCF(val)
		return api.readCFStringWithScratch(val, scratch)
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
