//go:build darwin

package media

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"image"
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

type darwinBackend struct{}

// NewBackend returns the macOS ImageIO + CoreGraphics purego backend.
func NewBackend() Backend {
	return darwinBackend{}
}

func (darwinBackend) SupportedFormats() []Format {
	return []Format{FormatJPEG, FormatPNG, FormatHEIC}
}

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

func (darwinBackend) Decode(ctx context.Context, path string, opts DecodeOptions) (DecodedImage, error) {
	if err := ctx.Err(); err != nil {
		return DecodedImage{}, err
	}
	api, err := loadDarwinAPIs()
	if err != nil {
		return DecodedImage{}, err
	}

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)

	src, err := api.openImageSource(path)
	if err != nil {
		return DecodedImage{}, err
	}
	defer api.releaseCF(src)

	var srcMax int
	if props := api.cgImageSourceCopyPropertiesAtIndex(src, 0, api.noCacheOpts); props != 0 {
		w, _ := api.dictInt(props, api.kCGImagePropertyPixelWidth)
		h, _ := api.dictInt(props, api.kCGImagePropertyPixelHeight)
		api.releaseCF(props)
		srcMax = max(int(w), int(h))
	}

	targetMax := srcMax
	if opts.MaxEdge > 0 {
		if srcMax > 0 {
			targetMax = min(opts.MaxEdge, srcMax)
		} else {
			targetMax = opts.MaxEdge
		}
	}

	createThumbKey := api.kCGImageSourceCreateThumbnailFromImageAlways
	if opts.PreferEmbeddedThumb {
		createThumbKey = api.kCGImageSourceCreateThumbnailFromImageIfAbsent
	}

	keys := []uintptr{
		createThumbKey,
		api.kCGImageSourceCreateThumbnailWithTransform,
		api.kCGImageSourceShouldCache,
		api.kCGImageSourceShouldCacheImmediately,
	}
	vals := []uintptr{
		api.kCFBooleanTrue,
		api.kCFBooleanTrue,
		api.kCFBooleanFalse,
		api.kCFBooleanTrue,
	}

	var maxSizeNum uintptr
	if targetMax > 0 {
		maxSizeNum = api.newCFInt64(int64(targetMax))
		if maxSizeNum != 0 {
			defer api.releaseCF(maxSizeNum)
			keys = append(keys, api.kCGImageSourceThumbnailMaxPixelSize)
			vals = append(vals, maxSizeNum)
		}
	}

	thumbOpts := api.newDict(keys, vals)
	if thumbOpts != 0 {
		defer api.releaseCF(thumbOpts)
	}

	cgImg := api.cgImageSourceCreateThumbnailAtIndex(src, 0, thumbOpts)
	if cgImg == 0 {
		cgImg = api.cgImageSourceCreateImageAtIndex(src, 0, api.noCacheOpts)
	}
	if cgImg == 0 {
		return DecodedImage{}, fmt.Errorf("decode image %s: ImageIO returned nil", path)
	}
	defer api.cgImageRelease(cgImg)

	w := int(api.cgImageGetWidth(cgImg))
	h := int(api.cgImageGetHeight(cgImg))
	if w <= 0 || h <= 0 {
		return DecodedImage{}, fmt.Errorf("decoded image %s has invalid dimensions %dx%d", path, w, h)
	}

	alphaInfo := api.cgImageGetAlphaInfo(cgImg)
	mayHaveAlpha := alphaInfo != cgImageAlphaNone &&
		alphaInfo != cgImageAlphaNoneSkipLast &&
		alphaInfo != cgImageAlphaNoneSkipFirst

	var bitmapInfo uint32 = cgImageAlphaNoneSkipLast
	if mayHaveAlpha {
		bitmapInfo = cgImageAlphaPremultipliedLast
	}

	nrgba := image.NewNRGBA(image.Rect(0, 0, w, h))
	defer runtime.KeepAlive(nrgba.Pix)
	// #nosec G103 -- purego FFI requires passing the slice backing pointer to CGBitmapContextCreate.
	bmCtx := api.cgBitmapContextCreate(
		unsafe.Pointer(&nrgba.Pix[0]),
		uintptr(w),
		uintptr(h),
		8,
		uintptr(nrgba.Stride),
		api.srgbColorSpace,
		bitmapInfo,
	)
	if bmCtx == 0 {
		return DecodedImage{}, fmt.Errorf("CGBitmapContextCreate failed for %dx%d", w, h)
	}
	defer api.cgContextRelease(bmCtx)

	api.cgContextSetInterpolationQual(bmCtx, cgInterpolationHigh)
	api.cgContextDrawImage(bmCtx, cgRect{x: 0, y: 0, w: float64(w), h: float64(h)}, cgImg)

	var hasAlpha bool
	if mayHaveAlpha {
		hasAlpha = unpremultiplyInPlace(nrgba)
	} else {
		forceOpaqueAlpha(nrgba)
	}

	return DecodedImage{
		Image:    nrgba,
		HasAlpha: hasAlpha,
	}, nil
}

func (b darwinBackend) Encode(img image.Image, opts EncodeOptions) ([]byte, error) {
	if img == nil {
		return nil, errors.New("encode nil image")
	}
	bounds := img.Bounds()
	if bounds.Dx() <= 0 || bounds.Dy() <= 0 {
		return nil, fmt.Errorf("encode image with invalid dimensions %dx%d", bounds.Dx(), bounds.Dy())
	}
	nrgba, hasAlpha := ToNRGBA(img)
	return b.encodeNRGBA(nrgba, hasAlpha, opts)
}

func (b darwinBackend) encodeDecoded(decoded DecodedImage, opts EncodeOptions) ([]byte, error) {
	if decoded.Image == nil {
		return nil, errors.New("encode nil image")
	}
	nrgba := toNRGBAWithoutAlphaScan(decoded.Image)
	return b.encodeNRGBA(nrgba, decoded.HasAlpha, opts)
}

func (darwinBackend) encodeNRGBA(nrgba *image.NRGBA, hasAlpha bool, opts EncodeOptions) ([]byte, error) {
	if nrgba == nil {
		return nil, errors.New("encode nil image")
	}
	b := nrgba.Bounds()
	w := b.Dx()
	h := b.Dy()
	if w <= 0 || h <= 0 {
		return nil, fmt.Errorf("encode image with invalid dimensions %dx%d", w, h)
	}

	api, err := loadDarwinAPIs()
	if err != nil {
		return nil, err
	}

	var utiStr uintptr
	switch opts.Format {
	case FormatJPEG:
		utiStr = api.utiJPEG
	case FormatPNG:
		utiStr = api.utiPNG
	case FormatHEIC:
		utiStr = api.utiHEIC
	default:
		return nil, fmt.Errorf("unsupported encode format %q on darwin", opts.Format)
	}

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)

	var pix []byte
	var bitmapInfo uint32 = cgImageAlphaNoneSkipLast
	if hasAlpha {
		pix = make([]byte, len(nrgba.Pix))
		copy(pix, nrgba.Pix)
		premultiplyInPlace(pix, w, h, nrgba.Stride)
		if opts.Format == FormatPNG {
			bitmapInfo = cgImageAlphaPremultipliedLast
		}
	} else {
		// Opaque straight-alpha buffers do not need premultiplication; borrow directly.
		pix = nrgba.Pix
	}

	// Keep pix alive past cgImageRelease and cgContextRelease because
	// CGBitmapContextCreateImage shares the backing buffer until ImageIO finalizes.
	defer runtime.KeepAlive(pix)
	// #nosec G103 -- purego FFI requires passing the pixel buffer pointer to CGBitmapContextCreate.
	bmCtx := api.cgBitmapContextCreate(
		unsafe.Pointer(&pix[0]),
		uintptr(w),
		uintptr(h),
		8,
		uintptr(nrgba.Stride),
		api.srgbColorSpace,
		bitmapInfo,
	)
	if bmCtx == 0 {
		return nil, fmt.Errorf("CGBitmapContextCreate failed for encode %dx%d", w, h)
	}
	defer api.cgContextRelease(bmCtx)

	cgImg := api.cgBitmapContextCreateImage(bmCtx)
	if cgImg == 0 {
		return nil, errors.New("CGBitmapContextCreateImage failed")
	}
	defer api.cgImageRelease(cgImg)

	outData := api.cfDataCreateMutable(0, 0)
	if outData == 0 {
		return nil, errors.New("CFDataCreateMutable failed")
	}
	defer api.releaseCF(outData)

	dest := api.cgImageDestinationCreateWithData(outData, utiStr, 1, 0)
	if dest == 0 {
		return nil, fmt.Errorf("CGImageDestinationCreateWithData failed for format %s", opts.Format)
	}
	defer api.releaseCF(dest)

	var encProps uintptr
	if opts.Format == FormatJPEG || opts.Format == FormatHEIC {
		q := opts.Quality
		if q <= 0 {
			q = 85
		}
		if q > 100 {
			q = 100
		}
		qNum := api.newCFFloat64(float64(q) / 100.0)
		if qNum != 0 {
			defer api.releaseCF(qNum)
			encProps = api.newDict([]uintptr{api.kCGImageDestinationLossyQuality}, []uintptr{qNum})
			if encProps != 0 {
				defer api.releaseCF(encProps)
			}
		}
	}

	api.cgImageDestinationAddImage(dest, cgImg, encProps)
	if !api.cgImageDestinationFinalize(dest) {
		return nil, fmt.Errorf("CGImageDestinationFinalize failed for %s", opts.Format)
	}

	n := api.cfDataGetLength(outData)
	if n <= 0 {
		return nil, fmt.Errorf("encoded %s output is empty", opts.Format)
	}
	ptr := api.cfDataGetBytePtr(outData)
	if ptr == nil {
		return nil, fmt.Errorf("CFDataGetBytePtr returned nil for %s", opts.Format)
	}

	encoded := make([]byte, n)
	copy(encoded, unsafe.Slice((*byte)(ptr), n)) // #nosec G103 -- copying CFData byte buffer returned by ImageIO.
	runtime.KeepAlive(outData)
	return encoded, nil
}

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

func unpremultiplyInPlace(img *image.NRGBA) bool {
	b := img.Bounds()
	w := b.Dx()
	h := b.Dy()
	hasAlpha := false
	for y := 0; y < h; y++ {
		row := img.Pix[y*img.Stride : y*img.Stride+w*4]
		for x := 0; x < w; x++ {
			off := x * 4
			a := row[off+3]
			if a == 255 {
				continue
			}
			hasAlpha = true
			if a == 0 {
				row[off] = 0
				row[off+1] = 0
				row[off+2] = 0
				continue
			}
			ai := int(a)
			half := ai / 2
			r := (int(row[off])*255 + half) / ai
			g := (int(row[off+1])*255 + half) / ai
			bl := (int(row[off+2])*255 + half) / ai
			if r > 255 {
				r = 255
			}
			if g > 255 {
				g = 255
			}
			if bl > 255 {
				bl = 255
			}
			row[off] = uint8(r)
			row[off+1] = uint8(g)
			row[off+2] = uint8(bl)
		}
	}
	return hasAlpha
}

func forceOpaqueAlpha(img *image.NRGBA) {
	b := img.Bounds()
	w := b.Dx()
	h := b.Dy()
	for y := 0; y < h; y++ {
		row := img.Pix[y*img.Stride : y*img.Stride+w*4]
		for x := 0; x < w; x++ {
			row[x*4+3] = 255
		}
	}
}

func premultiplyInPlace(pix []byte, w, h, stride int) {
	for y := 0; y < h; y++ {
		row := pix[y*stride : y*stride+w*4]
		for x := 0; x < w; x++ {
			off := x * 4
			a := int(row[off+3])
			if a == 255 {
				continue
			}
			if a == 0 {
				row[off] = 0
				row[off+1] = 0
				row[off+2] = 0
				continue
			}
			row[off] = uint8((int(row[off])*a + 127) / 255)     // #nosec G115 -- result is bounded in [0, 255].
			row[off+1] = uint8((int(row[off+1])*a + 127) / 255) // #nosec G115 -- result is bounded in [0, 255].
			row[off+2] = uint8((int(row[off+2])*a + 127) / 255) // #nosec G115 -- result is bounded in [0, 255].
		}
	}
}
