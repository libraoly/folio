package export

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"folio/internal/media"
)

const (
	minMaxEdge = 16
	maxMaxEdge = 32768
)

// DefaultQuality returns the default lossy encoder quality for format (0 for lossless PNG).
func DefaultQuality(format media.Format) int {
	switch format {
	case media.FormatJPEG:
		return 90
	case media.FormatHEIC, media.FormatWebP:
		return 85
	default:
		return 0
	}
}

// ValidateOptions normalizes defaults and validates export options against supported formats.
func ValidateOptions(opts Options, supported []media.Format) (Options, error) {
	normFmt, ok := media.ParseFormat(string(opts.Format))
	if !ok || !slices.Contains(supported, normFmt) {
		return Options{}, fmt.Errorf("%w: %q", ErrUnsupportedFormat, opts.Format)
	}
	opts.Format = normFmt

	if normFmt == media.FormatPNG {
		opts.Quality = 0
	} else {
		if opts.Quality == 0 {
			opts.Quality = DefaultQuality(normFmt)
		}
		if opts.Quality < 1 || opts.Quality > 100 {
			return Options{}, fmt.Errorf("%w: %d (must be 1..100)", ErrInvalidQuality, opts.Quality)
		}
	}

	if opts.MaxEdge < 0 || (opts.MaxEdge > 0 && (opts.MaxEdge < minMaxEdge || opts.MaxEdge > maxMaxEdge)) {
		return Options{}, fmt.Errorf("%w: %d", ErrInvalidMaxEdge, opts.MaxEdge)
	}

	if err := ValidateTemplate(opts.FilenameTemplate); err != nil {
		return Options{}, err
	}
	if strings.TrimSpace(opts.FilenameTemplate) == "" {
		opts.FilenameTemplate = defaultFilenameTemplate
	} else {
		opts.FilenameTemplate = strings.TrimSpace(opts.FilenameTemplate)
	}

	switch opts.CollisionPolicy {
	case "", CollisionSuffix:
		opts.CollisionPolicy = CollisionSuffix
	case CollisionOverwrite, CollisionSkip:
	default:
		return Options{}, fmt.Errorf("%w: unknown collision policy %q", ErrInvalidDestination, opts.CollisionPolicy)
	}

	dest := strings.TrimSpace(opts.DestinationDir)
	if dest == "" {
		return Options{}, fmt.Errorf("%w: destination folder is required", ErrInvalidDestination)
	}
	absDest, err := filepath.Abs(dest)
	if err != nil {
		return Options{}, fmt.Errorf("%w: %w", ErrInvalidDestination, err)
	}
	opts.DestinationDir = filepath.Clean(absDest)

	return opts, nil
}

// CheckDestinationWritable verifies dir exists as a directory and allows creating files.
func CheckDestinationWritable(dir string) error {
	clean := filepath.Clean(strings.TrimSpace(dir))
	if clean == "" || !filepath.IsAbs(clean) {
		return fmt.Errorf("%w: destination folder is required", ErrInvalidDestination)
	}
	info, err := os.Stat(clean)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("%w: folder does not exist", ErrInvalidDestination)
		}
		return fmt.Errorf("%w: %w", ErrDestinationNotWritable, err)
	}
	if !info.IsDir() {
		return fmt.Errorf("%w: selected path is not a folder", ErrInvalidDestination)
	}

	probe, err := os.CreateTemp(clean, ".folio-write-probe-*")
	if err != nil {
		return fmt.Errorf("%w: %w", ErrDestinationNotWritable, err)
	}
	probeName := probe.Name()
	// Best-effort cleanup of the write-probe temp file; writability was verified at CreateTemp.
	_ = probe.Close()
	_ = os.Remove(probeName)
	return nil
}

// ExportItem decodes item.SourcePath to sRGB (never upscaling), strips all metadata,
// encodes into opts.Format, and writes atomically to dstPath.
func ExportItem(ctx context.Context, backend media.Backend, item Item, dstPath string, opts Options) (int64, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	if backend == nil {
		return 0, errors.New("media backend unavailable")
	}

	decoded, err := backend.Decode(ctx, item.SourcePath, media.DecodeOptions{MaxEdge: opts.MaxEdge})
	if err != nil {
		return 0, err
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	if decoded.Image == nil {
		return 0, fmt.Errorf("decode %s returned nil image", item.Filename)
	}

	encoded, err := media.EncodeDecoded(backend, decoded, media.EncodeOptions{
		Format:  opts.Format,
		Quality: opts.Quality,
	})
	if err != nil {
		return 0, err
	}
	if err := ctx.Err(); err != nil {
		return 0, err
	}

	if err := writeExportAtomic(ctx, dstPath, encoded); err != nil {
		return 0, err
	}
	return int64(len(encoded)), nil
}

func writeExportAtomic(ctx context.Context, dstPath string, data []byte) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(dstPath), ".folio-export-*.tmp")
	if err != nil {
		return fmt.Errorf("create temp export file: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			// Best-effort removal of incomplete temp export file on error or cancellation.
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(data); err != nil {
		// Preserve primary write error; defer cleans up temp file.
		_ = tmp.Close()
		return fmt.Errorf("write export file: %w", err)
	}
	if err := tmp.Chmod(0o644); err != nil {
		// Preserve primary chmod error; defer cleans up temp file.
		_ = tmp.Close()
		return fmt.Errorf("chmod export file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close export file: %w", err)
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, dstPath); err != nil {
		return fmt.Errorf("finalize export file: %w", err)
	}
	cleanup = false
	return nil
}
