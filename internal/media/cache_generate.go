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

	decoded, outPath, outFormat, encodedLen, err := c.decodeEncodeAndWrite(
		ctx,
		backend,
		opts.SourcePath,
		PreviewMaxEdge,
		PreviewJPEGQuality,
		func(hasAlpha bool) (string, Format, error) {
			return c.PreviewPath(opts.UUID, opts.Rev, hasAlpha)
		},
	)
	if err != nil {
		return ThumbResult{}, err
	}

	b := decoded.Image.Bounds()
	return ThumbResult{
		Path:      outPath,
		Format:    outFormat,
		SizeBytes: encodedLen,
		Width:     b.Dx(),
		Height:    b.Dy(),
	}, nil
}

// GenerateGridThumb decodes sourcePath to at most 800px sRGB, encodes a native
// JPEG (or PNG when source has transparency), writes atomically, and computes ThumbHash.
func (c *ThumbCache) GenerateGridThumb(ctx context.Context, backend Backend, sourcePath, uuid string, rev int64) (ThumbResult, error) {
	decoded, outPath, outFormat, encodedLen, err := c.decodeEncodeAndWrite(
		ctx,
		backend,
		sourcePath,
		GridThumbMaxEdge,
		GridThumbJPEGQuality,
		func(hasAlpha bool) (string, Format, error) {
			return c.GridPath(uuid, rev, hasAlpha)
		},
	)
	if err != nil {
		return ThumbResult{}, err
	}

	b := decoded.Image.Bounds()
	return ThumbResult{
		Path:      outPath,
		Format:    outFormat,
		Thumbhash: encodeThumbHashNRGBA(decoded.Image),
		SizeBytes: encodedLen,
		Width:     b.Dx(),
		Height:    b.Dy(),
	}, nil
}

func (c *ThumbCache) decodeEncodeAndWrite(
	ctx context.Context,
	backend Backend,
	sourcePath string,
	maxEdge int,
	quality int,
	resolvePath func(hasAlpha bool) (string, Format, error),
) (DecodedImage, string, Format, int64, error) {
	if err := ctx.Err(); err != nil {
		return DecodedImage{}, "", "", 0, err
	}
	decoded, err := backend.Decode(ctx, sourcePath, DecodeOptions{MaxEdge: maxEdge})
	if err != nil {
		return DecodedImage{}, "", "", 0, err
	}
	if err := ctx.Err(); err != nil {
		return DecodedImage{}, "", "", 0, err
	}
	if decoded.Image == nil {
		return DecodedImage{}, "", "", 0, fmt.Errorf("decode %s returned nil image", sourcePath)
	}

	outPath, outFormat, err := resolvePath(decoded.HasAlpha)
	if err != nil {
		return DecodedImage{}, "", "", 0, err
	}

	encOpts := EncodeOptions{
		Format:  outFormat,
		Quality: quality,
	}
	var encoded []byte
	if decEnc, ok := backend.(decodedEncoder); ok {
		encoded, err = decEnc.encodeDecoded(decoded, encOpts)
	} else {
		encoded, err = backend.Encode(decoded.Image, encOpts)
	}
	if err != nil {
		return DecodedImage{}, "", "", 0, err
	}
	if err := ctx.Err(); err != nil {
		return DecodedImage{}, "", "", 0, err
	}

	if err := c.writeBytesAtomic(outPath, encoded); err != nil {
		return DecodedImage{}, "", "", 0, err
	}

	return decoded, outPath, outFormat, int64(len(encoded)), nil
}
