//go:build darwin

package media

import (
	"errors"
	"fmt"
	"runtime"
	"sync"
	"unsafe"

	"github.com/ebitengine/purego"
)

const (
	cfStringEncodingUTF8 = 0x08000100
	cfNumberSInt64Type   = 4
	cfNumberFloat64Type  = 6

	cgImageAlphaNone              = 0
	cgImageAlphaPremultipliedLast = 1
	cgImageAlphaNoneSkipLast      = 5
	cgImageAlphaNoneSkipFirst     = 6

	cgInterpolationHigh = 3
)

type cgRect struct {
	x float64
	y float64
	w float64
	h float64
}

type darwinAPIs struct {
	// Objective-C runtime autorelease pool functions
	objcAutoreleasePoolPush func() uintptr
	objcAutoreleasePoolPop  func(uintptr)

	// CoreFoundation functions
	cfRelease                       func(uintptr)
	cfGetTypeID                     func(uintptr) uintptr
	cfBooleanGetTypeID              func() uintptr
	cfBooleanGetValue               func(uintptr) bool
	cfNumberGetTypeID               func() uintptr
	cfNumberCreate                  func(uintptr, int, unsafe.Pointer) uintptr
	cfNumberGetValue                func(uintptr, int, unsafe.Pointer) bool
	cfStringGetTypeID               func() uintptr
	cfStringCreateWithBytes         func(uintptr, unsafe.Pointer, int, uint32, bool) uintptr
	cfStringGetLength               func(uintptr) int
	cfStringGetMaxSizeForEncoding   func(int, uint32) int
	cfStringGetCString              func(uintptr, unsafe.Pointer, int, uint32) bool
	cfArrayGetTypeID                func() uintptr
	cfArrayGetCount                 func(uintptr) int
	cfArrayGetValueAtIndex          func(uintptr, int) uintptr
	cfDictionaryGetTypeID           func() uintptr
	cfDictionaryCreate              func(uintptr, unsafe.Pointer, unsafe.Pointer, int, unsafe.Pointer, unsafe.Pointer) uintptr
	cfDictionaryGetValue            func(uintptr, uintptr) uintptr
	cfURLCreateFromFSRepresentation func(uintptr, unsafe.Pointer, int, bool) uintptr
	cfDataCreateMutable             func(uintptr, int) uintptr
	cfDataGetLength                 func(uintptr) int
	cfDataGetBytePtr                func(uintptr) unsafe.Pointer

	// CoreFoundation globals
	kCFBooleanTrue           uintptr
	kCFBooleanFalse          uintptr
	kCFTypeDictionaryKeyCB   unsafe.Pointer
	kCFTypeDictionaryValueCB unsafe.Pointer

	// CoreGraphics functions and globals
	cgColorSpaceCreateWithName    func(uintptr) uintptr
	cgColorSpaceRelease           func(uintptr)
	cgBitmapContextCreate         func(unsafe.Pointer, uintptr, uintptr, uintptr, uintptr, uintptr, uint32) uintptr
	cgBitmapContextCreateImage    func(uintptr) uintptr
	cgContextSetInterpolationQual func(uintptr, int32)
	cgContextDrawImage            func(uintptr, cgRect, uintptr)
	cgContextRelease              func(uintptr)
	cgImageGetWidth               func(uintptr) uintptr
	cgImageGetHeight              func(uintptr) uintptr
	cgImageGetAlphaInfo           func(uintptr) uint32
	cgImageRelease                func(uintptr)
	kCGColorSpaceSRGB             uintptr

	// ImageIO functions
	cgImageSourceCreateWithURL          func(uintptr, uintptr) uintptr
	cgImageSourceCopyPropertiesAtIndex  func(uintptr, uintptr, uintptr) uintptr
	cgImageSourceCopyMetadataAtIndex    func(uintptr, uintptr, uintptr) uintptr
	cgImageSourceCreateImageAtIndex     func(uintptr, uintptr, uintptr) uintptr
	cgImageSourceCreateThumbnailAtIndex func(uintptr, uintptr, uintptr) uintptr
	cgImageMetadataCopyStringWithPath   func(uintptr, uintptr, uintptr) uintptr
	cgImageDestinationCreateWithData    func(uintptr, uintptr, uintptr, uintptr) uintptr
	cgImageDestinationAddImage          func(uintptr, uintptr, uintptr)
	cgImageDestinationFinalize          func(uintptr) bool

	// ImageIO string constants
	kCGImageSourceShouldCache                      uintptr
	kCGImageSourceShouldCacheImmediately           uintptr
	kCGImageSourceCreateThumbnailFromImageAlways   uintptr
	kCGImageSourceCreateThumbnailFromImageIfAbsent uintptr
	kCGImageSourceThumbnailMaxPixelSize            uintptr
	kCGImageSourceCreateThumbnailWithTransform     uintptr

	kCGImagePropertyPixelWidth  uintptr
	kCGImagePropertyPixelHeight uintptr
	kCGImagePropertyOrientation uintptr
	kCGImagePropertyHasAlpha    uintptr
	kCGImagePropertyColorModel  uintptr
	kCGImagePropertyProfileName uintptr

	kCGImagePropertyTIFFDictionary uintptr
	kCGImagePropertyTIFFMake       uintptr
	kCGImagePropertyTIFFModel      uintptr
	kCGImagePropertyTIFFOrient     uintptr
	kCGImagePropertyTIFFDateTime   uintptr

	kCGImagePropertyExifDictionary       uintptr
	kCGImagePropertyExifExposureTime     uintptr
	kCGImagePropertyExifFNumber          uintptr
	kCGImagePropertyExifISOSpeedRatings  uintptr
	kCGImagePropertyExifDateTimeOriginal uintptr
	kCGImagePropertyExifOffsetTimeOrig   uintptr
	kCGImagePropertyExifExposureBias     uintptr
	kCGImagePropertyExifFocalLength      uintptr
	kCGImagePropertyExifFocalLen35mm     uintptr
	kCGImagePropertyExifBodySerial       uintptr
	kCGImagePropertyExifLensModel        uintptr
	kCGImagePropertyExifLensSerial       uintptr

	kCGImagePropertyExifAuxDictionary uintptr
	kCGImagePropertyExifAuxLensModel  uintptr
	kCGImagePropertyExifAuxSerial     uintptr
	kCGImagePropertyExifAuxLensSerial uintptr

	kCGImagePropertyGPSDictionary   uintptr
	kCGImagePropertyGPSLatitude     uintptr
	kCGImagePropertyGPSLatitudeRef  uintptr
	kCGImagePropertyGPSLongitude    uintptr
	kCGImagePropertyGPSLongitudeRef uintptr
	kCGImagePropertyGPSAltitude     uintptr
	kCGImagePropertyGPSAltitudeRef  uintptr

	// Cached process-lifetime immutable handles (never CFRelease'd)
	cfTypeIDString  uintptr
	cfTypeIDNumber  uintptr
	cfTypeIDBoolean uintptr
	cfTypeIDArray   uintptr
	cfTypeIDDict    uintptr

	srgbColorSpace uintptr
	noCacheOpts    uintptr
	utiJPEG        uintptr
	utiPNG         uintptr
	utiHEIC        uintptr

	xmpTIFFMake     uintptr
	xmpTIFFModel    uintptr
	xmpLensModel    uintptr
	xmpAuxLens      uintptr
	xmpDateTimeOrig uintptr
	xmpBodySerial   uintptr
	xmpAuxSerial    uintptr
	xmpLensSerial   uintptr

	kCGImageDestinationLossyQuality uintptr
}

var loadDarwinAPIs = sync.OnceValues(func() (*darwinAPIs, error) {
	cf, err := purego.Dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	if err != nil {
		return nil, fmt.Errorf("dlopen CoreFoundation: %w", err)
	}
	cg, err := purego.Dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	if err != nil {
		return nil, fmt.Errorf("dlopen CoreGraphics: %w", err)
	}
	iio, err := purego.Dlopen("/System/Library/Frameworks/ImageIO.framework/ImageIO", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	if err != nil {
		return nil, fmt.Errorf("dlopen ImageIO: %w", err)
	}
	objcLib, err := purego.Dlopen("/usr/lib/libobjc.A.dylib", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	if err != nil {
		return nil, fmt.Errorf("dlopen libobjc: %w", err)
	}

	dlsymAddr, err := purego.Dlsym(purego.RTLD_DEFAULT, "dlsym")
	if err != nil {
		return nil, fmt.Errorf("dlsym lookup: %w", err)
	}
	var lookupSym func(uintptr, string) unsafe.Pointer
	purego.RegisterFunc(&lookupSym, dlsymAddr)

	api := &darwinAPIs{}

	for _, fn := range []struct {
		lib    uintptr
		name   string
		target any
	}{
		{objcLib, "objc_autoreleasePoolPush", &api.objcAutoreleasePoolPush},
		{objcLib, "objc_autoreleasePoolPop", &api.objcAutoreleasePoolPop},

		{cf, "CFRelease", &api.cfRelease},
		{cf, "CFGetTypeID", &api.cfGetTypeID},
		{cf, "CFBooleanGetTypeID", &api.cfBooleanGetTypeID},
		{cf, "CFBooleanGetValue", &api.cfBooleanGetValue},
		{cf, "CFNumberGetTypeID", &api.cfNumberGetTypeID},
		{cf, "CFNumberCreate", &api.cfNumberCreate},
		{cf, "CFNumberGetValue", &api.cfNumberGetValue},
		{cf, "CFStringGetTypeID", &api.cfStringGetTypeID},
		{cf, "CFStringCreateWithBytes", &api.cfStringCreateWithBytes},
		{cf, "CFStringGetLength", &api.cfStringGetLength},
		{cf, "CFStringGetMaximumSizeForEncoding", &api.cfStringGetMaxSizeForEncoding},
		{cf, "CFStringGetCString", &api.cfStringGetCString},
		{cf, "CFArrayGetTypeID", &api.cfArrayGetTypeID},
		{cf, "CFArrayGetCount", &api.cfArrayGetCount},
		{cf, "CFArrayGetValueAtIndex", &api.cfArrayGetValueAtIndex},
		{cf, "CFDictionaryGetTypeID", &api.cfDictionaryGetTypeID},
		{cf, "CFDictionaryCreate", &api.cfDictionaryCreate},
		{cf, "CFDictionaryGetValue", &api.cfDictionaryGetValue},
		{cf, "CFURLCreateFromFileSystemRepresentation", &api.cfURLCreateFromFSRepresentation},
		{cf, "CFDataCreateMutable", &api.cfDataCreateMutable},
		{cf, "CFDataGetLength", &api.cfDataGetLength},
		{cf, "CFDataGetBytePtr", &api.cfDataGetBytePtr},

		{cg, "CGColorSpaceCreateWithName", &api.cgColorSpaceCreateWithName},
		{cg, "CGColorSpaceRelease", &api.cgColorSpaceRelease},
		{cg, "CGBitmapContextCreate", &api.cgBitmapContextCreate},
		{cg, "CGBitmapContextCreateImage", &api.cgBitmapContextCreateImage},
		{cg, "CGContextSetInterpolationQuality", &api.cgContextSetInterpolationQual},
		{cg, "CGContextDrawImage", &api.cgContextDrawImage},
		{cg, "CGContextRelease", &api.cgContextRelease},
		{cg, "CGImageGetWidth", &api.cgImageGetWidth},
		{cg, "CGImageGetHeight", &api.cgImageGetHeight},
		{cg, "CGImageGetAlphaInfo", &api.cgImageGetAlphaInfo},
		{cg, "CGImageRelease", &api.cgImageRelease},

		{iio, "CGImageSourceCreateWithURL", &api.cgImageSourceCreateWithURL},
		{iio, "CGImageSourceCopyPropertiesAtIndex", &api.cgImageSourceCopyPropertiesAtIndex},
		{iio, "CGImageSourceCopyMetadataAtIndex", &api.cgImageSourceCopyMetadataAtIndex},
		{iio, "CGImageSourceCreateImageAtIndex", &api.cgImageSourceCreateImageAtIndex},
		{iio, "CGImageSourceCreateThumbnailAtIndex", &api.cgImageSourceCreateThumbnailAtIndex},
		{iio, "CGImageMetadataCopyStringValueWithPath", &api.cgImageMetadataCopyStringWithPath},
		{iio, "CGImageDestinationCreateWithData", &api.cgImageDestinationCreateWithData},
		{iio, "CGImageDestinationAddImage", &api.cgImageDestinationAddImage},
		{iio, "CGImageDestinationFinalize", &api.cgImageDestinationFinalize},
	} {
		addr, symErr := purego.Dlsym(fn.lib, fn.name)
		if symErr != nil {
			return nil, fmt.Errorf("dlsym %s: %w", fn.name, symErr)
		}
		purego.RegisterFunc(fn.target, addr)
	}

	api.kCFTypeDictionaryKeyCB = lookupSym(cf, "kCFTypeDictionaryKeyCallBacks")
	api.kCFTypeDictionaryValueCB = lookupSym(cf, "kCFTypeDictionaryValueCallBacks")
	if api.kCFTypeDictionaryKeyCB == nil || api.kCFTypeDictionaryValueCB == nil {
		return nil, errors.New("CoreFoundation dictionary callbacks unavailable")
	}

	for _, sym := range []struct {
		lib    uintptr
		name   string
		target *uintptr
	}{
		{cf, "kCFBooleanTrue", &api.kCFBooleanTrue},
		{cf, "kCFBooleanFalse", &api.kCFBooleanFalse},
		{cg, "kCGColorSpaceSRGB", &api.kCGColorSpaceSRGB},

		{iio, "kCGImageSourceShouldCache", &api.kCGImageSourceShouldCache},
		{iio, "kCGImageSourceShouldCacheImmediately", &api.kCGImageSourceShouldCacheImmediately},
		{iio, "kCGImageSourceCreateThumbnailFromImageAlways", &api.kCGImageSourceCreateThumbnailFromImageAlways},
		{iio, "kCGImageSourceCreateThumbnailFromImageIfAbsent", &api.kCGImageSourceCreateThumbnailFromImageIfAbsent},
		{iio, "kCGImageSourceThumbnailMaxPixelSize", &api.kCGImageSourceThumbnailMaxPixelSize},
		{iio, "kCGImageSourceCreateThumbnailWithTransform", &api.kCGImageSourceCreateThumbnailWithTransform},

		{iio, "kCGImagePropertyPixelWidth", &api.kCGImagePropertyPixelWidth},
		{iio, "kCGImagePropertyPixelHeight", &api.kCGImagePropertyPixelHeight},
		{iio, "kCGImagePropertyOrientation", &api.kCGImagePropertyOrientation},
		{iio, "kCGImagePropertyHasAlpha", &api.kCGImagePropertyHasAlpha},
		{iio, "kCGImagePropertyColorModel", &api.kCGImagePropertyColorModel},
		{iio, "kCGImagePropertyProfileName", &api.kCGImagePropertyProfileName},

		{iio, "kCGImagePropertyTIFFDictionary", &api.kCGImagePropertyTIFFDictionary},
		{iio, "kCGImagePropertyTIFFMake", &api.kCGImagePropertyTIFFMake},
		{iio, "kCGImagePropertyTIFFModel", &api.kCGImagePropertyTIFFModel},
		{iio, "kCGImagePropertyTIFFOrientation", &api.kCGImagePropertyTIFFOrient},
		{iio, "kCGImagePropertyTIFFDateTime", &api.kCGImagePropertyTIFFDateTime},

		{iio, "kCGImagePropertyExifDictionary", &api.kCGImagePropertyExifDictionary},
		{iio, "kCGImagePropertyExifExposureTime", &api.kCGImagePropertyExifExposureTime},
		{iio, "kCGImagePropertyExifFNumber", &api.kCGImagePropertyExifFNumber},
		{iio, "kCGImagePropertyExifISOSpeedRatings", &api.kCGImagePropertyExifISOSpeedRatings},
		{iio, "kCGImagePropertyExifDateTimeOriginal", &api.kCGImagePropertyExifDateTimeOriginal},
		{iio, "kCGImagePropertyExifOffsetTimeOriginal", &api.kCGImagePropertyExifOffsetTimeOrig},
		{iio, "kCGImagePropertyExifExposureBiasValue", &api.kCGImagePropertyExifExposureBias},
		{iio, "kCGImagePropertyExifFocalLength", &api.kCGImagePropertyExifFocalLength},
		{iio, "kCGImagePropertyExifFocalLenIn35mmFilm", &api.kCGImagePropertyExifFocalLen35mm},
		{iio, "kCGImagePropertyExifBodySerialNumber", &api.kCGImagePropertyExifBodySerial},
		{iio, "kCGImagePropertyExifLensModel", &api.kCGImagePropertyExifLensModel},
		{iio, "kCGImagePropertyExifLensSerialNumber", &api.kCGImagePropertyExifLensSerial},

		{iio, "kCGImagePropertyExifAuxDictionary", &api.kCGImagePropertyExifAuxDictionary},
		{iio, "kCGImagePropertyExifAuxLensModel", &api.kCGImagePropertyExifAuxLensModel},
		{iio, "kCGImagePropertyExifAuxSerialNumber", &api.kCGImagePropertyExifAuxSerial},
		{iio, "kCGImagePropertyExifAuxLensSerialNumber", &api.kCGImagePropertyExifAuxLensSerial},

		{iio, "kCGImagePropertyGPSDictionary", &api.kCGImagePropertyGPSDictionary},
		{iio, "kCGImagePropertyGPSLatitude", &api.kCGImagePropertyGPSLatitude},
		{iio, "kCGImagePropertyGPSLatitudeRef", &api.kCGImagePropertyGPSLatitudeRef},
		{iio, "kCGImagePropertyGPSLongitude", &api.kCGImagePropertyGPSLongitude},
		{iio, "kCGImagePropertyGPSLongitudeRef", &api.kCGImagePropertyGPSLongitudeRef},
		{iio, "kCGImagePropertyGPSAltitude", &api.kCGImagePropertyGPSAltitude},
		{iio, "kCGImagePropertyGPSAltitudeRef", &api.kCGImagePropertyGPSAltitudeRef},

		{iio, "kCGImageDestinationLossyCompressionQuality", &api.kCGImageDestinationLossyQuality},
	} {
		addr := lookupSym(sym.lib, sym.name)
		if addr == nil {
			return nil, fmt.Errorf("symbol %s unavailable", sym.name)
		}
		*sym.target = *(*uintptr)(addr)
		if *sym.target == 0 {
			return nil, fmt.Errorf("symbol %s resolved to nil", sym.name)
		}
	}

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)

	api.cfTypeIDString = api.cfStringGetTypeID()
	api.cfTypeIDNumber = api.cfNumberGetTypeID()
	api.cfTypeIDBoolean = api.cfBooleanGetTypeID()
	api.cfTypeIDArray = api.cfArrayGetTypeID()
	api.cfTypeIDDict = api.cfDictionaryGetTypeID()

	api.srgbColorSpace = api.cgColorSpaceCreateWithName(api.kCGColorSpaceSRGB)
	if api.srgbColorSpace == 0 {
		return nil, errors.New("create cached sRGB CGColorSpace failed")
	}
	api.noCacheOpts = api.newDict([]uintptr{api.kCGImageSourceShouldCache}, []uintptr{api.kCFBooleanFalse})
	api.utiJPEG = api.newCFString("public.jpeg")
	api.utiPNG = api.newCFString("public.png")
	api.utiHEIC = api.newCFString("public.heic")
	if api.utiJPEG == 0 || api.utiPNG == 0 || api.utiHEIC == 0 {
		return nil, errors.New("create cached UTI CFStrings failed")
	}

	api.xmpTIFFMake = api.newCFString("tiff:Make")
	api.xmpTIFFModel = api.newCFString("tiff:Model")
	api.xmpLensModel = api.newCFString("exifEX:LensModel")
	api.xmpAuxLens = api.newCFString("aux:Lens")
	api.xmpDateTimeOrig = api.newCFString("exif:DateTimeOriginal")
	api.xmpBodySerial = api.newCFString("exifEX:BodySerialNumber")
	api.xmpAuxSerial = api.newCFString("aux:SerialNumber")
	api.xmpLensSerial = api.newCFString("exifEX:LensSerialNumber")

	return api, nil
})

func (api *darwinAPIs) openImageSource(path string) (uintptr, error) {
	if path == "" {
		return 0, errors.New("empty media path")
	}
	b := []byte(path)
	// #nosec G103 -- purego FFI requires passing the path byte buffer to CFURLCreateFromFileSystemRepresentation.
	cfURL := api.cfURLCreateFromFSRepresentation(0, unsafe.Pointer(&b[0]), len(b), false)
	runtime.KeepAlive(b)
	if cfURL == 0 {
		return 0, fmt.Errorf("create CFURL for %s failed", path)
	}
	defer api.releaseCF(cfURL)

	src := api.cgImageSourceCreateWithURL(cfURL, 0)
	if src == 0 {
		return 0, fmt.Errorf("CGImageSourceCreateWithURL failed for %s", path)
	}
	return src, nil
}

func (api *darwinAPIs) releaseCF(ref uintptr) {
	if ref != 0 {
		api.cfRelease(ref)
	}
}

func (api *darwinAPIs) newCFString(s string) uintptr {
	b := []byte(s)
	if len(b) == 0 {
		var empty [1]byte
		// #nosec G103 -- purego FFI pointer for empty CFString.
		res := api.cfStringCreateWithBytes(0, unsafe.Pointer(&empty[0]), 0, cfStringEncodingUTF8, false)
		runtime.KeepAlive(empty)
		return res
	}
	// #nosec G103 -- purego FFI requires passing UTF-8 bytes pointer to CFStringCreateWithBytes.
	res := api.cfStringCreateWithBytes(0, unsafe.Pointer(&b[0]), len(b), cfStringEncodingUTF8, false)
	runtime.KeepAlive(b)
	return res
}

func (api *darwinAPIs) newCFInt64(v int64) uintptr {
	// #nosec G103 -- purego FFI requires passing pointer to int64 value for CFNumberCreate.
	res := api.cfNumberCreate(0, cfNumberSInt64Type, unsafe.Pointer(&v))
	runtime.KeepAlive(v)
	return res
}

func (api *darwinAPIs) newCFFloat64(v float64) uintptr {
	// #nosec G103 -- purego FFI requires passing pointer to float64 value for CFNumberCreate.
	res := api.cfNumberCreate(0, cfNumberFloat64Type, unsafe.Pointer(&v))
	runtime.KeepAlive(v)
	return res
}

func (api *darwinAPIs) newDict(keys, vals []uintptr) uintptr {
	if len(keys) == 0 || len(keys) != len(vals) {
		return 0
	}
	// #nosec G103 -- purego FFI requires passing key/value array base pointers to CFDictionaryCreate.
	res := api.cfDictionaryCreate(
		0,
		unsafe.Pointer(&keys[0]),
		unsafe.Pointer(&vals[0]),
		len(keys),
		api.kCFTypeDictionaryKeyCB,
		api.kCFTypeDictionaryValueCB,
	)
	runtime.KeepAlive(keys)
	runtime.KeepAlive(vals)
	return res
}

func (api *darwinAPIs) readCFString(ref uintptr) (string, bool) {
	if ref == 0 || api.cfGetTypeID(ref) != api.cfTypeIDString {
		return "", false
	}
	length := api.cfStringGetLength(ref)
	if length <= 0 {
		return "", length == 0
	}
	maxLen := api.cfStringGetMaxSizeForEncoding(length, cfStringEncodingUTF8)
	if maxLen < 0 {
		return "", false
	}
	maxSize := maxLen + 1
	buf := make([]byte, maxSize)
	// #nosec G103 -- purego FFI requires passing C buffer pointer to CFStringGetCString.
	ok := api.cfStringGetCString(ref, unsafe.Pointer(&buf[0]), maxSize, cfStringEncodingUTF8)
	runtime.KeepAlive(buf)
	if !ok {
		return "", false
	}
	for i, c := range buf {
		if c == 0 {
			return string(buf[:i]), true
		}
	}
	return string(buf), true
}

func (api *darwinAPIs) readCFInt64(ref uintptr) (int64, bool) {
	if ref == 0 || api.cfGetTypeID(ref) != api.cfTypeIDNumber {
		return 0, false
	}
	var out int64
	// #nosec G103 -- purego FFI requires passing output pointer to CFNumberGetValue.
	ok := api.cfNumberGetValue(ref, cfNumberSInt64Type, unsafe.Pointer(&out))
	return out, ok
}

func (api *darwinAPIs) readCFFloat64(ref uintptr) (float64, bool) {
	if ref == 0 || api.cfGetTypeID(ref) != api.cfTypeIDNumber {
		return 0, false
	}
	var out float64
	// #nosec G103 -- purego FFI requires passing output pointer to CFNumberGetValue.
	ok := api.cfNumberGetValue(ref, cfNumberFloat64Type, unsafe.Pointer(&out))
	return out, ok
}

func (api *darwinAPIs) readCFBool(ref uintptr) (bool, bool) {
	if ref == 0 || api.cfGetTypeID(ref) != api.cfTypeIDBoolean {
		return false, false
	}
	return api.cfBooleanGetValue(ref), true
}

func (api *darwinAPIs) dictValue(dict, key uintptr) uintptr {
	if dict == 0 || key == 0 || api.cfGetTypeID(dict) != api.cfTypeIDDict {
		return 0
	}
	return api.cfDictionaryGetValue(dict, key)
}

func (api *darwinAPIs) dictString(dict, key uintptr) (string, bool) {
	return api.readCFString(api.dictValue(dict, key))
}

func (api *darwinAPIs) dictInt(dict, key uintptr) (int64, bool) {
	return api.readCFInt64(api.dictValue(dict, key))
}

func (api *darwinAPIs) dictFloat(dict, key uintptr) (float64, bool) {
	return api.readCFFloat64(api.dictValue(dict, key))
}
