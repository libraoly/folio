package export

import (
	"context"
	"image"
	"strings"

	"folio/internal/media"
)

// CompositeInput describes a photo image and watermark/EXIF frame compositing request.
type CompositeInput struct {
	Decoded   media.DecodedImage
	Item      Item
	Options   Options
	Logo      *image.NRGBA
	LogoCache *ScaledLogoCache
	InPlace   bool
}

// CompositeResult holds the composited sRGB image and whether transparency remains.
type CompositeResult struct {
	Image    *image.NRGBA
	HasAlpha bool
}

func isWatermarkActive(wm WatermarkOptions) bool {
	switch wm.Mode {
	case WatermarkText:
		return strings.TrimSpace(wm.Text) != ""
	case WatermarkLogo:
		return wm.LogoPath != ""
	default:
		return false
	}
}

func isFrameActive(frame FrameOptions) bool {
	return frame.Template != "" && frame.Template != FrameNone
}

// Composite applies EXIF border framing (with any configured watermark placed inside the frame)
// or on-photo text/logo watermarking when no frame is selected.
func Composite(ctx context.Context, in CompositeInput) (CompositeResult, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return CompositeResult{}, err
	}
	if in.Decoded.Image == nil {
		return CompositeResult{}, nil
	}

	wmActive := isWatermarkActive(in.Options.Watermark) && (in.Options.Watermark.Mode != WatermarkLogo || in.Logo != nil)
	frameActive := isFrameActive(in.Options.Frame)
	if !wmActive && !frameActive {
		return CompositeResult{
			Image:    in.Decoded.Image,
			HasAlpha: in.Decoded.HasAlpha,
		}, nil
	}

	cur := in.Decoded.Image
	hasAlpha := in.Decoded.HasAlpha

	if frameActive {
		cur = applyEXIFFrame(cur, hasAlpha, in.Item, in.Options.Frame, in.Options.Watermark, in.Logo, in.LogoCache)
		// Frame canvases are opaque matte surfaces (paper, warm, darkroom).
		hasAlpha = false
		if err := ctx.Err(); err != nil {
			return CompositeResult{}, err
		}
	} else if wmActive {
		if !in.InPlace {
			cur = cloneNRGBA(cur)
		}
		applyWatermark(cur, in.Options.Watermark, in.Logo, in.LogoCache)
		if err := ctx.Err(); err != nil {
			return CompositeResult{}, err
		}
	}

	return CompositeResult{
		Image:    cur,
		HasAlpha: hasAlpha,
	}, nil
}
