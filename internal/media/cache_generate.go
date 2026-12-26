package media

import (
	"context"
	"fmt"
	"strings"
)

// PreviewGenerateOptions supplies source asset properties used to decide whether
// a Lightbox preview can be direct-copied or must be decoded and color-converted.
type PreviewGenerateOptions struct {
	SourcePath  string
	UUID        string
	Rev         int64
	Format      string
	SizeBytes   int64
	Width       int
	Height      int
	Orientation int
	ColorSpace  string
}

// ThumbResult describes a generated local grid thumbnail and its ThumbHash.
type ThumbResult struct {
	Path      string
	Format    Format
	Thumbhash string
	SizeBytes int64
	Width     int
	Height    int
}

type decodedEncoder interface {
	encodeDecoded(decoded DecodedImage, opts EncodeOptions) ([]byte, error)
}

type directThumbGenerator interface {
	generateDirectThumb(ctx context.Context, sourcePath string, maxEdge int, quality int, needThumbhash bool) (encoded []byte, format Format, thumbhash string, width, height int, err error)
}

// IsSRGBColorSpace reports whether colorSpace represents sRGB or an untagged RGB baseline.
func IsSRGBColorSpace(colorSpace string) bool {
	norm := strings.ToLower(strings.TrimSpace(colorSpace))
	if norm == "" || norm == "rgb" || norm == "srgb" {
		return true
	}
	return strings.HasPrefix(norm, "srgb ")
}

// CanDirectCopyPreview reports whether a source file is an upright, <=2560px,
// sRGB JPEG or WebP within PreviewDirectCopyMaxBytes that can be copied without re-encoding.
func CanDirectCopyPreview(opts PreviewGenerateOptions) (Format, bool) {
	var fmtOut Format
	switch strings.ToLower(strings.TrimSpace(opts.Format)) {
	case string(FormatJPEG):
		fmtOut = FormatJPEG
	case string(FormatWebP):
		fmtOut = FormatWebP
	default:
		return "", false
	}
	if opts.Width <= 0 || opts.Height <= 0 || max(opts.Width, opts.Height) > PreviewMaxEdge {
		return "", false
	}
	if opts.Orientation != 1 {
		return "", false
	}
	if !IsSRGBColorSpace(opts.ColorSpace) {
		return "", false
	}
	if opts.SizeBytes <= 0 || opts.SizeBytes > PreviewDirectCopyMaxBytes {
		return "", false
	}
	return fmtOut, true
}

// GenerateLightboxPreview prepares a cached <=2560px sRGB Lightbox preview in thumbs/.
// In-threshold sRGB JPEG/WebP files are copied directly; all others decode and convert to sRGB.
func (c *ThumbCache) GenerateLightboxPreview(ctx context.Context, backend Backend, opts PreviewGenerateOptions) (ThumbResult, error) {
	if err := ctx.Err(); err != nil {
		return ThumbResult{}, err
	}

	if copyFmt, ok := CanDirectCopyPreview(opts); ok {
		outPath, outFormat, err := c.PreviewPathForFormat(opts.UUID, opts.Rev, copyFmt)
		if err != nil {
			return ThumbResult{}, err
		}
		written, err := c.copyFileAtomic(ctx, opts.SourcePath, outPath)
		if err != nil {
			return ThumbResult{}, err
		}
		return ThumbResult{
			Path:      outPath,
			Format:    outFormat,
			SizeBytes: written,
			Width:     opts.Width,
			Height:    opts.Height,
		}, nil
	}

	outPath, outFormat, _, encodedLen, width, height, err := c.decodeEncodeAndWrite(
		ctx,
		backend,
		opts.SourcePath,
		PreviewMaxEdge,
		PreviewJPEGQuality,
		false,
		func(hasAlpha bool) (string, Format, error) {
			return c.PreviewPath(opts.UUID, opts.Rev, hasAlpha)
		},
	)
	if err != nil {
		return ThumbResult{}, err
	}

	return ThumbResult{
		Path:      outPath,
		Format:    outFormat,
		SizeBytes: encodedLen,
		Width:     width,
		Height:    height,
	}, nil
}

// GenerateGridThumb decodes sourcePath to at most 800px sRGB, encodes a native
// JPEG (or PNG when source has transparency), writes atomically, and computes ThumbHash.
func (c *ThumbCache) GenerateGridThumb(ctx context.Context, backend Backend, sourcePath, uuid string, rev int64) (ThumbResult, error) {
	outPath, outFormat, hash, encodedLen, width, height, err := c.decodeEncodeAndWrite(
		ctx,
		backend,
		sourcePath,
		GridThumbMaxEdge,
		GridThumbJPEGQuality,
		true,
		func(hasAlpha bool) (string, Format, error) {
			return c.GridPath(uuid, rev, hasAlpha)
		},
	)
	if err != nil {
		return ThumbResult{}, err
	}

	return ThumbResult{
		Path:      outPath,
		Format:    outFormat,
		Thumbhash: hash,
		SizeBytes: encodedLen,
		Width:     width,
		Height:    height,
	}, nil
}

func (c *ThumbCache) decodeEncodeAndWrite(
	ctx context.Context,
	backend Backend,
	sourcePath string,
	maxEdge int,
	quality int,
	needThumbhash bool,
	resolvePath func(hasAlpha bool) (string, Format, error),
) (outPath string, outFormat Format, thumbhash string, encodedLen int64, width, height int, err error) {
	if err := ctx.Err(); err != nil {
		return "", "", "", 0, 0, 0, err
	}
	if direct, ok := backend.(directThumbGenerator); ok {
		encoded, fmtOut, hash, w, h, directErr := direct.generateDirectThumb(ctx, sourcePath, maxEdge, quality, needThumbhash)
		if directErr != nil {
			return "", "", "", 0, 0, 0, directErr
		}
		if err := ctx.Err(); err != nil {
			return "", "", "", 0, 0, 0, err
		}
		resolvedPath, resolvedFormat, pathErr := resolvePath(fmtOut == FormatPNG)
		if pathErr != nil {
			return "", "", "", 0, 0, 0, pathErr
		}
		if writeErr := c.WriteBytesAtomic(resolvedPath, encoded); writeErr != nil {
			return "", "", "", 0, 0, 0, writeErr
		}
		return resolvedPath, resolvedFormat, hash, int64(len(encoded)), w, h, nil
	}

	decoded, err := backend.Decode(ctx, sourcePath, DecodeOptions{MaxEdge: maxEdge})
	if err != nil {
		return "", "", "", 0, 0, 0, err
	}
	if err := ctx.Err(); err != nil {
		return "", "", "", 0, 0, 0, err
	}
	if decoded.Image == nil {
		return "", "", "", 0, 0, 0, fmt.Errorf("decode %s returned nil image", sourcePath)
	}

	resolvedPath, resolvedFormat, err := resolvePath(decoded.HasAlpha)
	if err != nil {
		return "", "", "", 0, 0, 0, err
	}

	encOpts := EncodeOptions{
		Format:  resolvedFormat,
		Quality: quality,
	}
	var encoded []byte
	if decEnc, ok := backend.(decodedEncoder); ok {
		encoded, err = decEnc.encodeDecoded(decoded, encOpts)
	} else {
		encoded, err = backend.Encode(decoded.Image, encOpts)
	}
	if err != nil {
		return "", "", "", 0, 0, 0, err
	}
	if err := ctx.Err(); err != nil {
		return "", "", "", 0, 0, 0, err
	}

	if err := c.WriteBytesAtomic(resolvedPath, encoded); err != nil {
		return "", "", "", 0, 0, 0, err
	}

	var hash string
	if needThumbhash {
		hash = encodeThumbHashNRGBA(decoded.Image)
	}
	b := decoded.Image.Bounds()
	return resolvedPath, resolvedFormat, hash, int64(len(encoded)), b.Dx(), b.Dy(), nil
}
