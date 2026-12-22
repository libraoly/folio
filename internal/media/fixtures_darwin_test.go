//go:build darwin

package media

import (
	"encoding/binary"
	"image"
	"image/color"
	"os"
	"runtime"
	"testing"
	"unsafe"

	"github.com/ebitengine/purego"
)

const cgImageByteOrder16Little = 1 << 12

func absDiff(a, b uint8) uint8 {
	if a > b {
		return a - b
	}
	return b - a
}

func write16BitWideGamutPNG(tb testing.TB, path, csSymbol string, w, h int, r, g, b uint16) {
	tb.Helper()
	api, err := loadDarwinAPIs()
	if err != nil {
		tb.Fatalf("loadDarwinAPIs: %v", err)
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)
	cg, err := purego.Dlopen("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	if err != nil {
		tb.Fatalf("dlopen CG: %v", err)
	}
	dlsymAddr, _ := purego.Dlsym(purego.RTLD_DEFAULT, "dlsym")
	var lookupSym func(uintptr, string) unsafe.Pointer
	purego.RegisterFunc(&lookupSym, dlsymAddr)
	csName := *(*uintptr)(lookupSym(cg, csSymbol))
	cs := api.cgColorSpaceCreateWithName(csName)
	if cs == 0 {
		tb.Fatalf("CGColorSpaceCreateWithName(%s) nil", csSymbol)
	}
	defer api.cgColorSpaceRelease(cs)

	stride := w * 8
	pix := make([]byte, h*stride)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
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

func writeOrientedJPEG(tb testing.TB, path string, w, h, orient int) {
	tb.Helper()
	api, err := loadDarwinAPIs()
	if err != nil {
		tb.Fatalf("loadDarwinAPIs: %v", err)
	}
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetNRGBA(x, y, color.NRGBA{R: 60, G: 120, B: 180, A: 255})
		}
	}
	orientNum := api.newCFInt64(int64(orient))
	defer api.releaseCF(orientNum)
	props := api.newDict([]uintptr{api.kCGImagePropertyOrientation}, []uintptr{orientNum})
	defer api.releaseCF(props)
	writeWithUTIAndProps(tb, path, img, "public.jpeg", props)
}

func writeFixtureWithRichMetadata(tb testing.TB, path string, w, h int) {
	tb.Helper()
	api, err := loadDarwinAPIs()
	if err != nil {
		tb.Fatalf("loadDarwinAPIs: %v", err)
	}

	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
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

	cf, err := purego.Dlopen("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation", purego.RTLD_LAZY|purego.RTLD_GLOBAL)
	if err != nil {
		tb.Fatalf("dlopen CF: %v", err)
	}
	dlsymAddr, err := purego.Dlsym(purego.RTLD_DEFAULT, "dlsym")
	if err != nil {
		tb.Fatalf("dlsym: %v", err)
	}
	var lookupSym func(uintptr, string) unsafe.Pointer
	purego.RegisterFunc(&lookupSym, dlsymAddr)
	var cfArrayCreate func(uintptr, unsafe.Pointer, int, unsafe.Pointer) uintptr
	arrayAddr, err := purego.Dlsym(cf, "CFArrayCreate")
	if err != nil {
		tb.Fatalf("dlsym CFArrayCreate: %v", err)
	}
	purego.RegisterFunc(&cfArrayCreate, arrayAddr)
	arrayCB := lookupSym(cf, "kCFTypeArrayCallBacks")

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
	isoArr := cfArrayCreate(0, unsafe.Pointer(&isoVals[0]), 1, arrayCB) // #nosec G103 -- test fixture CFArrayCreate.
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

	writeWithUTIAndProps(tb, path, img, "public.jpeg", topProps)
}

func writeWithUTIAndProps(tb testing.TB, path string, img *image.NRGBA, uti string, props uintptr) {
	tb.Helper()
	api, err := loadDarwinAPIs()
	if err != nil {
		tb.Fatalf("loadDarwinAPIs: %v", err)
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

func writeCGImage(tb testing.TB, api *darwinAPIs, cgImg uintptr, path, uti string, props uintptr) {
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
