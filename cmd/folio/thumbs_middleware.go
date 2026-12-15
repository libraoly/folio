package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	thumbURLPrefix     = "/thumbs/"
	thumbTouchInterval = time.Hour
)

func newThumbMiddleware(mgr *library.Manager, logger *slog.Logger) application.Middleware {
	return func(next http.Handler) http.Handler {
		return newThumbHandler(mgr, logger, next)
	}
}

func newThumbHandler(mgr *library.Manager, logger *slog.Logger, next http.Handler) http.Handler {
	if logger == nil {
		logger = slog.Default()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, thumbURLPrefix) {
			if next != nil {
				next.ServeHTTP(w, r)
				return
			}
			http.NotFound(w, r)
			return
		}

		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		libUUID, assetUUID, rev, variant, ok := parseThumbRoute(r.URL.Path)
		if !ok || variant != "grid" {
			http.NotFound(w, r)
			return
		}

		sess, found := mgr.SessionByUUID(libUUID)
		if !found {
			http.NotFound(w, r)
			return
		}
		retiring, err := sess.AcquireThumbServeJob()
		if err != nil {
			http.NotFound(w, r)
			return
		}
		defer sess.ReleaseJob()

		thumbsRoot, err := os.OpenRoot(sess.ThumbsDir)
		if err != nil && errors.Is(err, os.ErrNotExist) && !retiring {
			if mkErr := os.MkdirAll(sess.ThumbsDir, 0o750); mkErr == nil {
				if exErr := library.ExcludeFromBackup(sess.ThumbsDir); exErr != nil {
					logger.Warn("exclude recreated thumbs dir from backup", "dir", sess.ThumbsDir, "err", exErr)
				}
				thumbsRoot, err = os.OpenRoot(sess.ThumbsDir)
			}
		}
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				http.NotFound(w, r)
				return
			}
			logger.Error("open thumbs root failed", "dir", sess.ThumbsDir, "err", err)
			http.Error(w, "open thumbs root", http.StatusInternalServerError)
			return
		}
		defer func() {
			if closeErr := thumbsRoot.Close(); closeErr != nil {
				logger.Warn("close thumbs root", "dir", sess.ThumbsDir, "err", closeErr)
			}
		}()

		cache := media.NewThumbCache(sess.ThumbsDir)
		jpgPath, _, err := cache.GridPath(assetUUID, rev, false)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		pngPath, _, err := cache.GridPath(assetUUID, rev, true)
		if err != nil {
			http.NotFound(w, r)
			return
		}

		candidates := []thumbCandidate{
			{path: jpgPath, mime: "image/jpeg"},
			{path: pngPath, mime: "image/png"},
		}

		f, stat, relPath, contentType, ok := openCachedGridThumb(thumbsRoot, sess.ThumbsDir, candidates, logger)
		if !ok {
			if retiring {
				http.NotFound(w, r)
				return
			}
			var statusCode int
			relPath, contentType, statusCode, err = regenerateGridThumb(r.Context(), sess, thumbsRoot, candidates, assetUUID, rev, logger)
			if err != nil {
				if statusCode >= http.StatusInternalServerError {
					logger.Error("serve thumbnail failed", "asset_uuid", assetUUID, "rev", rev, "err", err)
				}
				http.Error(w, http.StatusText(statusCode), statusCode)
				return
			}

			f, err = thumbsRoot.Open(relPath)
			if err != nil {
				if errors.Is(err, os.ErrNotExist) {
					http.NotFound(w, r)
					return
				}
				logger.Error("open thumbnail failed", "rel", relPath, "err", err)
				http.Error(w, "open thumbnail", http.StatusInternalServerError)
				return
			}
			stat, err = f.Stat()
			if err != nil || stat.IsDir() {
				if closeErr := f.Close(); closeErr != nil {
					logger.Warn("close thumbnail file", "rel", relPath, "err", closeErr)
				}
				http.NotFound(w, r)
				return
			}
		}
		defer func() {
			if closeErr := f.Close(); closeErr != nil {
				logger.Warn("close thumbnail file", "rel", relPath, "err", closeErr)
			}
		}()

		modTime := stat.ModTime()
		now := time.Now()
		if now.Sub(modTime) >= thumbTouchInterval {
			if err := thumbsRoot.Chtimes(relPath, now, now); err != nil {
				logger.Warn("touch thumbnail mtime failed", "rel", relPath, "err", err)
			} else {
				modTime = now
			}
		}

		w.Header().Set("Content-Type", contentType)
		w.Header().Set("ETag", fmt.Sprintf(`"%s-%d-%s"`, assetUUID, rev, variant))
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		w.Header().Set("X-Content-Type-Options", "nosniff")

		http.ServeContent(w, r, filepath.Base(relPath), modTime, f)
	})
}

func parseThumbRoute(rawPath string) (libUUID, assetUUID string, rev int64, variant string, ok bool) {
	rest := strings.TrimPrefix(rawPath, thumbURLPrefix)
	parts := strings.Split(rest, "/")
	if len(parts) != 4 {
		return "", "", 0, "", false
	}

	libUUID = parts[0]
	assetUUID = parts[1]
	if !isSafeHexUUID(libUUID) || !isSafeHexUUID(assetUUID) {
		return "", "", 0, "", false
	}

	parsedRev, err := strconv.ParseInt(parts[2], 10, 64)
	if err != nil || parsedRev <= 0 {
		return "", "", 0, "", false
	}

	variant = parts[3]
	if variant != "grid" && variant != "preview" {
		return "", "", 0, "", false
	}

	return libUUID, assetUUID, parsedRev, variant, true
}

func isSafeHexUUID(v string) bool {
	if len(v) < 2 || len(v) > 64 {
		return false
	}
	for i := range len(v) {
		c := v[i]
		isHex := (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F') || c == '-'
		if !isHex {
			return false
		}
	}
	return true
}

type thumbCandidate struct {
	path string
	mime string
}

func openCachedGridThumb(
	thumbsRoot *os.Root,
	thumbsDir string,
	candidates []thumbCandidate,
	logger *slog.Logger,
) (*os.File, fs.FileInfo, string, string, bool) {
	for _, cand := range candidates {
		rel, relErr := relativeWithinDir(thumbsDir, cand.path)
		if relErr != nil {
			continue
		}
		f, openErr := thumbsRoot.Open(rel)
		if openErr != nil {
			continue
		}
		info, statErr := f.Stat()
		if statErr != nil || info.IsDir() {
			if closeErr := f.Close(); closeErr != nil {
				logger.Warn("close invalid thumbnail candidate", "rel", rel, "err", closeErr)
			}
			continue
		}
		return f, info, rel, cand.mime, true
	}
	return nil, nil, "", "", false
}

func regenerateGridThumb(
	ctx context.Context,
	sess *library.Session,
	thumbsRoot *os.Root,
	candidates []thumbCandidate,
	assetUUID string,
	rev int64,
	logger *slog.Logger,
) (relPath string, contentType string, statusCode int, err error) {
	mutationSeq := sess.MediaMutationSeq()

	asset, err := sess.Store.Queries().GetAssetByUUID(ctx, assetUUID)
	if err != nil {
		if store.IsNotFound(err) {
			return "", "", http.StatusNotFound, err
		}
		return "", "", http.StatusInternalServerError, fmt.Errorf("lookup asset %s: %w", assetUUID, err)
	}
	if asset.Rev != rev || asset.Status != "online" {
		return "", "", http.StatusNotFound, errors.New("asset revision mismatch or offline")
	}

	if asset.Thumbhash != "" {
		if existingFile, _, existingRel, existingMime, found := openCachedGridThumb(thumbsRoot, sess.ThumbsDir, candidates, logger); found {
			if closeErr := existingFile.Close(); closeErr != nil {
				logger.Warn("close existing thumbnail file", "rel", existingRel, "err", closeErr)
			}
			return existingRel, existingMime, http.StatusOK, nil
		}
	}

	root, err := sess.Store.Queries().GetRoot(ctx, asset.RootID)
	if err != nil {
		if store.IsNotFound(err) {
			return "", "", http.StatusNotFound, err
		}
		return "", "", http.StatusInternalServerError, fmt.Errorf("lookup root %d: %w", asset.RootID, err)
	}
	if root.Status != "online" {
		return "", "", http.StatusNotFound, errors.New("root offline")
	}

	relNative := filepath.FromSlash(asset.RelPath)
	if !filepath.IsLocal(relNative) || relNative == "." {
		return "", "", http.StatusNotFound, errors.New("invalid relative path")
	}
	srcPath := filepath.Join(root.AbsPath, relNative)

	res, err := sess.EnsureGridThumb(ctx, library.ThumbRequest{
		RootID:              asset.RootID,
		AssetID:             asset.ID,
		SourcePath:          srcPath,
		UUID:                asset.Uuid,
		Rev:                 asset.Rev,
		Variant:             "grid",
		ExpectedMutationSeq: mutationSeq,
	})
	if err != nil {
		if errors.Is(err, library.ErrRootUnavailable) || errors.Is(err, context.Canceled) || errors.Is(err, os.ErrNotExist) {
			return "", "", http.StatusNotFound, err
		}
		return "", "", http.StatusInternalServerError, fmt.Errorf("regenerate thumb: %w", err)
	}

	rel, err := relativeWithinDir(sess.ThumbsDir, res.Path)
	if err != nil {
		return "", "", http.StatusNotFound, err
	}

	mime := "image/jpeg"
	if res.Format == media.FormatPNG {
		mime = "image/png"
	}
	return rel, mime, http.StatusOK, nil
}

func relativeWithinDir(baseDir, targetPath string) (string, error) {
	rel, err := filepath.Rel(filepath.Clean(baseDir), filepath.Clean(targetPath))
	if err != nil {
		return "", err
	}
	if rel == "." || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return "", fmt.Errorf("path %q escapes %q", targetPath, baseDir)
	}
	return rel, nil
}
