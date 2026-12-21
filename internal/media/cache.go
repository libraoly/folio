package media

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	// GridThumbMaxEdge is the longest edge for local grid thumbnails.
	GridThumbMaxEdge = 800
	// GridThumbJPEGQuality is the default JPEG quality for local grid thumbnails.
	GridThumbJPEGQuality = 85
	// PreviewMaxEdge is the longest edge for local Lightbox previews.
	PreviewMaxEdge = 2560
	// PreviewJPEGQuality is the default JPEG quality for re-encoded Lightbox previews.
	PreviewJPEGQuality = 90
	// PreviewDirectCopyMaxBytes caps file size for direct-copying in-threshold sRGB JPEG/WebP previews.
	PreviewDirectCopyMaxBytes int64 = 8 << 20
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

// EvictReport summarizes LRU cache enforcement on <libraryDir>/thumbs/.
type EvictReport struct {
	RemovedFiles int
	RemovedBytes int64
	TotalBytes   int64
}

// ThumbCache manages sharded local thumbnails and Lightbox previews under <libraryDir>/thumbs/.
type ThumbCache struct {
	dir         string
	shardMu     sync.RWMutex
	knownShards map[string]struct{}
}

// NewThumbCache returns a cache rooted at thumbsDir.
func NewThumbCache(thumbsDir string) *ThumbCache {
	return &ThumbCache{
		dir:         filepath.Clean(thumbsDir),
		knownShards: make(map[string]struct{}),
	}
}

type decodedEncoder interface {
	encodeDecoded(decoded DecodedImage, opts EncodeOptions) ([]byte, error)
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
	format := FormatJPEG
	if hasAlpha {
		format = FormatPNG
	}
	return c.PreviewPathForFormat(uuid, rev, format)
}

// PreviewPathForFormat returns the canonical Lightbox preview path for an explicit output format.
func (c *ThumbCache) PreviewPathForFormat(uuid string, rev int64, format Format) (string, Format, error) {
	return c.variantPathForFormat(uuid, rev, "preview", format)
}

func (c *ThumbCache) variantPath(uuid string, rev int64, variant string, hasAlpha bool) (string, Format, error) {
	format := FormatJPEG
	if hasAlpha {
		format = FormatPNG
	}
	return c.variantPathForFormat(uuid, rev, variant, format)
}

func (c *ThumbCache) variantPathForFormat(uuid string, rev int64, variant string, format Format) (string, Format, error) {
	shard, err := validateThumbUUID(uuid)
	if err != nil {
		return "", "", err
	}
	var ext string
	switch format {
	case FormatPNG:
		ext = ".png"
	case FormatWebP:
		ext = ".webp"
	default:
		ext = ".jpg"
		format = FormatJPEG
	}
	name := uuid + "_" + strconv.FormatInt(rev, 10) + "_" + variant + ext
	return filepath.Join(c.dir, shard, name), format, nil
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

	decoded, err := backend.Decode(ctx, opts.SourcePath, DecodeOptions{MaxEdge: PreviewMaxEdge})
	if err != nil {
		return ThumbResult{}, err
	}
	if err := ctx.Err(); err != nil {
		return ThumbResult{}, err
	}
	if decoded.Image == nil {
		return ThumbResult{}, fmt.Errorf("decode %s returned nil image", opts.SourcePath)
	}

	outPath, outFormat, err := c.PreviewPath(opts.UUID, opts.Rev, decoded.HasAlpha)
	if err != nil {
		return ThumbResult{}, err
	}

	encOpts := EncodeOptions{
		Format:  outFormat,
		Quality: PreviewJPEGQuality,
	}
	var encoded []byte
	if decEnc, ok := backend.(decodedEncoder); ok {
		encoded, err = decEnc.encodeDecoded(decoded, encOpts)
	} else {
		encoded, err = backend.Encode(decoded.Image, encOpts)
	}
	if err != nil {
		return ThumbResult{}, err
	}
	if err := ctx.Err(); err != nil {
		return ThumbResult{}, err
	}

	if err := c.writeBytesAtomic(outPath, encoded); err != nil {
		return ThumbResult{}, err
	}

	b := decoded.Image.Bounds()
	return ThumbResult{
		Path:      outPath,
		Format:    outFormat,
		SizeBytes: int64(len(encoded)),
		Width:     b.Dx(),
		Height:    b.Dy(),
	}, nil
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

	encOpts := EncodeOptions{
		Format:  outFormat,
		Quality: GridThumbJPEGQuality,
	}
	var encoded []byte
	if decEnc, ok := backend.(decodedEncoder); ok {
		encoded, err = decEnc.encodeDecoded(decoded, encOpts)
	} else {
		encoded, err = backend.Encode(decoded.Image, encOpts)
	}
	if err != nil {
		return ThumbResult{}, err
	}
	if err := ctx.Err(); err != nil {
		return ThumbResult{}, err
	}

	if err := c.writeBytesAtomic(outPath, encoded); err != nil {
		return ThumbResult{}, err
	}

	b := decoded.Image.Bounds()
	return ThumbResult{
		Path:      outPath,
		Format:    outFormat,
		Thumbhash: encodeThumbHashNRGBA(decoded.Image),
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

	touchedParents := make(map[string]struct{})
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
			touchedParents[parent] = struct{}{}
		}
	}

	for parent := range touchedParents {
		if removeErr := os.Remove(parent); removeErr == nil {
			c.shardMu.Lock()
			delete(c.knownShards, parent)
			c.shardMu.Unlock()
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
	c.shardMu.Lock()
	clear(c.knownShards)
	c.shardMu.Unlock()
	return nil
}

func validateThumbUUID(uuid string) (string, error) {
	if uuid == "" || strings.ContainsAny(uuid, `/\`) || strings.Contains(uuid, "..") {
		return "", fmt.Errorf("invalid asset uuid %q", uuid)
	}
	if len(uuid) >= 2 {
		return uuid[:2], nil
	}
	return "00", nil
}

// InvalidateAsset removes all cached thumbnails and previews for uuid.
func (c *ThumbCache) InvalidateAsset(uuid string) error {
	return c.InvalidateAssets([]string{uuid})
}

// InvalidateAssets removes all cached thumbnails and previews for uuids,
// grouping lookups per shard directory to minimize directory scans.
func (c *ThumbCache) InvalidateAssets(uuids []string) error {
	if len(uuids) == 0 {
		return nil
	}
	byShard := make(map[string]map[string]struct{})
	for _, uuid := range uuids {
		shard, err := validateThumbUUID(uuid)
		if err != nil {
			return err
		}
		set := byShard[shard]
		if set == nil {
			set = make(map[string]struct{})
			byShard[shard] = set
		}
		set[uuid] = struct{}{}
	}

	for shard, uuidSet := range byShard {
		shardDir := filepath.Join(c.dir, shard)
		entries, err := os.ReadDir(shardDir)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				continue
			}
			return fmt.Errorf("read shard dir: %w", err)
		}
		for _, entry := range entries {
			if entry.IsDir() {
				continue
			}
			assetUUID, _, ok := strings.Cut(entry.Name(), "_")
			if !ok {
				continue
			}
			if _, match := uuidSet[assetUUID]; !match {
				continue
			}
			if err := os.Remove(filepath.Join(shardDir, entry.Name())); err != nil && !errors.Is(err, os.ErrNotExist) {
				return fmt.Errorf("remove stale thumb %s: %w", entry.Name(), err)
			}
		}
	}
	return nil
}

func (c *ThumbCache) ensureShardDir(dir string) error {
	c.shardMu.RLock()
	_, ok := c.knownShards[dir]
	c.shardMu.RUnlock()
	if ok {
		return nil
	}
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return fmt.Errorf("create thumb dir: %w", err)
	}
	c.shardMu.Lock()
	if c.knownShards == nil {
		c.knownShards = make(map[string]struct{})
	}
	c.knownShards[dir] = struct{}{}
	c.shardMu.Unlock()
	return nil
}

func (c *ThumbCache) writeBytesAtomic(path string, data []byte) error {
	dir := filepath.Dir(path)
	if err := c.ensureShardDir(dir); err != nil {
		return err
	}

	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil && errors.Is(err, os.ErrNotExist) {
		c.shardMu.Lock()
		delete(c.knownShards, dir)
		c.shardMu.Unlock()
		if mkErr := c.ensureShardDir(dir); mkErr != nil {
			return mkErr
		}
		tmp, err = os.CreateTemp(dir, ".tmp-*")
	}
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
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp thumb: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("rename thumb: %w", err)
	}
	cleanup = false
	return nil
}

func (c *ThumbCache) copyFileAtomic(ctx context.Context, srcPath, dstPath string) (int64, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	src, err := os.Open(srcPath) // #nosec G304 -- srcPath comes from a validated library root asset.
	if err != nil {
		return 0, err
	}
	defer func() {
		_ = src.Close()
	}()

	dir := filepath.Dir(dstPath)
	if err := c.ensureShardDir(dir); err != nil {
		return 0, err
	}

	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil && errors.Is(err, os.ErrNotExist) {
		c.shardMu.Lock()
		delete(c.knownShards, dir)
		c.shardMu.Unlock()
		if mkErr := c.ensureShardDir(dir); mkErr != nil {
			return 0, mkErr
		}
		tmp, err = os.CreateTemp(dir, ".tmp-*")
	}
	if err != nil {
		return 0, fmt.Errorf("create temp preview: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	buf := make([]byte, 64<<10)
	var written int64
	for {
		if err := ctx.Err(); err != nil {
			_ = tmp.Close()
			return 0, err
		}
		n, readErr := src.Read(buf)
		if n > 0 {
			wn, writeErr := tmp.Write(buf[:n])
			written += int64(wn)
			if writeErr != nil {
				_ = tmp.Close()
				return 0, fmt.Errorf("write temp preview: %w", writeErr)
			}
		}
		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				break
			}
			_ = tmp.Close()
			return 0, fmt.Errorf("read source preview: %w", readErr)
		}
	}

	if err := ctx.Err(); err != nil {
		_ = tmp.Close()
		return 0, err
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return 0, fmt.Errorf("chmod temp preview: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return 0, fmt.Errorf("close temp preview: %w", err)
	}
	if err := os.Rename(tmpName, dstPath); err != nil {
		return 0, fmt.Errorf("rename preview: %w", err)
	}
	cleanup = false
	return written, nil
}
