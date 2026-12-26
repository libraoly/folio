package media

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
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

// CacheStats summarizes total size and file count inside <libraryDir>/thumbs/.
type CacheStats struct {
	TotalBytes int64
	FileCount  int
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

// Touch updates the access and modification timestamps on a cached thumbnail for LRU tracking.
func (c *ThumbCache) Touch(path string) error {
	now := time.Now()
	return os.Chtimes(path, now, now)
}

var copyBufPool = sync.Pool{
	New: func() any {
		b := make([]byte, 64<<10)
		return &b
	},
}

var cloneTempSeq atomic.Uint64

func readDirEntriesUnsorted(dir string) ([]fs.DirEntry, error) {
	f, err := os.Open(dir) // #nosec G304 -- dir is a managed thumbnail cache or shard directory.
	if err != nil {
		return nil, err
	}
	entries, readErr := f.ReadDir(-1)
	if closeErr := f.Close(); closeErr != nil && readErr == nil {
		readErr = closeErr
	}
	return entries, readErr
}

// walkCacheFiles iterates files directly inside c.dir and its 1-level shard subdirectories
// without sorting entries per directory.
func (c *ThumbCache) walkCacheFiles(ctx context.Context, fn func(path string, info fs.FileInfo) error) error {
	topEntries, err := readDirEntriesUnsorted(c.dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	for _, top := range topEntries {
		if err := ctx.Err(); err != nil {
			return err
		}
		topPath := filepath.Join(c.dir, top.Name())
		if !top.IsDir() {
			if strings.HasPrefix(top.Name(), ".tmp-") {
				continue
			}
			info, infoErr := top.Info()
			if infoErr != nil {
				if errors.Is(infoErr, os.ErrNotExist) {
					continue
				}
				return infoErr
			}
			if err := fn(topPath, info); err != nil {
				return err
			}
			continue
		}

		subEntries, subErr := readDirEntriesUnsorted(topPath)
		if subErr != nil {
			if errors.Is(subErr, os.ErrNotExist) {
				continue
			}
			return subErr
		}
		for _, sub := range subEntries {
			if err := ctx.Err(); err != nil {
				return err
			}
			if sub.IsDir() || strings.HasPrefix(sub.Name(), ".tmp-") {
				continue
			}
			info, infoErr := sub.Info()
			if infoErr != nil {
				if errors.Is(infoErr, os.ErrNotExist) {
					continue
				}
				return infoErr
			}
			if err := fn(filepath.Join(topPath, sub.Name()), info); err != nil {
				return err
			}
		}
	}
	return nil
}

// Stats returns the total bytes and file count currently stored in the thumbnail cache.
func (c *ThumbCache) Stats(ctx context.Context) (CacheStats, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	var stats CacheStats
	err := c.walkCacheFiles(ctx, func(_ string, info fs.FileInfo) error {
		stats.TotalBytes += info.Size()
		stats.FileCount++
		return nil
	})
	if err != nil {
		return CacheStats{}, fmt.Errorf("walk thumbs cache size: %w", err)
	}
	return stats, nil
}

// TotalSize returns the total bytes currently stored in the thumbnail cache.
func (c *ThumbCache) TotalSize(ctx context.Context) (int64, error) {
	stats, err := c.Stats(ctx)
	if err != nil {
		return 0, err
	}
	return stats.TotalBytes, nil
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
		path        string
		size        int64
		modUnixNano int64
	}

	entries := make([]entry, 0, 256)
	var total int64

	err := c.walkCacheFiles(ctx, func(p string, info fs.FileInfo) error {
		sz := info.Size()
		entries = append(entries, entry{
			path:        p,
			size:        sz,
			modUnixNano: info.ModTime().UnixNano(),
		})
		total += sz
		return nil
	})
	if err != nil {
		return EvictReport{}, fmt.Errorf("walk thumbs cache: %w", err)
	}

	report := EvictReport{TotalBytes: total}
	if maxBytes < 0 || total <= maxBytes {
		return report, nil
	}

	slices.SortFunc(entries, func(a, b entry) int {
		if c := cmp.Compare(a.modUnixNano, b.modUnixNano); c != 0 {
			return c
		}
		return cmp.Compare(a.path, b.path)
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
		entries, err := readDirEntriesUnsorted(shardDir)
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

func (c *ThumbCache) createTempInShard(dir string) (*os.File, error) {
	if err := c.ensureShardDir(dir); err != nil {
		return nil, err
	}
	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil && errors.Is(err, os.ErrNotExist) {
		c.shardMu.Lock()
		delete(c.knownShards, dir)
		c.shardMu.Unlock()
		if mkErr := c.ensureShardDir(dir); mkErr != nil {
			return nil, mkErr
		}
		tmp, err = os.CreateTemp(dir, ".tmp-*")
	}
	return tmp, err
}

// WriteBytesAtomic writes data to a temporary file inside the target shard directory
// and atomically renames it into path.
func (c *ThumbCache) WriteBytesAtomic(path string, data []byte) error {
	tmp, err := c.createTempInShard(filepath.Dir(path))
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
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp thumb: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("rename thumb: %w", err)
	}
	cleanup = false
	return nil
}

func (c *ThumbCache) tryCloneFileAtomic(srcPath, dstPath string) (int64, bool, error) {
	if !supportsClonefile {
		return 0, false, nil
	}
	dstDir := filepath.Dir(dstPath)
	if err := c.ensureShardDir(dstDir); err != nil {
		return 0, false, err
	}

	pid := os.Getpid()
	for range 3 {
		seq := cloneTempSeq.Add(1)
		tmpName := filepath.Join(dstDir, ".tmp-c-"+strconv.Itoa(pid)+"-"+strconv.FormatUint(seq, 36))
		if err := cloneFileNative(srcPath, tmpName); err != nil {
			if errors.Is(err, os.ErrExist) {
				continue
			}
			_ = os.Remove(tmpName)
			return 0, false, nil
		}

		if err := os.Chmod(tmpName, 0o600); err != nil {
			_ = os.Remove(tmpName)
			//nolint:nilerr // Best-effort clonefile helper intentionally falls back to streaming copy.
			return 0, false, nil
		}
		now := time.Now()
		if err := os.Chtimes(tmpName, now, now); err != nil {
			_ = os.Remove(tmpName)
			//nolint:nilerr // Best-effort clonefile helper intentionally falls back to streaming copy.
			return 0, false, nil
		}
		info, err := os.Stat(tmpName)
		if err != nil {
			_ = os.Remove(tmpName)
			//nolint:nilerr // Best-effort clonefile helper intentionally falls back to streaming copy.
			return 0, false, nil
		}
		if err := os.Rename(tmpName, dstPath); err != nil {
			_ = os.Remove(tmpName)
			return 0, true, fmt.Errorf("rename cloned preview: %w", err)
		}
		return info.Size(), true, nil
	}
	return 0, false, nil
}

func (c *ThumbCache) copyFileAtomic(ctx context.Context, srcPath, dstPath string) (int64, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	if size, cloned, cloneErr := c.tryCloneFileAtomic(srcPath, dstPath); cloned || cloneErr != nil {
		if cloneErr != nil {
			return 0, cloneErr
		}
		return size, nil
	}

	src, err := os.Open(srcPath) // #nosec G304 -- srcPath comes from a validated library root asset.
	if err != nil {
		return 0, err
	}
	defer func() {
		_ = src.Close()
	}()

	tmp, err := c.createTempInShard(filepath.Dir(dstPath))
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

	bufPtr := copyBufPool.Get().(*[]byte)
	buf := *bufPtr
	defer copyBufPool.Put(bufPtr)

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
	if err := tmp.Close(); err != nil {
		return 0, fmt.Errorf("close temp preview: %w", err)
	}
	if err := os.Rename(tmpName, dstPath); err != nil {
		return 0, fmt.Errorf("rename preview: %w", err)
	}
	cleanup = false
	return written, nil
}
