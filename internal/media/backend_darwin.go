//go:build darwin

package media

import (
	"context"
	"errors"
	"fmt"
	"image"
	"runtime"
	"unsafe"
)

type darwinBackend struct{}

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
		if opts.Format == FormatJPEG {
			flattened := FlattenAlphaOnWhite(nrgba)
			pix = flattened.Pix
		} else {
			pix = make([]byte, len(nrgba.Pix))
			copy(pix, nrgba.Pix)
			premultiplyInPlace(pix, w, h, nrgba.Stride)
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
	switch opts.Format {
	case FormatJPEG:
		encoded = stripJPEGMetadataSegments(encoded)
	case FormatPNG:
		encoded = stripPNGMetadataChunks(encoded)
	}
	return encoded, nil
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
