//go:build darwin

package media

import (
	"bytes"
	"errors"
	"fmt"
	"runtime"
	"sync"
	"sync/atomic"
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

	cgRenderingIntentDefault = 0
	cgInterpolationHigh      = 3

	maxCFStringPtrScanLen = 4096
)

type cgRect struct {
	x float64
	y float64
	w float64
	h float64
}

type cfScratch struct {
	i64 int64
	f64 float64
	buf [256]byte
}

var cfScratchPool = sync.Pool{
	New: func() any {
		return new(cfScratch)
	},
}

func acquireCFScratch() *cfScratch {
	return cfScratchPool.Get().(*cfScratch)
}

func releaseCFScratch(s *cfScratch) {
	if s != nil {
		cfScratchPool.Put(s)
	}
}

type darwinAPIs struct {
	// Function addresses for zero-alloc purego.SyscallN calls.
	fnObjcAutoreleasePoolPush uintptr
	fnObjcAutoreleasePoolPop  uintptr

	fnCFRelease                       uintptr
	fnCFGetTypeID                     uintptr
	fnCFBooleanGetTypeID              uintptr
	fnCFBooleanGetValue               uintptr
	fnCFNumberGetTypeID               uintptr
	fnCFNumberCreate                  uintptr
	fnCFNumberGetValue                uintptr
	fnCFStringGetTypeID               uintptr
	fnCFStringCreateWithBytes         uintptr
	fnCFStringGetLength               uintptr
	fnCFStringGetMaxSizeForEncoding   uintptr
	fnCFStringGetCString              uintptr
	fnCFArrayGetTypeID                uintptr
	fnCFArrayGetCount                 uintptr
	fnCFArrayGetValueAtIndex          uintptr
	fnCFDictionaryGetTypeID           uintptr
	fnCFDictionaryCreate              uintptr
	fnCFDictionaryGetValue            uintptr
	fnCFURLCreateFromFSRepresentation uintptr
	fnCFDataCreateMutable             uintptr
	fnCFDataGetLength                 uintptr

	fnCGColorSpaceCreateWithName    uintptr
	fnCGColorSpaceRelease           uintptr
	fnCGColorSpaceGetName           uintptr
	fnCGBitmapContextCreate         uintptr
	fnCGBitmapContextCreateImage    uintptr
	fnCGBitmapContextGetBytesPerRow uintptr
	fnCGContextSetInterpolationQual uintptr
	fnCGContextRelease              uintptr
	fnCGImageCreate                 uintptr
	fnCGImageGetWidth               uintptr
	fnCGImageGetHeight              uintptr
	fnCGImageGetBitsPerComponent    uintptr
	fnCGImageGetAlphaInfo           uintptr
	fnCGImageGetColorSpace          uintptr
	fnCGImageRelease                uintptr
	fnCGDataProviderCreateWithData  uintptr
	fnCGDataProviderRelease         uintptr

	fnCGImageSourceCreateWithURL          uintptr
	fnCGImageSourceCopyPropertiesAtIndex  uintptr
	fnCGImageSourceCopyMetadataAtIndex    uintptr
	fnCGImageSourceCreateImageAtIndex     uintptr
	fnCGImageSourceCreateThumbnailAtIndex uintptr
	fnCGImageMetadataCopyStringWithPath   uintptr
	fnCGImageDestinationCreateWithData    uintptr
	fnCGImageDestinationAddImage          uintptr
	fnCGImageDestinationFinalize          uintptr

	// Functions taking structs/floats or returning unsafe.Pointer stay on RegisterFunc.
	cgContextDrawImage     func(uintptr, cgRect, uintptr)
	cfDataGetBytePtr       func(uintptr) unsafe.Pointer
	cgBitmapContextGetData func(uintptr) unsafe.Pointer
	cfStringGetCStringPtr  func(uintptr, uint32) unsafe.Pointer

	// CoreFoundation globals
	kCFBooleanTrue           uintptr
	kCFBooleanFalse          uintptr
	kCFTypeDictionaryKeyCB   unsafe.Pointer
	kCFTypeDictionaryValueCB unsafe.Pointer

	kCGColorSpaceSRGB uintptr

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

	srgbColorSpace    uintptr
	noCacheOpts       uintptr
	thumbOptsEmbedded uintptr // <=100px embedded-preferred options
	thumbOptsGrid800  uintptr // <=800px always-decode options
	thumbOptsPrev2560 uintptr // <=2560px always-decode options
	utiJPEG           uintptr
	utiPNG            uintptr
	utiHEIC           uintptr
	qualityDictMu     sync.Mutex
	qualityDicts      [101]atomic.Uintptr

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
		target *uintptr
	}{
		{objcLib, "objc_autoreleasePoolPush", &api.fnObjcAutoreleasePoolPush},
		{objcLib, "objc_autoreleasePoolPop", &api.fnObjcAutoreleasePoolPop},

		{cf, "CFRelease", &api.fnCFRelease},
		{cf, "CFGetTypeID", &api.fnCFGetTypeID},
		{cf, "CFBooleanGetTypeID", &api.fnCFBooleanGetTypeID},
		{cf, "CFBooleanGetValue", &api.fnCFBooleanGetValue},
		{cf, "CFNumberGetTypeID", &api.fnCFNumberGetTypeID},
		{cf, "CFNumberCreate", &api.fnCFNumberCreate},
		{cf, "CFNumberGetValue", &api.fnCFNumberGetValue},
		{cf, "CFStringGetTypeID", &api.fnCFStringGetTypeID},
		{cf, "CFStringCreateWithBytes", &api.fnCFStringCreateWithBytes},
		{cf, "CFStringGetLength", &api.fnCFStringGetLength},
		{cf, "CFStringGetMaximumSizeForEncoding", &api.fnCFStringGetMaxSizeForEncoding},
		{cf, "CFStringGetCString", &api.fnCFStringGetCString},
		{cf, "CFArrayGetTypeID", &api.fnCFArrayGetTypeID},
		{cf, "CFArrayGetCount", &api.fnCFArrayGetCount},
		{cf, "CFArrayGetValueAtIndex", &api.fnCFArrayGetValueAtIndex},
		{cf, "CFDictionaryGetTypeID", &api.fnCFDictionaryGetTypeID},
		{cf, "CFDictionaryCreate", &api.fnCFDictionaryCreate},
		{cf, "CFDictionaryGetValue", &api.fnCFDictionaryGetValue},
		{cf, "CFURLCreateFromFileSystemRepresentation", &api.fnCFURLCreateFromFSRepresentation},
		{cf, "CFDataCreateMutable", &api.fnCFDataCreateMutable},
		{cf, "CFDataGetLength", &api.fnCFDataGetLength},

		{cg, "CGColorSpaceCreateWithName", &api.fnCGColorSpaceCreateWithName},
		{cg, "CGColorSpaceRelease", &api.fnCGColorSpaceRelease},
		{cg, "CGColorSpaceGetName", &api.fnCGColorSpaceGetName},
		{cg, "CGBitmapContextCreate", &api.fnCGBitmapContextCreate},
		{cg, "CGBitmapContextCreateImage", &api.fnCGBitmapContextCreateImage},
		{cg, "CGBitmapContextGetBytesPerRow", &api.fnCGBitmapContextGetBytesPerRow},
		{cg, "CGContextSetInterpolationQuality", &api.fnCGContextSetInterpolationQual},
		{cg, "CGContextRelease", &api.fnCGContextRelease},
		{cg, "CGImageCreate", &api.fnCGImageCreate},
		{cg, "CGImageGetWidth", &api.fnCGImageGetWidth},
		{cg, "CGImageGetHeight", &api.fnCGImageGetHeight},
		{cg, "CGImageGetBitsPerComponent", &api.fnCGImageGetBitsPerComponent},
		{cg, "CGImageGetAlphaInfo", &api.fnCGImageGetAlphaInfo},
		{cg, "CGImageGetColorSpace", &api.fnCGImageGetColorSpace},
		{cg, "CGImageRelease", &api.fnCGImageRelease},
		{cg, "CGDataProviderCreateWithData", &api.fnCGDataProviderCreateWithData},
		{cg, "CGDataProviderRelease", &api.fnCGDataProviderRelease},

		{iio, "CGImageSourceCreateWithURL", &api.fnCGImageSourceCreateWithURL},
		{iio, "CGImageSourceCopyPropertiesAtIndex", &api.fnCGImageSourceCopyPropertiesAtIndex},
		{iio, "CGImageSourceCopyMetadataAtIndex", &api.fnCGImageSourceCopyMetadataAtIndex},
		{iio, "CGImageSourceCreateImageAtIndex", &api.fnCGImageSourceCreateImageAtIndex},
		{iio, "CGImageSourceCreateThumbnailAtIndex", &api.fnCGImageSourceCreateThumbnailAtIndex},
		{iio, "CGImageMetadataCopyStringValueWithPath", &api.fnCGImageMetadataCopyStringWithPath},
		{iio, "CGImageDestinationCreateWithData", &api.fnCGImageDestinationCreateWithData},
		{iio, "CGImageDestinationAddImage", &api.fnCGImageDestinationAddImage},
		{iio, "CGImageDestinationFinalize", &api.fnCGImageDestinationFinalize},
	} {
		addr, symErr := purego.Dlsym(fn.lib, fn.name)
		if symErr != nil {
			return nil, fmt.Errorf("dlsym %s: %w", fn.name, symErr)
		}
		*fn.target = addr
	}

	for _, fn := range []struct {
		lib    uintptr
		name   string
		target any
	}{
		{cg, "CGContextDrawImage", &api.cgContextDrawImage},
		{cf, "CFDataGetBytePtr", &api.cfDataGetBytePtr},
		{cg, "CGBitmapContextGetData", &api.cgBitmapContextGetData},
		{cf, "CFStringGetCStringPtr", &api.cfStringGetCStringPtr},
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
	api.thumbOptsEmbedded = api.newThumbOptsDict(ThumbHashMaxEdge, true)
	api.thumbOptsGrid800 = api.newThumbOptsDict(GridThumbMaxEdge, false)
	api.thumbOptsPrev2560 = api.newThumbOptsDict(PreviewMaxEdge, false)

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

func (api *darwinAPIs) newThumbOptsDict(targetMax int, preferEmbedded bool) uintptr {
	createThumbKey := api.kCGImageSourceCreateThumbnailFromImageAlways
	if preferEmbedded {
		createThumbKey = api.kCGImageSourceCreateThumbnailFromImageIfAbsent
	}
	keys := [5]uintptr{
		createThumbKey,
		api.kCGImageSourceCreateThumbnailWithTransform,
		api.kCGImageSourceShouldCache,
		api.kCGImageSourceShouldCacheImmediately,
		api.kCGImageSourceThumbnailMaxPixelSize,
	}
	vals := [5]uintptr{
		api.kCFBooleanTrue,
		api.kCFBooleanTrue,
		api.kCFBooleanFalse,
		api.kCFBooleanTrue,
		0,
	}
	n := 4
	var maxSizeNum uintptr
	if targetMax > 0 {
		maxSizeNum = api.newCFInt64(int64(targetMax))
		if maxSizeNum != 0 {
			defer api.releaseCF(maxSizeNum)
			vals[4] = maxSizeNum
			n = 5
		}
	}
	return api.newDict(keys[:n], vals[:n])
}

func (api *darwinAPIs) acquireThumbOpts(targetMax int, preferEmbedded bool) (dict uintptr, owned bool) {
	if preferEmbedded && targetMax == ThumbHashMaxEdge && api.thumbOptsEmbedded != 0 {
		return api.thumbOptsEmbedded, false
	}
	if !preferEmbedded {
		switch targetMax {
		case GridThumbMaxEdge:
			if api.thumbOptsGrid800 != 0 {
				return api.thumbOptsGrid800, false
			}
		case PreviewMaxEdge:
			if api.thumbOptsPrev2560 != 0 {
				return api.thumbOptsPrev2560, false
			}
		}
	}
	return api.newThumbOptsDict(targetMax, preferEmbedded), true
}

func (api *darwinAPIs) qualityDict(q int) uintptr {
	if q <= 0 {
		q = 85
	} else if q > 100 {
		q = 100
	}
	if d := api.qualityDicts[q].Load(); d != 0 {
		return d
	}
	api.qualityDictMu.Lock()
	defer api.qualityDictMu.Unlock()
	if d := api.qualityDicts[q].Load(); d != 0 {
		return d
	}
	qNum := api.newCFFloat64(float64(q) / 100.0)
	if qNum == 0 {
		return 0
	}
	defer api.releaseCF(qNum)
	keys := [1]uintptr{api.kCGImageDestinationLossyQuality}
	vals := [1]uintptr{qNum}
	d := api.newDict(keys[:], vals[:])
	if d != 0 {
		api.qualityDicts[q].Store(d)
	}
	return d
}

// SyscallN wrappers (zero reflect/heap allocation).
func (api *darwinAPIs) objcAutoreleasePoolPush() uintptr {
	r, _, _ := purego.SyscallN(api.fnObjcAutoreleasePoolPush)
	return r
}

func (api *darwinAPIs) objcAutoreleasePoolPop(pool uintptr) {
	purego.SyscallN(api.fnObjcAutoreleasePoolPop, pool)
}

func (api *darwinAPIs) cfRelease(ref uintptr) {
	purego.SyscallN(api.fnCFRelease, ref)
}

func (api *darwinAPIs) cfGetTypeID(ref uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCFGetTypeID, ref)
	return r
}

func (api *darwinAPIs) cfBooleanGetTypeID() uintptr {
	r, _, _ := purego.SyscallN(api.fnCFBooleanGetTypeID)
	return r
}

func (api *darwinAPIs) cfBooleanGetValue(ref uintptr) bool {
	r, _, _ := purego.SyscallN(api.fnCFBooleanGetValue, ref)
	return r&0xff != 0
}

func (api *darwinAPIs) cfNumberGetTypeID() uintptr {
	r, _, _ := purego.SyscallN(api.fnCFNumberGetTypeID)
	return r
}

func (api *darwinAPIs) cfNumberCreate(alloc uintptr, numType int, valuePtr unsafe.Pointer) uintptr {
	r, _, _ := purego.SyscallN(api.fnCFNumberCreate, alloc, uintptr(numType), uintptr(valuePtr))
	return r
}

func (api *darwinAPIs) cfNumberGetValue(ref uintptr, numType int, valuePtr unsafe.Pointer) bool {
	r, _, _ := purego.SyscallN(api.fnCFNumberGetValue, ref, uintptr(numType), uintptr(valuePtr))
	return r&0xff != 0
}

func (api *darwinAPIs) cfStringGetTypeID() uintptr {
	r, _, _ := purego.SyscallN(api.fnCFStringGetTypeID)
	return r
}

func (api *darwinAPIs) cfStringCreateWithBytes(alloc uintptr, bytesPtr unsafe.Pointer, numBytes int, enc uint32, isExternal bool) uintptr {
	var ext uintptr
	if isExternal {
		ext = 1
	}
	r, _, _ := purego.SyscallN(api.fnCFStringCreateWithBytes, alloc, uintptr(bytesPtr), uintptr(numBytes), uintptr(enc), ext)
	return r
}

func (api *darwinAPIs) cfStringGetLength(ref uintptr) int {
	r, _, _ := purego.SyscallN(api.fnCFStringGetLength, ref)
	return int(r)
}

func (api *darwinAPIs) cfStringGetMaxSizeForEncoding(length int, enc uint32) int {
	r, _, _ := purego.SyscallN(api.fnCFStringGetMaxSizeForEncoding, uintptr(length), uintptr(enc))
	return int(r)
}

func (api *darwinAPIs) cfStringGetCString(ref uintptr, buf unsafe.Pointer, bufSize int, enc uint32) bool {
	r, _, _ := purego.SyscallN(api.fnCFStringGetCString, ref, uintptr(buf), uintptr(bufSize), uintptr(enc))
	return r&0xff != 0
}

func (api *darwinAPIs) cfArrayGetTypeID() uintptr {
	r, _, _ := purego.SyscallN(api.fnCFArrayGetTypeID)
	return r
}

func (api *darwinAPIs) cfArrayGetCount(arr uintptr) int {
	r, _, _ := purego.SyscallN(api.fnCFArrayGetCount, arr)
	return int(r)
}

func (api *darwinAPIs) cfArrayGetValueAtIndex(arr uintptr, idx int) uintptr {
	r, _, _ := purego.SyscallN(api.fnCFArrayGetValueAtIndex, arr, uintptr(idx))
	return r
}

func (api *darwinAPIs) cfDictionaryGetTypeID() uintptr {
	r, _, _ := purego.SyscallN(api.fnCFDictionaryGetTypeID)
	return r
}

func (api *darwinAPIs) cfDictionaryCreate(alloc uintptr, keys, vals unsafe.Pointer, count int, keyCB, valCB unsafe.Pointer) uintptr {
	r, _, _ := purego.SyscallN(api.fnCFDictionaryCreate, alloc, uintptr(keys), uintptr(vals), uintptr(count), uintptr(keyCB), uintptr(valCB))
	return r
}

func (api *darwinAPIs) cfDictionaryGetValue(dict, key uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCFDictionaryGetValue, dict, key)
	return r
}

func (api *darwinAPIs) cfURLCreateFromFSRepresentation(alloc uintptr, buf unsafe.Pointer, bufLen int, isDir bool) uintptr {
	var dir uintptr
	if isDir {
		dir = 1
	}
	r, _, _ := purego.SyscallN(api.fnCFURLCreateFromFSRepresentation, alloc, uintptr(buf), uintptr(bufLen), dir)
	return r
}

func (api *darwinAPIs) cfDataCreateMutable(alloc uintptr, cap int) uintptr {
	r, _, _ := purego.SyscallN(api.fnCFDataCreateMutable, alloc, uintptr(cap))
	return r
}

func (api *darwinAPIs) cfDataGetLength(data uintptr) int {
	r, _, _ := purego.SyscallN(api.fnCFDataGetLength, data)
	return int(r)
}

func (api *darwinAPIs) cgColorSpaceCreateWithName(name uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGColorSpaceCreateWithName, name)
	return r
}

func (api *darwinAPIs) cgColorSpaceRelease(cs uintptr) {
	purego.SyscallN(api.fnCGColorSpaceRelease, cs)
}

func (api *darwinAPIs) cgColorSpaceGetName(cs uintptr) uintptr {
	if cs == 0 {
		return 0
	}
	r, _, _ := purego.SyscallN(api.fnCGColorSpaceGetName, cs)
	return r
}

func (api *darwinAPIs) cgBitmapContextCreate(data unsafe.Pointer, w, h, bpc, bpr, cs uintptr, bitmapInfo uint32) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGBitmapContextCreate, uintptr(data), w, h, bpc, bpr, cs, uintptr(bitmapInfo))
	return r
}

func (api *darwinAPIs) cgBitmapContextCreateImage(ctx uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGBitmapContextCreateImage, ctx)
	return r
}

func (api *darwinAPIs) cgBitmapContextGetBytesPerRow(ctx uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGBitmapContextGetBytesPerRow, ctx)
	return r
}

func (api *darwinAPIs) cgContextSetInterpolationQual(ctx uintptr, qual int32) {
	purego.SyscallN(api.fnCGContextSetInterpolationQual, ctx, uintptr(qual)) // #nosec G115 -- CGInterpolationQuality constants are small non-negative enums.
}

func (api *darwinAPIs) cgContextRelease(ctx uintptr) {
	purego.SyscallN(api.fnCGContextRelease, ctx)
}

func (api *darwinAPIs) cgImageCreate(w, h, bpc, bpp, bpr, cs uintptr, bitmapInfo uint32, provider, decode uintptr, shouldInterpolate bool, intent uint32) uintptr {
	var interp uintptr
	if shouldInterpolate {
		interp = 1
	}
	r, _, _ := purego.SyscallN(api.fnCGImageCreate, w, h, bpc, bpp, bpr, cs, uintptr(bitmapInfo), provider, decode, interp, uintptr(intent))
	return r
}

func (api *darwinAPIs) cgImageGetWidth(img uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageGetWidth, img)
	return r
}

func (api *darwinAPIs) cgImageGetHeight(img uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageGetHeight, img)
	return r
}

func (api *darwinAPIs) cgImageGetBitsPerComponent(img uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageGetBitsPerComponent, img)
	return r
}

func (api *darwinAPIs) cgImageGetAlphaInfo(img uintptr) uint32 {
	r, _, _ := purego.SyscallN(api.fnCGImageGetAlphaInfo, img)
	return uint32(r) // #nosec G115 -- CGImageAlphaInfo is a small unsigned C enum.
}

func (api *darwinAPIs) cgImageGetColorSpace(img uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageGetColorSpace, img)
	return r
}

func (api *darwinAPIs) cgImageRelease(img uintptr) {
	purego.SyscallN(api.fnCGImageRelease, img)
}

func (api *darwinAPIs) cgDataProviderCreateWithData(info uintptr, data unsafe.Pointer, size, releaseCB uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGDataProviderCreateWithData, info, uintptr(data), size, releaseCB)
	return r
}

func (api *darwinAPIs) cgDataProviderRelease(provider uintptr) {
	purego.SyscallN(api.fnCGDataProviderRelease, provider)
}

func (api *darwinAPIs) cgImageSourceCreateWithURL(url, opts uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageSourceCreateWithURL, url, opts)
	return r
}

func (api *darwinAPIs) cgImageSourceCopyPropertiesAtIndex(src, idx, opts uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageSourceCopyPropertiesAtIndex, src, idx, opts)
	return r
}

func (api *darwinAPIs) cgImageSourceCopyMetadataAtIndex(src, idx, opts uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageSourceCopyMetadataAtIndex, src, idx, opts)
	return r
}

func (api *darwinAPIs) cgImageSourceCreateImageAtIndex(src, idx, opts uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageSourceCreateImageAtIndex, src, idx, opts)
	return r
}

func (api *darwinAPIs) cgImageSourceCreateThumbnailAtIndex(src, idx, opts uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageSourceCreateThumbnailAtIndex, src, idx, opts)
	return r
}

func (api *darwinAPIs) cgImageMetadataCopyStringWithPath(meta, parent, path uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageMetadataCopyStringWithPath, meta, parent, path)
	return r
}

func (api *darwinAPIs) cgImageDestinationCreateWithData(data, uti, count, opts uintptr) uintptr {
	r, _, _ := purego.SyscallN(api.fnCGImageDestinationCreateWithData, data, uti, count, opts)
	return r
}

func (api *darwinAPIs) cgImageDestinationAddImage(dest, img, props uintptr) {
	purego.SyscallN(api.fnCGImageDestinationAddImage, dest, img, props)
}

func (api *darwinAPIs) cgImageDestinationFinalize(dest uintptr) bool {
	r, _, _ := purego.SyscallN(api.fnCGImageDestinationFinalize, dest)
	return r&0xff != 0
}

func (api *darwinAPIs) openImageSource(path string) (uintptr, error) {
	if path == "" {
		return 0, errors.New("empty media path")
	}
	// #nosec G103 -- purego FFI requires passing the path byte pointer to CFURLCreateFromFileSystemRepresentation.
	cfURL := api.cfURLCreateFromFSRepresentation(0, unsafe.Pointer(unsafe.StringData(path)), len(path), false)
	runtime.KeepAlive(path)
	if cfURL == 0 {
		return 0, fmt.Errorf("create CFURL for %s failed", path)
	}
	defer api.releaseCF(cfURL)

	src := api.cgImageSourceCreateWithURL(cfURL, api.noCacheOpts)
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
	if len(s) == 0 {
		var empty [1]byte
		// #nosec G103 -- purego FFI pointer for empty CFString.
		res := api.cfStringCreateWithBytes(0, unsafe.Pointer(&empty[0]), 0, cfStringEncodingUTF8, false)
		runtime.KeepAlive(empty)
		return res
	}
	// #nosec G103 -- purego FFI requires passing UTF-8 bytes pointer to CFStringCreateWithBytes.
	res := api.cfStringCreateWithBytes(0, unsafe.Pointer(unsafe.StringData(s)), len(s), cfStringEncodingUTF8, false)
	runtime.KeepAlive(s)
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

func (api *darwinAPIs) readCFStringWithScratch(ref uintptr, scratch *cfScratch) (string, bool) {
	if ref == 0 || api.cfGetTypeID(ref) != api.cfTypeIDString {
		return "", false
	}
	if ptr := api.cfStringGetCStringPtr(ref, cfStringEncodingUTF8); ptr != nil {
		for i := range maxCFStringPtrScanLen {
			// #nosec G103 -- scanning NUL-terminated CFString UTF-8 backing storage one byte at a time while ref is valid.
			if *(*byte)(unsafe.Add(ptr, i)) == 0 {
				if i == 0 {
					return "", true
				}
				return string(unsafe.Slice((*byte)(ptr), i)), true
			}
		}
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
	var buf []byte
	if scratch != nil && maxSize <= len(scratch.buf) {
		buf = scratch.buf[:maxSize]
	} else {
		buf = make([]byte, maxSize)
	}
	// #nosec G103 -- purego FFI requires passing C buffer pointer to CFStringGetCString.
	ok := api.cfStringGetCString(ref, unsafe.Pointer(&buf[0]), maxSize, cfStringEncodingUTF8)
	runtime.KeepAlive(buf)
	if !ok {
		return "", false
	}
	if nul := bytes.IndexByte(buf, 0); nul >= 0 {
		return string(buf[:nul]), true
	}
	return string(buf), true
}

func (api *darwinAPIs) readCFInt64WithScratch(ref uintptr, scratch *cfScratch) (int64, bool) {
	if ref == 0 || api.cfGetTypeID(ref) != api.cfTypeIDNumber {
		return 0, false
	}
	// #nosec G103 -- purego FFI requires passing output pointer to CFNumberGetValue.
	ok := api.cfNumberGetValue(ref, cfNumberSInt64Type, unsafe.Pointer(&scratch.i64))
	return scratch.i64, ok
}

func (api *darwinAPIs) readCFFloat64WithScratch(ref uintptr, scratch *cfScratch) (float64, bool) {
	if ref == 0 || api.cfGetTypeID(ref) != api.cfTypeIDNumber {
		return 0, false
	}
	// #nosec G103 -- purego FFI requires passing output pointer to CFNumberGetValue.
	ok := api.cfNumberGetValue(ref, cfNumberFloat64Type, unsafe.Pointer(&scratch.f64))
	return scratch.f64, ok
}

func (api *darwinAPIs) readCFBool(ref uintptr) (bool, bool) {
	if ref == 0 || api.cfGetTypeID(ref) != api.cfTypeIDBoolean {
		return false, false
	}
	return api.cfBooleanGetValue(ref), true
}

func (api *darwinAPIs) asDict(ref uintptr) uintptr {
	if ref == 0 || api.cfGetTypeID(ref) != api.cfTypeIDDict {
		return 0
	}
	return ref
}

func (api *darwinAPIs) subDict(parent, key uintptr) uintptr {
	if parent == 0 || key == 0 {
		return 0
	}
	return api.asDict(api.cfDictionaryGetValue(parent, key))
}

func (api *darwinAPIs) dictIntUnchecked(dict, key uintptr, scratch *cfScratch) (int64, bool) {
	if dict == 0 || key == 0 {
		return 0, false
	}
	return api.readCFInt64WithScratch(api.cfDictionaryGetValue(dict, key), scratch)
}

func (api *darwinAPIs) dictFloatUnchecked(dict, key uintptr, scratch *cfScratch) (float64, bool) {
	if dict == 0 || key == 0 {
		return 0, false
	}
	return api.readCFFloat64WithScratch(api.cfDictionaryGetValue(dict, key), scratch)
}

func (api *darwinAPIs) dictStringUnchecked(dict, key uintptr, scratch *cfScratch) (string, bool) {
	if dict == 0 || key == 0 {
		return "", false
	}
	return api.readCFStringWithScratch(api.cfDictionaryGetValue(dict, key), scratch)
}
