package media

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	// GridThumbMaxEdge is the longest edge for local grid thumbnails.
	GridThumbMaxEdge = 800
	// GridThumbJPEGQuality is the default JPEG quality for local grid thumbnails.
	GridThumbJPEGQuality = 85
)

// ThumbResult describes a generated local grid thumbnail and its ThumbHash.
type ThumbResult struct {
	Path      string
	Format    Format
	Thumbhash string
	SizeBytes int64
	Width     int
	Height    int
}

// EvictReport summarizes LRU cache enforcement on <libraryDir>/thumbs/.
type EvictReport struct {
	RemovedFiles int
	RemovedBytes int64
	TotalBytes   int64
}

// ThumbCache manages sharded local thumbnails and Lightbox previews under <libraryDir>/thumbs/.
type ThumbCache struct {
	dir string
}

// NewThumbCache returns a cache rooted at thumbsDir.
func NewThumbCache(thumbsDir string) *ThumbCache {
	return &ThumbCache{dir: filepath.Clean(thumbsDir)}
}

// Dir returns the cache root directory path.
func (c *ThumbCache) Dir() string {
	return c.dir
}

// GridPath returns the canonical path for an asset's grid thumbnail.
func (c *ThumbCache) GridPath(uuid string, rev int64, hasAlpha bool) (string, Format, error) {
	return c.variantPath(uuid, rev, "grid", hasAlpha)
}

// PreviewPath returns the canonical path for an asset's Lightbox preview.
func (c *ThumbCache) PreviewPath(uuid string, rev int64, hasAlpha bool) (string, Format, error) {
	return c.variantPath(uuid, rev, "preview", hasAlpha)
}

func (c *ThumbCache) variantPath(uuid string, rev int64, variant string, hasAlpha bool) (string, Format, error) {
	if uuid == "" || strings.ContainsAny(uuid, `/\`) || strings.Contains(uuid, "..") {
		return "", "", fmt.Errorf("invalid asset uuid %q", uuid)
	}
	shard := "00"
	if len(uuid) >= 2 {
		shard = uuid[:2]
	}
	ext := ".jpg"
	format := FormatJPEG
	if hasAlpha {
		ext = ".png"
		format = FormatPNG
	}
	name := uuid + "_" + strconv.FormatInt(rev, 10) + "_" + variant + ext
	return filepath.Join(c.dir, shard, name), format, nil
}

// GenerateGridThumb decodes sourcePath to at most 800px sRGB, encodes a native
// JPEG (or PNG when source has transparency), writes atomically, and computes ThumbHash.
func (c *ThumbCache) GenerateGridThumb(ctx context.Context, backend Backend, sourcePath, uuid string, rev int64) (ThumbResult, error) {
	if err := ctx.Err(); err != nil {
		return ThumbResult{}, err
	}
	decoded, err := backend.Decode(ctx, sourcePath, DecodeOptions{MaxEdge: GridThumbMaxEdge})
	if err != nil {
		return ThumbResult{}, err
	}
	if err := ctx.Err(); err != nil {
		return ThumbResult{}, err
	}
	if decoded.Image == nil {
		return ThumbResult{}, fmt.Errorf("decode %s returned nil image", sourcePath)
	}

	outPath, outFormat, err := c.GridPath(uuid, rev, decoded.HasAlpha)
	if err != nil {
		return ThumbResult{}, err
	}

	encoded, err := backend.Encode(decoded.Image, EncodeOptions{
		Format:  outFormat,
		Quality: GridThumbJPEGQuality,
	})
	if err != nil {
		return ThumbResult{}, err
	}
	if err := ctx.Err(); err != nil {
		return ThumbResult{}, err
	}

	if err := writeBytesAtomic(outPath, encoded); err != nil {
		return ThumbResult{}, err
	}

	b := decoded.Image.Bounds()
	return ThumbResult{
		Path:      outPath,
		Format:    outFormat,
		Thumbhash: EncodeThumbHash(decoded.Image),
		SizeBytes: int64(len(encoded)),
		Width:     b.Dx(),
		Height:    b.Dy(),
	}, nil
}

// Touch updates the access and modification timestamps on a cached thumbnail for LRU tracking.
func (c *ThumbCache) Touch(path string) error {
	now := time.Now()
	return os.Chtimes(path, now, now)
}

// TotalSize returns the total bytes currently stored in the thumbnail cache.
func (c *ThumbCache) TotalSize(ctx context.Context) (int64, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	var total int64
	err := filepath.WalkDir(c.dir, func(p string, d fs.DirEntry, walkErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if walkErr != nil {
			if errors.Is(walkErr, os.ErrNotExist) && p == c.dir {
				return nil
			}
			return walkErr
		}
		if d.IsDir() || strings.HasPrefix(d.Name(), ".tmp-") {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				return nil
			}
			return err
		}
		total += info.Size()
		return nil
	})
	if err != nil {
		return 0, fmt.Errorf("walk thumbs cache size: %w", err)
	}
	return total, nil
}

// EnforceCap evicts oldest cached thumbnails by modification time until total
// cache size is at or below maxBytes.
func (c *ThumbCache) EnforceCap(ctx context.Context, maxBytes int64) (EvictReport, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return EvictReport{}, err
	}

	type entry struct {
		path    string
		size    int64
		modTime time.Time
	}

	var entries []entry
	var total int64

	err := filepath.WalkDir(c.dir, func(p string, d fs.DirEntry, walkErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if walkErr != nil {
			if errors.Is(walkErr, os.ErrNotExist) && p == c.dir {
				return nil
			}
			return walkErr
		}
		if d.IsDir() || strings.HasPrefix(d.Name(), ".tmp-") {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				return nil
			}
			return err
		}
		entries = append(entries, entry{
			path:    p,
			size:    info.Size(),
			modTime: info.ModTime(),
		})
		total += info.Size()
		return nil
	})
	if err != nil {
		return EvictReport{}, fmt.Errorf("walk thumbs cache: %w", err)
	}

	report := EvictReport{TotalBytes: total}
	if maxBytes < 0 || total <= maxBytes {
		return report, nil
	}

	sort.Slice(entries, func(i, j int) bool {
		if !entries[i].modTime.Equal(entries[j].modTime) {
			return entries[i].modTime.Before(entries[j].modTime)
		}
		return entries[i].path < entries[j].path
	})

	for _, e := range entries {
		if err := ctx.Err(); err != nil {
			return report, err
		}
		if total <= maxBytes {
			break
		}
		if err := os.Remove(e.path); err != nil && !errors.Is(err, os.ErrNotExist) {
			return report, fmt.Errorf("evict %s: %w", e.path, err)
		}
		total -= e.size
		report.RemovedFiles++
		report.RemovedBytes += e.size
		report.TotalBytes = total

		parent := filepath.Dir(e.path)
		if parent != c.dir {
			_ = os.Remove(parent)
		}
	}

	return report, nil
}

// Purge deletes all cached thumbnails inside thumbsDir while preserving thumbsDir
// itself and its macOS Time Machine exclusion attribute.
func (c *ThumbCache) Purge() error {
	entries, err := os.ReadDir(c.dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("read thumbs dir: %w", err)
	}
	for _, entry := range entries {
		if err := os.RemoveAll(filepath.Join(c.dir, entry.Name())); err != nil {
			return fmt.Errorf("purge %s: %w", entry.Name(), err)
		}
	}
	return nil
}

// InvalidateAsset removes all cached thumbnails and previews for uuid.
func (c *ThumbCache) InvalidateAsset(uuid string) error {
	if uuid == "" || strings.ContainsAny(uuid, `/\`) || strings.Contains(uuid, "..") {
		return fmt.Errorf("invalid asset uuid %q", uuid)
	}
	shard := "00"
	if len(uuid) >= 2 {
		shard = uuid[:2]
	}
	shardDir := filepath.Join(c.dir, shard)
	entries, err := os.ReadDir(shardDir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return fmt.Errorf("read shard dir: %w", err)
	}

	prefix := uuid + "_"
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasPrefix(entry.Name(), prefix) {
			continue
		}
		if err := os.Remove(filepath.Join(shardDir, entry.Name())); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("remove stale thumb %s: %w", entry.Name(), err)
		}
	}
	return nil
}

func writeBytesAtomic(path string, data []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return fmt.Errorf("create thumb dir: %w", err)
	}

	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return fmt.Errorf("create temp thumb: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write temp thumb: %w", err)
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("chmod temp thumb: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("sync temp thumb: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp thumb: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("rename thumb: %w", err)
	}
	cleanup = false
	return nil
}
