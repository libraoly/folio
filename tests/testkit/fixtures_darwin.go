//go:build darwin

package testkit

import (
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/color"
	"os"
	"runtime"
	"sync"
	"testing"
	"unsafe"

	"github.com/ebitengine/purego"
)

const (
	cfStringEncodingUTF8     = 0x08000100
	cfNumberSInt64Type       = 4
	cfNumberFloat64Type      = 6
	cgImageAlphaNoneSkipLast = 5
	cgImageByteOrder16Little = 1 << 12
)

type darwinFixtureAPIs struct {
	cgLib   uintptr
	cfLib   uintptr
	lookup  func(uintptr, string) unsafe.Pointer
	cfArrCB unsafe.Pointer
	cfKeyCB unsafe.Pointer
	cfValCB unsafe.Pointer

	objcAutoreleasePoolPush func() uintptr
	objcAutoreleasePoolPop  func(uintptr)

	cfRelease               func(uintptr)
	cfNumberCreate          func(uintptr, int, unsafe.Pointer) uintptr
	cfStringCreateWithBytes func(uintptr, unsafe.Pointer, int, uint32, bool) uintptr
	cfArrayCreate           func(uintptr, unsafe.Pointer, int, unsafe.Pointer) uintptr
	cfDictionaryCreate      func(uintptr, unsafe.Pointer, unsafe.Pointer, int, unsafe.Pointer, unsafe.Pointer) uintptr
	cfDataCreateMutable     func(uintptr, int) uintptr
	cfDataGetLength         func(uintptr) int
	cfDataGetBytePtr        func(uintptr) unsafe.Pointer

	cgColorSpaceCreateWithName       func(uintptr) uintptr
	cgColorSpaceRelease              func(uintptr)
	cgBitmapContextCreate            func(unsafe.Pointer, uintptr, uintptr, uintptr, uintptr, uintptr, uint32) uintptr
	cgBitmapContextCreateImage       func(uintptr) uintptr
	cgContextRelease                 func(uintptr)
	cgImageRelease                   func(uintptr)
	cgImageDestinationCreateWithData func(uintptr, uintptr, int, uintptr) uintptr
	cgImageDestinationAddImage       func(uintptr, uintptr, uintptr)
	cgImageDestinationFinalize       func(uintptr) bool

	kCGColorSpaceSRGB              uintptr
	kCGImagePropertyOrientation    uintptr
	kCGImagePropertyTIFFDictionary uintptr
	kCGImagePropertyTIFFMake       uintptr
	kCGImagePropertyTIFFModel      uintptr

	kCGImagePropertyExifDictionary       uintptr
	kCGImagePropertyExifLensModel        uintptr
	kCGImagePropertyExifDateTimeOriginal uintptr
	kCGImagePropertyExifOffsetTimeOrig   uintptr
	kCGImagePropertyExifBodySerial       uintptr
	kCGImagePropertyExifLensSerial       uintptr
	kCGImagePropertyExifFocalLength      uintptr
	kCGImagePropertyExifFocalLen35mm     uintptr
	kCGImagePropertyExifFNumber          uintptr
	kCGImagePropertyExifExposureTime     uintptr
	kCGImagePropertyExifISOSpeedRatings  uintptr
	kCGImagePropertyExifExposureBias     uintptr

	kCGImagePropertyGPSDictionary   uintptr
	kCGImagePropertyGPSLatitude     uintptr
	kCGImagePropertyGPSLatitudeRef  uintptr
	kCGImagePropertyGPSLongitude    uintptr
	kCGImagePropertyGPSLongitudeRef uintptr
}

var loadDarwinFixtureAPIs = sync.OnceValues(func() (*darwinFixtureAPIs, error) {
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

	api := &darwinFixtureAPIs{
		cgLib:  cg,
		cfLib:  cf,
		lookup: lookupSym,
	}

	for _, fn := range []struct {
		lib    uintptr
		name   string
		target any
	}{
		{objcLib, "objc_autoreleasePoolPush", &api.objcAutoreleasePoolPush},
		{objcLib, "objc_autoreleasePoolPop", &api.objcAutoreleasePoolPop},
		{cf, "CFRelease", &api.cfRelease},
		{cf, "CFNumberCreate", &api.cfNumberCreate},
		{cf, "CFStringCreateWithBytes", &api.cfStringCreateWithBytes},
		{cf, "CFArrayCreate", &api.cfArrayCreate},
		{cf, "CFDictionaryCreate", &api.cfDictionaryCreate},
		{cf, "CFDataCreateMutable", &api.cfDataCreateMutable},
		{cf, "CFDataGetLength", &api.cfDataGetLength},
		{cf, "CFDataGetBytePtr", &api.cfDataGetBytePtr},
		{cg, "CGColorSpaceCreateWithName", &api.cgColorSpaceCreateWithName},
		{cg, "CGColorSpaceRelease", &api.cgColorSpaceRelease},
		{cg, "CGBitmapContextCreate", &api.cgBitmapContextCreate},
		{cg, "CGBitmapContextCreateImage", &api.cgBitmapContextCreateImage},
		{cg, "CGContextRelease", &api.cgContextRelease},
		{cg, "CGImageRelease", &api.cgImageRelease},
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

	api.cfArrCB = lookupSym(cf, "kCFTypeArrayCallBacks")
	api.cfKeyCB = lookupSym(cf, "kCFTypeDictionaryKeyCallBacks")
	api.cfValCB = lookupSym(cf, "kCFTypeDictionaryValueCallBacks")
	if api.cfArrCB == nil || api.cfKeyCB == nil || api.cfValCB == nil {
		return nil, errors.New("CoreFoundation callbacks unavailable")
	}

	for _, sym := range []struct {
		lib    uintptr
		name   string
		target *uintptr
	}{
		{cg, "kCGColorSpaceSRGB", &api.kCGColorSpaceSRGB},
		{iio, "kCGImagePropertyOrientation", &api.kCGImagePropertyOrientation},
		{iio, "kCGImagePropertyTIFFDictionary", &api.kCGImagePropertyTIFFDictionary},
		{iio, "kCGImagePropertyTIFFMake", &api.kCGImagePropertyTIFFMake},
		{iio, "kCGImagePropertyTIFFModel", &api.kCGImagePropertyTIFFModel},
		{iio, "kCGImagePropertyExifDictionary", &api.kCGImagePropertyExifDictionary},
		{iio, "kCGImagePropertyExifLensModel", &api.kCGImagePropertyExifLensModel},
		{iio, "kCGImagePropertyExifDateTimeOriginal", &api.kCGImagePropertyExifDateTimeOriginal},
		{iio, "kCGImagePropertyExifOffsetTimeOriginal", &api.kCGImagePropertyExifOffsetTimeOrig},
		{iio, "kCGImagePropertyExifBodySerialNumber", &api.kCGImagePropertyExifBodySerial},
		{iio, "kCGImagePropertyExifLensSerialNumber", &api.kCGImagePropertyExifLensSerial},
		{iio, "kCGImagePropertyExifFocalLength", &api.kCGImagePropertyExifFocalLength},
		{iio, "kCGImagePropertyExifFocalLenIn35mmFilm", &api.kCGImagePropertyExifFocalLen35mm},
		{iio, "kCGImagePropertyExifFNumber", &api.kCGImagePropertyExifFNumber},
		{iio, "kCGImagePropertyExifExposureTime", &api.kCGImagePropertyExifExposureTime},
		{iio, "kCGImagePropertyExifISOSpeedRatings", &api.kCGImagePropertyExifISOSpeedRatings},
		{iio, "kCGImagePropertyExifExposureBiasValue", &api.kCGImagePropertyExifExposureBias},
		{iio, "kCGImagePropertyGPSDictionary", &api.kCGImagePropertyGPSDictionary},
		{iio, "kCGImagePropertyGPSLatitude", &api.kCGImagePropertyGPSLatitude},
		{iio, "kCGImagePropertyGPSLatitudeRef", &api.kCGImagePropertyGPSLatitudeRef},
		{iio, "kCGImagePropertyGPSLongitude", &api.kCGImagePropertyGPSLongitude},
		{iio, "kCGImagePropertyGPSLongitudeRef", &api.kCGImagePropertyGPSLongitudeRef},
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

	return api, nil
})

func (a *darwinFixtureAPIs) releaseCF(ref uintptr) {
	if ref != 0 {
		a.cfRelease(ref)
	}
}

func (a *darwinFixtureAPIs) newCFString(s string) uintptr {
	b := []byte(s)
	var ptr unsafe.Pointer
	if len(b) > 0 {
		ptr = unsafe.Pointer(&b[0]) // #nosec G103 -- test fixture CFString creation.
	}
	res := a.cfStringCreateWithBytes(0, ptr, len(b), cfStringEncodingUTF8, false)
	runtime.KeepAlive(b)
	return res
}

func (a *darwinFixtureAPIs) newCFInt64(v int64) uintptr {
	res := a.cfNumberCreate(0, cfNumberSInt64Type, unsafe.Pointer(&v)) // #nosec G103 -- test fixture CFNumber creation.
	runtime.KeepAlive(v)
	return res
}

func (a *darwinFixtureAPIs) newCFFloat64(v float64) uintptr {
	res := a.cfNumberCreate(0, cfNumberFloat64Type, unsafe.Pointer(&v)) // #nosec G103 -- test fixture CFNumber creation.
	runtime.KeepAlive(v)
	return res
}

func (a *darwinFixtureAPIs) newDict(keys, vals []uintptr) uintptr {
	if len(keys) == 0 || len(keys) != len(vals) {
		return 0
	}
	res := a.cfDictionaryCreate(
		0,
		unsafe.Pointer(&keys[0]), // #nosec G103 -- test fixture CFDictionary creation.
		unsafe.Pointer(&vals[0]), // #nosec G103 -- test fixture CFDictionary creation.
		len(keys),
		a.cfKeyCB,
		a.cfValCB,
	)
	runtime.KeepAlive(keys)
	runtime.KeepAlive(vals)
	return res
}

// AbsDiff returns the absolute difference between two uint8 channel values.
func AbsDiff(a, b uint8) uint8 {
	if a > b {
		return a - b
	}
	return b - a
}

// Write16BitWideGamutPNG writes a 16-bit PNG tagged with the named CoreGraphics color space symbol.
func Write16BitWideGamutPNG(tb testing.TB, path, csSymbol string, w, h int, r, g, b uint16) {
	tb.Helper()
	api, err := loadDarwinFixtureAPIs()
	if err != nil {
		tb.Fatalf("loadDarwinFixtureAPIs: %v", err)
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)

	csSym := api.lookup(api.cgLib, csSymbol)
	if csSym == nil {
		tb.Fatalf("color space symbol %s not found", csSymbol)
	}
	csName := *(*uintptr)(csSym)
	cs := api.cgColorSpaceCreateWithName(csName)
	if cs == 0 {
		tb.Fatalf("CGColorSpaceCreateWithName(%s) nil", csSymbol)
	}
	defer api.cgColorSpaceRelease(cs)

	stride := w * 8
	pix := make([]byte, h*stride)
	for y := range h {
		for x := range w {
			off := y*stride + x*8
			binary.LittleEndian.PutUint16(pix[off:], r)
			binary.LittleEndian.PutUint16(pix[off+2:], g)
			binary.LittleEndian.PutUint16(pix[off+4:], b)
			binary.LittleEndian.PutUint16(pix[off+6:], 65535)
		}
	}

	defer runtime.KeepAlive(pix)
	bmCtx := api.cgBitmapContextCreate(
		unsafe.Pointer(&pix[0]), // #nosec G103 -- test fixture buffer for CGBitmapContextCreate.
		uintptr(w),
		uintptr(h),
		16,
		uintptr(stride),
		cs,
		cgImageAlphaNoneSkipLast|cgImageByteOrder16Little,
	)
	if bmCtx == 0 {
		tb.Fatal("CGBitmapContextCreate 16-bit failed")
	}
	defer api.cgContextRelease(bmCtx)

	cgImg := api.cgBitmapContextCreateImage(bmCtx)
	if cgImg == 0 {
		tb.Fatal("CGBitmapContextCreateImage failed")
	}
	defer api.cgImageRelease(cgImg)

	writeCGImage(tb, api, cgImg, path, "public.png", 0)
}

// WriteOrientedJPEG writes a solid-color JPEG tagged with EXIF Orientation orient (1..8).
func WriteOrientedJPEG(tb testing.TB, path string, w, h, orient int) {
	tb.Helper()
	api, err := loadDarwinFixtureAPIs()
	if err != nil {
		tb.Fatalf("loadDarwinFixtureAPIs: %v", err)
	}
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.SetNRGBA(x, y, color.NRGBA{R: 60, G: 120, B: 180, A: 255})
		}
	}
	orientNum := api.newCFInt64(int64(orient))
	defer api.releaseCF(orientNum)
	props := api.newDict([]uintptr{api.kCGImagePropertyOrientation}, []uintptr{orientNum})
	defer api.releaseCF(props)
	WriteWithUTIAndProps(tb, path, img, "public.jpeg", props)
}

// WriteFixtureWithRichMetadata writes a JPEG populated with TIFF, EXIF, serial, and GPS metadata.
func WriteFixtureWithRichMetadata(tb testing.TB, path string, w, h int) {
	tb.Helper()
	api, err := loadDarwinFixtureAPIs()
	if err != nil {
		tb.Fatalf("loadDarwinFixtureAPIs: %v", err)
	}

	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.SetNRGBA(x, y, color.NRGBA{R: 120, G: 90, B: 60, A: 255})
		}
	}

	makeStr := api.newCFString("Fujifilm")
	modelStr := api.newCFString("X-T5")
	defer api.releaseCF(makeStr)
	defer api.releaseCF(modelStr)
	tiffDict := api.newDict(
		[]uintptr{api.kCGImagePropertyTIFFMake, api.kCGImagePropertyTIFFModel},
		[]uintptr{makeStr, modelStr},
	)
	defer api.releaseCF(tiffDict)

	lensStr := api.newCFString("XF23mmF1.4 R LM WR")
	dtStr := api.newCFString("2026:11:08 14:30:05")
	offStr := api.newCFString("+09:00")
	bodySerialStr := api.newCFString("BODY-12345")
	lensSerialStr := api.newCFString("LENS-98765")
	flNum := api.newCFFloat64(23.0)
	fl35Num := api.newCFInt64(35)
	apNum := api.newCFFloat64(2.8)
	expNum := api.newCFFloat64(0.004)
	isoNum := api.newCFInt64(400)
	isoVals := []uintptr{isoNum}
	isoArr := api.cfArrayCreate(0, unsafe.Pointer(&isoVals[0]), 1, api.cfArrCB) // #nosec G103 -- test fixture CFArrayCreate.
	runtime.KeepAlive(isoVals)
	biasNum := api.newCFFloat64(-0.67)
	defer func() {
		for _, r := range []uintptr{lensStr, dtStr, offStr, bodySerialStr, lensSerialStr, flNum, fl35Num, apNum, expNum, isoNum, isoArr, biasNum} {
			api.releaseCF(r)
		}
	}()
	exifDict := api.newDict(
		[]uintptr{
			api.kCGImagePropertyExifLensModel,
			api.kCGImagePropertyExifDateTimeOriginal,
			api.kCGImagePropertyExifOffsetTimeOrig,
			api.kCGImagePropertyExifBodySerial,
			api.kCGImagePropertyExifLensSerial,
			api.kCGImagePropertyExifFocalLength,
			api.kCGImagePropertyExifFocalLen35mm,
			api.kCGImagePropertyExifFNumber,
			api.kCGImagePropertyExifExposureTime,
			api.kCGImagePropertyExifISOSpeedRatings,
			api.kCGImagePropertyExifExposureBias,
		},
		[]uintptr{
			lensStr, dtStr, offStr, bodySerialStr, lensSerialStr, flNum, fl35Num, apNum, expNum, isoArr, biasNum,
		},
	)
	defer api.releaseCF(exifDict)

	latNum := api.newCFFloat64(35.0116)
	latRef := api.newCFString("N")
	lonNum := api.newCFFloat64(135.7681)
	lonRef := api.newCFString("W")
	defer func() {
		for _, r := range []uintptr{latNum, latRef, lonNum, lonRef} {
			api.releaseCF(r)
		}
	}()
	gpsDict := api.newDict(
		[]uintptr{
			api.kCGImagePropertyGPSLatitude,
			api.kCGImagePropertyGPSLatitudeRef,
			api.kCGImagePropertyGPSLongitude,
			api.kCGImagePropertyGPSLongitudeRef,
		},
		[]uintptr{latNum, latRef, lonNum, lonRef},
	)
	defer api.releaseCF(gpsDict)

	topProps := api.newDict(
		[]uintptr{
			api.kCGImagePropertyTIFFDictionary,
			api.kCGImagePropertyExifDictionary,
			api.kCGImagePropertyGPSDictionary,
		},
		[]uintptr{tiffDict, exifDict, gpsDict},
	)
	defer api.releaseCF(topProps)

	WriteWithUTIAndProps(tb, path, img, "public.jpeg", topProps)
}

// WriteWithUTIAndProps encodes img to path using the macOS ImageIO destination UTI and property dict.
func WriteWithUTIAndProps(tb testing.TB, path string, img *image.NRGBA, uti string, props uintptr) {
	tb.Helper()
	api, err := loadDarwinFixtureAPIs()
	if err != nil {
		tb.Fatalf("loadDarwinFixtureAPIs: %v", err)
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)
	srgb := api.cgColorSpaceCreateWithName(api.kCGColorSpaceSRGB)
	defer api.cgColorSpaceRelease(srgb)

	defer runtime.KeepAlive(img.Pix)
	bmCtx := api.cgBitmapContextCreate(
		unsafe.Pointer(&img.Pix[0]), // #nosec G103 -- test fixture buffer for CGBitmapContextCreate.
		uintptr(img.Bounds().Dx()),
		uintptr(img.Bounds().Dy()),
		8,
		uintptr(img.Stride),
		srgb,
		cgImageAlphaNoneSkipLast,
	)
	if bmCtx == 0 {
		tb.Fatal("CGBitmapContextCreate failed")
	}
	defer api.cgContextRelease(bmCtx)

	cgImg := api.cgBitmapContextCreateImage(bmCtx)
	if cgImg == 0 {
		tb.Fatal("CGBitmapContextCreateImage failed")
	}
	defer api.cgImageRelease(cgImg)

	writeCGImage(tb, api, cgImg, path, uti, props)
}

func writeCGImage(tb testing.TB, api *darwinFixtureAPIs, cgImg uintptr, path, uti string, props uintptr) {
	tb.Helper()
	utiStr := api.newCFString(uti)
	defer api.releaseCF(utiStr)
	outData := api.cfDataCreateMutable(0, 0)
	defer api.releaseCF(outData)
	dest := api.cgImageDestinationCreateWithData(outData, utiStr, 1, 0)
	if dest == 0 {
		tb.Fatalf("CGImageDestinationCreateWithData(%s) failed", uti)
	}
	defer api.releaseCF(dest)

	api.cgImageDestinationAddImage(dest, cgImg, props)
	if !api.cgImageDestinationFinalize(dest) {
		tb.Fatalf("CGImageDestinationFinalize(%s) failed", uti)
	}
	n := api.cfDataGetLength(outData)
	ptr := api.cfDataGetBytePtr(outData)
	buf := make([]byte, n)
	copy(buf, unsafe.Slice((*byte)(ptr), n)) // #nosec G103 -- copying CFData test fixture output.
	runtime.KeepAlive(outData)
	if err := os.WriteFile(path, buf, 0o600); err != nil {
		tb.Fatalf("WriteFile %s: %v", path, err)
	}
}
