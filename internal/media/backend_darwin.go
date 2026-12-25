//go:build darwin

package media

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"image"
	"runtime"
	"sync"
	"unsafe"

	"go.n16f.net/thumbhash"
)

type darwinBackend struct{}

var unpremulScaleLUT = func() [256]uint32 {
	var t [256]uint32
	for a := 1; a < 255; a++ {
		// Fixed-point 24-bit ceil(255 * 2^24 / a) matches (v*255 + a/2)/a for all v<=255, a in [1..254].
		t[a] = ((255 << 24) + uint32(a) - 1) / uint32(a)
	}
	return t
}()

var unpremulBiasLUT = func() [256]uint32 {
	var t [256]uint32
	for a := 1; a < 255; a++ {
		t[a] = ((uint32(a/2) << 24) + uint32(a) - 1) / uint32(a)
	}
	return t
}()

const thumbHashScratchBytes = ThumbHashMaxEdge * ThumbHashMaxEdge * 4

var thumbHashScratchPool = sync.Pool{
	New: func() any {
		b := make([]byte, thumbHashScratchBytes)
		return &b
	},
}

// NewBackend returns the macOS ImageIO + CoreGraphics purego backend.
func NewBackend() Backend {
	return darwinBackend{}
}

func (darwinBackend) SupportedFormats() []Format {
	return []Format{FormatJPEG, FormatPNG, FormatHEIC, FormatWebP}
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
		scratch := acquireCFScratch()
		if propsDict := api.asDict(props); propsDict != 0 {
			w, _ := api.dictIntUnchecked(propsDict, api.kCGImagePropertyPixelWidth, scratch)
			h, _ := api.dictIntUnchecked(propsDict, api.kCGImagePropertyPixelHeight, scratch)
			srcMax = max(int(w), int(h))
		}
		releaseCFScratch(scratch)
		api.releaseCF(props)
	}

	targetMax := srcMax
	if opts.MaxEdge > 0 {
		if srcMax > 0 {
			targetMax = min(opts.MaxEdge, srcMax)
		} else {
			targetMax = opts.MaxEdge
		}
	}

	thumbOpts, ownedOpts := api.acquireThumbOpts(targetMax, opts.PreferEmbeddedThumb)
	if ownedOpts && thumbOpts != 0 {
		defer api.releaseCF(thumbOpts)
	}

	var cgImg uintptr
	if targetMax > 0 {
		cgImg = api.cgImageSourceCreateThumbnailAtIndex(src, 0, thumbOpts)
	}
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

func (darwinBackend) generateThumbHashDirect(ctx context.Context, path string) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	api, err := loadDarwinAPIs()
	if err != nil {
		return "", err
	}

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)

	src, err := api.openImageSource(path)
	if err != nil {
		return "", err
	}
	defer api.releaseCF(src)

	cgImg := api.cgImageSourceCreateThumbnailAtIndex(src, 0, api.thumbOptsEmbedded)
	if cgImg == 0 {
		cgImg = api.cgImageSourceCreateImageAtIndex(src, 0, api.noCacheOpts)
	}
	if cgImg == 0 {
		return "", fmt.Errorf("decode image %s: ImageIO returned nil", path)
	}
	defer api.cgImageRelease(cgImg)

	w := int(api.cgImageGetWidth(cgImg))
	h := int(api.cgImageGetHeight(cgImg))
	if w <= 0 || h <= 0 {
		return "", fmt.Errorf("decoded image %s has invalid dimensions %dx%d", path, w, h)
	}
	alphaInfo := api.cgImageGetAlphaInfo(cgImg)
	mayHaveAlpha := alphaInfo != cgImageAlphaNone &&
		alphaInfo != cgImageAlphaNoneSkipLast &&
		alphaInfo != cgImageAlphaNoneSkipFirst

	return encodeThumbHashFromCGImage(api, cgImg, w, h, mayHaveAlpha)
}

func (darwinBackend) generateDirectThumb(
	ctx context.Context,
	path string,
	maxEdge int,
	quality int,
	needThumbhash bool,
) ([]byte, Format, string, int, int, error) {
	if err := ctx.Err(); err != nil {
		return nil, "", "", 0, 0, err
	}
	api, err := loadDarwinAPIs()
	if err != nil {
		return nil, "", "", 0, 0, err
	}

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)

	src, err := api.openImageSource(path)
	if err != nil {
		return nil, "", "", 0, 0, err
	}
	defer api.releaseCF(src)

	var srcMax int
	if props := api.cgImageSourceCopyPropertiesAtIndex(src, 0, api.noCacheOpts); props != 0 {
		scratch := acquireCFScratch()
		if propsDict := api.asDict(props); propsDict != 0 {
			w, _ := api.dictIntUnchecked(propsDict, api.kCGImagePropertyPixelWidth, scratch)
			h, _ := api.dictIntUnchecked(propsDict, api.kCGImagePropertyPixelHeight, scratch)
			srcMax = max(int(w), int(h))
		}
		releaseCFScratch(scratch)
		api.releaseCF(props)
	}

	targetMax := srcMax
	if maxEdge > 0 {
		if srcMax > 0 {
			targetMax = min(maxEdge, srcMax)
		} else {
			targetMax = maxEdge
		}
	}

	thumbOpts, ownedOpts := api.acquireThumbOpts(targetMax, false)
	if ownedOpts && thumbOpts != 0 {
		defer api.releaseCF(thumbOpts)
	}

	var cgImg uintptr
	if targetMax > 0 {
		cgImg = api.cgImageSourceCreateThumbnailAtIndex(src, 0, thumbOpts)
	}
	if cgImg == 0 {
		cgImg = api.cgImageSourceCreateImageAtIndex(src, 0, api.noCacheOpts)
	}
	if cgImg == 0 {
		return nil, "", "", 0, 0, fmt.Errorf("decode image %s: ImageIO returned nil", path)
	}
	defer api.cgImageRelease(cgImg)

	if err := ctx.Err(); err != nil {
		return nil, "", "", 0, 0, err
	}

	w := int(api.cgImageGetWidth(cgImg))
	h := int(api.cgImageGetHeight(cgImg))
	if w <= 0 || h <= 0 {
		return nil, "", "", 0, 0, fmt.Errorf("decoded image %s has invalid dimensions %dx%d", path, w, h)
	}

	alphaInfo := api.cgImageGetAlphaInfo(cgImg)
	mayHaveAlpha := alphaInfo != cgImageAlphaNone &&
		alphaInfo != cgImageAlphaNoneSkipLast &&
		alphaInfo != cgImageAlphaNoneSkipFirst

	cs := api.cgImageGetColorSpace(cgImg)
	bpc := api.cgImageGetBitsPerComponent(cgImg)
	isDirectSRGB8Opaque := !mayHaveAlpha && bpc == 8 && cs != 0 && api.cgColorSpaceGetName(cs) == api.kCGColorSpaceSRGB

	if isDirectSRGB8Opaque {
		encoded, encErr := encodeCGImageToBytes(api, cgImg, FormatJPEG, quality)
		if encErr != nil {
			return nil, "", "", 0, 0, encErr
		}
		var hash string
		if needThumbhash {
			hash, err = encodeThumbHashFromCGImage(api, cgImg, w, h, false)
			if err != nil {
				return nil, "", "", 0, 0, err
			}
		}
		return encoded, FormatJPEG, hash, w, h, nil
	}

	var bitmapInfo uint32 = cgImageAlphaNoneSkipLast
	if mayHaveAlpha {
		bitmapInfo = cgImageAlphaPremultipliedLast
	}

	bmCtx := api.cgBitmapContextCreate(nil, uintptr(w), uintptr(h), 8, 0, api.srgbColorSpace, bitmapInfo)
	if bmCtx == 0 {
		return nil, "", "", 0, 0, fmt.Errorf("CGBitmapContextCreate failed for %dx%d", w, h)
	}
	defer api.cgContextRelease(bmCtx)

	api.cgContextSetInterpolationQual(bmCtx, cgInterpolationHigh)
	api.cgContextDrawImage(bmCtx, cgRect{x: 0, y: 0, w: float64(w), h: float64(h)}, cgImg)

	if err := ctx.Err(); err != nil {
		return nil, "", "", 0, 0, err
	}

	var hasAlpha bool
	outFormat := FormatJPEG
	var encImg uintptr
	if mayHaveAlpha {
		rawPtr := api.cgBitmapContextGetData(bmCtx)
		bpr := int(api.cgBitmapContextGetBytesPerRow(bmCtx))
		if rawPtr != nil && bpr >= w*4 {
			hasAlpha = hasTransparentPixelPtr(rawPtr, w, h, bpr)
		}
		if hasAlpha {
			outFormat = FormatPNG
			encImg = api.cgBitmapContextCreateImage(bmCtx)
		} else if rawPtr != nil && bpr >= w*4 {
			// Rewrap opaque premultiplied buffer as NoneSkipLast so JPEG encodes cleanly with 0 copies.
			provider := api.cgDataProviderCreateWithData(0, rawPtr, uintptr(h*bpr), 0)
			if provider != 0 {
				encImg = api.cgImageCreate(
					uintptr(w),
					uintptr(h),
					8,
					32,
					uintptr(bpr),
					api.srgbColorSpace,
					cgImageAlphaNoneSkipLast,
					provider,
					0,
					false,
					cgRenderingIntentDefault,
				)
				api.cgDataProviderRelease(provider)
			}
		}
	}
	if encImg == 0 {
		encImg = api.cgBitmapContextCreateImage(bmCtx)
	}
	if encImg == 0 {
		return nil, "", "", 0, 0, errors.New("CGBitmapContextCreateImage failed")
	}
	defer api.cgImageRelease(encImg)

	encoded, err := encodeCGImageToBytes(api, encImg, outFormat, quality)
	if err != nil {
		return nil, "", "", 0, 0, err
	}

	var hash string
	if needThumbhash {
		hash, err = encodeThumbHashFromCGImage(api, encImg, w, h, hasAlpha)
		if err != nil {
			return nil, "", "", 0, 0, err
		}
	}
	return encoded, outFormat, hash, w, h, nil
}

func encodeThumbHashFromCGImage(api *darwinAPIs, cgImg uintptr, w, h int, mayHaveAlpha bool) (string, error) {
	dw, dh := fitWithinMaxEdge(w, h, ThumbHashMaxEdge)
	stride := dw * 4
	needBytes := dh * stride

	bufPtr := thumbHashScratchPool.Get().(*[]byte)
	if cap(*bufPtr) < needBytes {
		b := make([]byte, needBytes)
		bufPtr = &b
	}
	pix := (*bufPtr)[:needBytes]
	clear(pix)
	defer func() {
		thumbHashScratchPool.Put(bufPtr)
	}()

	var bitmapInfo uint32 = cgImageAlphaNoneSkipLast
	if mayHaveAlpha {
		bitmapInfo = cgImageAlphaPremultipliedLast
	}

	defer runtime.KeepAlive(pix)
	// #nosec G103 -- purego FFI requires passing pooled slice pointer to CGBitmapContextCreate.
	bmCtx := api.cgBitmapContextCreate(
		unsafe.Pointer(&pix[0]),
		uintptr(dw),
		uintptr(dh),
		8,
		uintptr(stride),
		api.srgbColorSpace,
		bitmapInfo,
	)
	if bmCtx == 0 {
		return "", fmt.Errorf("CGBitmapContextCreate thumbhash failed for %dx%d", dw, dh)
	}
	defer api.cgContextRelease(bmCtx)

	api.cgContextSetInterpolationQual(bmCtx, cgInterpolationHigh)
	api.cgContextDrawImage(bmCtx, cgRect{x: 0, y: 0, w: float64(dw), h: float64(dh)}, cgImg)

	small := &image.NRGBA{
		Pix:    pix,
		Stride: stride,
		Rect:   image.Rect(0, 0, dw, dh),
	}
	if mayHaveAlpha {
		unpremultiplyInPlace(small)
	} else {
		forceOpaqueAlpha(small)
	}

	raw := thumbhash.EncodeImage(small)
	return base64.StdEncoding.EncodeToString(raw), nil
}

func fitWithinMaxEdge(w, h, maxEdge int) (int, int) {
	if maxEdge <= 0 || (w <= maxEdge && h <= maxEdge) {
		return w, h
	}
	if w >= h {
		return maxEdge, max(1, (h*maxEdge+w/2)/w)
	}
	return max(1, (w*maxEdge+h/2)/h), maxEdge
}

func encodeCGImageToBytes(api *darwinAPIs, cgImg uintptr, format Format, quality int) ([]byte, error) {
	var utiStr uintptr
	switch format {
	case FormatJPEG:
		utiStr = api.utiJPEG
	case FormatPNG:
		utiStr = api.utiPNG
	case FormatHEIC:
		utiStr = api.utiHEIC
	default:
		return nil, fmt.Errorf("unsupported encode format %q on darwin", format)
	}

	outData := api.cfDataCreateMutable(0, 0)
	if outData == 0 {
		return nil, errors.New("CFDataCreateMutable failed")
	}
	defer api.releaseCF(outData)

	dest := api.cgImageDestinationCreateWithData(outData, utiStr, 1, 0)
	if dest == 0 {
		return nil, fmt.Errorf("CGImageDestinationCreateWithData failed for format %s", format)
	}
	defer api.releaseCF(dest)

	var encProps uintptr
	if format == FormatJPEG || format == FormatHEIC {
		encProps = api.qualityDict(quality)
	}

	api.cgImageDestinationAddImage(dest, cgImg, encProps)
	if !api.cgImageDestinationFinalize(dest) {
		return nil, fmt.Errorf("CGImageDestinationFinalize failed for %s", format)
	}

	n := api.cfDataGetLength(outData)
	if n <= 0 {
		return nil, fmt.Errorf("encoded %s output is empty", format)
	}
	ptr := api.cfDataGetBytePtr(outData)
	if ptr == nil {
		return nil, fmt.Errorf("CFDataGetBytePtr returned nil for %s", format)
	}

	encoded := make([]byte, n)
	copy(encoded, unsafe.Slice((*byte)(ptr), n)) // #nosec G103 -- copying CFData byte buffer returned by ImageIO.
	runtime.KeepAlive(outData)
	switch format {
	case FormatJPEG:
		encoded = stripJPEGMetadataSegments(encoded)
	case FormatPNG:
		encoded = stripPNGMetadataChunks(encoded)
	}
	return encoded, nil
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

	if opts.Format == FormatWebP {
		return encodeWebP(nrgba, opts)
	}

	api, err := loadDarwinAPIs()
	if err != nil {
		return nil, err
	}

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	pool := api.objcAutoreleasePoolPush()
	defer api.objcAutoreleasePoolPop(pool)

	var pix []byte
	var bitmapInfo uint32 = cgImageAlphaNoneSkipLast
	if hasAlpha {
		if opts.Format == FormatJPEG {
			flattened := FlattenAlphaOnWhite(nrgba)
			pix = flattened.Pix
		} else {
			pix = make([]byte, len(nrgba.Pix))
			copyPremultiply(pix, nrgba.Pix, w, h, nrgba.Stride)
			bitmapInfo = cgImageAlphaPremultipliedLast
		}
	} else {
		// Opaque straight-alpha buffers do not need premultiplication; borrow directly.
		pix = nrgba.Pix
	}

	// Register KeepAlive first so defer LIFO keeps pix alive past CGImageRelease
	// and CGDataProviderRelease.
	defer runtime.KeepAlive(pix)
	// #nosec G103 -- purego FFI requires passing pixel buffer pointer to CGDataProviderCreateWithData.
	provider := api.cgDataProviderCreateWithData(0, unsafe.Pointer(&pix[0]), uintptr(len(pix)), 0)
	if provider == 0 {
		return nil, errors.New("CGDataProviderCreateWithData failed")
	}
	defer api.cgDataProviderRelease(provider)

	cgImg := api.cgImageCreate(
		uintptr(w),
		uintptr(h),
		8,
		32,
		uintptr(nrgba.Stride),
		api.srgbColorSpace,
		bitmapInfo,
		provider,
		0,
		false,
		cgRenderingIntentDefault,
	)
	if cgImg == 0 {
		return nil, fmt.Errorf("CGImageCreate failed for encode %dx%d", w, h)
	}
	defer api.cgImageRelease(cgImg)

	return encodeCGImageToBytes(api, cgImg, opts.Format, opts.Quality)
}

func hasTransparentPixelPtr(ptr unsafe.Pointer, w, h, stride int) bool {
	if ptr == nil || w <= 0 || h <= 0 {
		return false
	}
	rowBytes := w * 4
	base := unsafe.Slice((*byte)(ptr), h*stride) // #nosec G103 -- inspecting CGBitmapContext buffer owned by caller's CGContext.
	for y := range h {
		row := base[y*stride : y*stride+rowBytes]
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

func unpremultiplyInPlace(img *image.NRGBA) bool {
	b := img.Bounds()
	w := b.Dx()
	h := b.Dy()
	if w <= 0 || h <= 0 {
		return false
	}
	hasAlpha := false
	rowBytes := w * 4
	lut := &unpremulScaleLUT
	biasLut := &unpremulBiasLUT
	for y := 0; y < h; y++ {
		row := img.Pix[y*img.Stride : y*img.Stride+rowBytes]
		_ = row[rowBytes-1]
		for off := 0; off < rowBytes; off += 4 {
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
			scale := uint64(lut[a])
			bias := uint64(biasLut[a])
			r := (uint64(row[off])*scale + bias) >> 24
			g := (uint64(row[off+1])*scale + bias) >> 24
			bl := (uint64(row[off+2])*scale + bias) >> 24
			if r > 255 {
				r = 255
			}
			if g > 255 {
				g = 255
			}
			if bl > 255 {
				bl = 255
			}
			row[off] = uint8(r)    // #nosec G115 -- clamped to <= 255 above.
			row[off+1] = uint8(g)  // #nosec G115 -- clamped to <= 255 above.
			row[off+2] = uint8(bl) // #nosec G115 -- clamped to <= 255 above.
		}
	}
	return hasAlpha
}

func forceOpaqueAlpha(img *image.NRGBA) {
	b := img.Bounds()
	w := b.Dx()
	h := b.Dy()
	if w <= 0 || h <= 0 {
		return
	}
	rowBytes := w * 4
	for y := 0; y < h; y++ {
		row := img.Pix[y*img.Stride : y*img.Stride+rowBytes]
		_ = row[rowBytes-1]
		off := 0
		for ; off+15 < rowBytes; off += 16 {
			row[off+3] = 255
			row[off+7] = 255
			row[off+11] = 255
			row[off+15] = 255
		}
		for ; off < rowBytes; off += 4 {
			row[off+3] = 255
		}
	}
}

func copyPremultiply(dst, src []byte, w, h, stride int) {
	rowBytes := w * 4
	for y := 0; y < h; y++ {
		srcRow := src[y*stride : y*stride+rowBytes]
		dstRow := dst[y*stride : y*stride+rowBytes]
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
				dstRow[off] = 0
				dstRow[off+1] = 0
				dstRow[off+2] = 0
				dstRow[off+3] = 0
				continue
			}
			xr := int(srcRow[off])*a + 127
			xg := int(srcRow[off+1])*a + 127
			xb := int(srcRow[off+2])*a + 127
			dstRow[off] = uint8((xr + 1 + (xr >> 8)) >> 8)   // #nosec G115 -- bounded in [0, 255].
			dstRow[off+1] = uint8((xg + 1 + (xg >> 8)) >> 8) // #nosec G115 -- bounded in [0, 255].
			dstRow[off+2] = uint8((xb + 1 + (xb >> 8)) >> 8) // #nosec G115 -- bounded in [0, 255].
			dstRow[off+3] = uint8(a)                         // #nosec G115 -- a comes from uint8.
		}
	}
}
