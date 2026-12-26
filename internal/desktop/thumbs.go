package desktop

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"folio/internal/library"
	"folio/internal/media"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	thumbURLPrefix        = "/thumbs/"
	thumbTouchInterval    = time.Hour
	thumbSmallBufMaxSize  = 64 << 10
	thumbLargeBufMaxSize  = 512 << 10
	thumbSingleWriteLimit = 16 << 20
	thumbReadConcurrency  = 8
)

type serialResponseWriter struct {
	rw  http.ResponseWriter
	ctx context.Context
	sem chan struct{}
}

func newSerialResponseWriter(rw http.ResponseWriter, ctx context.Context, sem chan struct{}) *serialResponseWriter {
	if ctx == nil {
		ctx = context.Background()
	}
	return &serialResponseWriter{
		rw:  rw,
		ctx: ctx,
		sem: sem,
	}
}

func (sw *serialResponseWriter) Unwrap() http.ResponseWriter {
	return sw.rw
}

func (sw *serialResponseWriter) Header() http.Header {
	return sw.rw.Header()
}

func (sw *serialResponseWriter) acquire() bool {
	if sw.ctx.Err() != nil {
		return false
	}
	if sw.sem == nil {
		return true
	}
	select {
	case sw.sem <- struct{}{}:
		if sw.ctx.Err() != nil {
			<-sw.sem
			return false
		}
		return true
	case <-sw.ctx.Done():
		return false
	}
}

func (sw *serialResponseWriter) release() {
	if sw.sem != nil {
		<-sw.sem
	}
}

func (sw *serialResponseWriter) WriteHeader(code int) {
	if !sw.acquire() {
		return
	}
	defer sw.release()
	sw.rw.WriteHeader(code)
}

func (sw *serialResponseWriter) Write(p []byte) (int, error) {
	if len(p) == 0 {
		return 0, nil
	}
	if !sw.acquire() {
		return len(p), nil
	}
	defer sw.release()
	return sw.rw.Write(p)
}

func (sw *serialResponseWriter) Flush() {
	if !sw.acquire() {
		return
	}
	defer sw.release()
	if flusher, ok := sw.rw.(http.Flusher); ok {
		flusher.Flush()
	}
}

func writeBufferedResponse(w http.ResponseWriter, code int, body []byte) {
	if sw, ok := w.(*serialResponseWriter); ok {
		if !sw.acquire() {
			return
		}
		defer sw.release()
		sw.rw.WriteHeader(code)
		if len(body) > 0 {
			_, _ = sw.rw.Write(body)
		}
		return
	}
	w.WriteHeader(code)
	if len(body) > 0 {
		_, _ = w.Write(body)
	}
}

var (
	thumbSmallBufPool = sync.Pool{
		New: func() any {
			b := make([]byte, thumbSmallBufMaxSize)
			return &b
		},
	}
	thumbLargeBufPool = sync.Pool{
		New: func() any {
			b := make([]byte, thumbLargeBufMaxSize)
			return &b
		},
	}
)

type thumbTouchFn func(sess *library.Session, relPath string, ts time.Time)

// NewAssetMiddleware constructs the Wails asset middleware routing /thumbs/ and /export-preview/ requests.
func NewAssetMiddleware(mgr *library.Manager, exportPreview *ExportPreviewService, logger *slog.Logger) application.Middleware {
	return func(next http.Handler) http.Handler {
		thumbH := NewThumbHandler(mgr, logger, next)
		previewH := newExportPreviewHandler(mgr, exportPreview, logger)
		writeSem := make(chan struct{}, 1)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			sw := newSerialResponseWriter(w, r.Context(), writeSem)
			if strings.HasPrefix(r.URL.Path, exportPreviewURLPrefix) {
				previewH.ServeHTTP(sw, r)
				return
			}
			thumbH.ServeHTTP(sw, r)
		})
	}
}

// NewRuntimeAssetMiddleware constructs the desktop Wails asset middleware backed by rt.
func NewRuntimeAssetMiddleware(rt *Runtime, logger *slog.Logger) application.Middleware {
	return func(next http.Handler) http.Handler {
		wrappedNext := wrapStaticAssetHeaders(next)
		thumbH := newThumbHandlerWithOptions(rt.Manager, logger, wrappedNext, rt.touchThumbAsync)
		previewH := newExportPreviewHandlerWithProvider(rt.Manager, rt.ExportPreview(), logger)
		writeSem := make(chan struct{}, 1)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			sw := newSerialResponseWriter(w, r.Context(), writeSem)
			if strings.HasPrefix(r.URL.Path, exportPreviewURLPrefix) {
				previewH.ServeHTTP(sw, r)
				return
			}
			thumbH.ServeHTTP(sw, r)
		})
	}
}

func wrapStaticAssetHeaders(next http.Handler) http.Handler {
	if next == nil {
		return nil
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		p := r.URL.Path
		if !strings.HasPrefix(p, "/wails/") {
			w.Header().Set("X-Content-Type-Options", "nosniff")
			if strings.HasPrefix(p, "/assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else if p == "/" || p == "" || p == "/index.html" {
				w.Header().Set("Cache-Control", "no-cache")
			}
		}
		next.ServeHTTP(w, r)
	})
}

// NewThumbHandler serves cached /thumbs/ grid and Lightbox preview images with range, ETag, and regeneration support.
func NewThumbHandler(mgr *library.Manager, logger *slog.Logger, next http.Handler) http.Handler {
	return newThumbHandlerWithOptions(func() *library.Manager { return mgr }, logger, next, nil)
}

func newThumbHandlerWithOptions(
	mgrProvider func() *library.Manager,
	logger *slog.Logger,
	next http.Handler,
	touchFn thumbTouchFn,
) http.Handler {
	if logger == nil {
		logger = slog.Default()
	}
	readSem := make(chan struct{}, thumbReadConcurrency)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, thumbURLPrefix) {
			if next != nil {
				next.ServeHTTP(w, r)
				return
			}
			http.NotFound(w, r)
			return
		}
		if r.Context().Err() != nil {
			return
		}

		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		libUUID, assetUUID, rev, variant, ok := parseThumbRoute(r.URL.Path)
		if !ok {
			http.NotFound(w, r)
			return
		}

		var mgr *library.Manager
		if mgrProvider != nil {
			mgr = mgrProvider()
		}
		if mgr == nil {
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
		jobReleased := false
		releaseJob := func() {
			if !jobReleased {
				jobReleased = true
				sess.ReleaseJob()
			}
		}
		defer releaseJob()

		revStr := strconv.FormatInt(rev, 10)
		baseRel := assetUUID[:2] + "/" + assetUUID + "_" + revStr + "_" + variant
		candidates := thumbCandidatesForVariant(baseRel, variant)

		readAcquired := false
		releaseReadSlot := func() {
			if readAcquired {
				readAcquired = false
				<-readSem
			}
		}
		defer releaseReadSlot()

		select {
		case readSem <- struct{}{}:
			if r.Context().Err() != nil {
				<-readSem
				releaseJob()
				return
			}
			readAcquired = true
		case <-r.Context().Done():
			releaseJob()
			return
		}

		f, stat, relPath, contentType, ok := openCachedThumb(sess, candidates)
		if !ok {
			releaseReadSlot()
			if retiring {
				releaseJob()
				http.NotFound(w, r)
				return
			}
			var statusCode int
			f, stat, relPath, contentType, statusCode, err = regenerateThumb(r.Context(), sess, candidates, assetUUID, rev, variant)
			if err != nil {
				releaseJob()
				if statusCode >= http.StatusInternalServerError {
					logger.Error("serve thumbnail failed", "asset_uuid", assetUUID, "rev", rev, "variant", variant, "err", err)
				}
				http.Error(w, http.StatusText(statusCode), statusCode)
				return
			}
		}
		closeThumbFile := func() {
			if f == nil {
				return
			}
			if closeErr := f.Close(); closeErr != nil {
				logger.Warn("close thumbnail file", "rel", relPath, "err", closeErr)
			}
			f = nil
		}
		defer closeThumbFile()

		modTime := stat.ModTime()
		etag := `"` + assetUUID + "-" + revStr + "-" + variant + `"`
		size := stat.Size()
		lastModified := modTime.UTC().Format(http.TimeFormat)

		if r.Header.Get("Range") == "" && size >= 0 && size <= thumbSingleWriteLimit {
			if etagMatchesIfNoneMatch(r.Header.Get("If-None-Match"), etag) {
				closeThumbFile()
				releaseReadSlot()
				// Release session job before writing to w (Wails WKURLSchemeTask hops synchronously to main thread).
				releaseJob()
				if r.Context().Err() != nil {
					return
				}
				w.Header().Set("ETag", etag)
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				w.Header().Set("X-Content-Type-Options", "nosniff")
				w.Header().Set("Last-Modified", lastModified)
				w.WriteHeader(http.StatusNotModified)
				return
			}

			if r.Method == http.MethodHead {
				closeThumbFile()
				releaseReadSlot()
				releaseJob()
				if r.Context().Err() != nil {
					return
				}
				w.Header().Set("Content-Type", contentType)
				w.Header().Set("ETag", etag)
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				w.Header().Set("X-Content-Type-Options", "nosniff")
				w.Header().Set("Last-Modified", lastModified)
				w.Header().Set("Accept-Ranges", "bytes")
				w.Header().Set("Content-Length", strconv.FormatInt(size, 10))
				w.WriteHeader(http.StatusOK)
				return
			}

			var bufPool *sync.Pool
			var bufPtr *[]byte
			var data []byte
			switch {
			case size <= thumbSmallBufMaxSize:
				bufPool = &thumbSmallBufPool
				bufPtr = bufPool.Get().(*[]byte)
				data = (*bufPtr)[:int(size)]
			case size <= thumbLargeBufMaxSize:
				bufPool = &thumbLargeBufPool
				bufPtr = bufPool.Get().(*[]byte)
				data = (*bufPtr)[:int(size)]
			default:
				data = make([]byte, int(size))
			}

			n, readErr := io.ReadFull(f, data)
			closeThumbFile()
			releaseReadSlot()
			if readErr != nil && !errors.Is(readErr, io.EOF) && !errors.Is(readErr, io.ErrUnexpectedEOF) {
				if bufPtr != nil {
					bufPool.Put(bufPtr)
				}
				releaseJob()
				logger.Error("read thumbnail file", "rel", relPath, "err", readErr)
				http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
				return
			}
			data = data[:n]

			now := time.Now()
			if now.Sub(modTime) >= thumbTouchInterval {
				if touchFn != nil {
					touchFn(sess, relPath, now)
				} else if err := sess.TouchThumbFile(relPath, now); err != nil {
					logger.Warn("touch thumbnail mtime failed", "rel", relPath, "err", err)
				} else {
					lastModified = now.UTC().Format(http.TimeFormat)
				}
			}

			// Release the session job before writing to w because Wails asset responses
			// hop synchronously to the main thread per w.Write() call.
			releaseJob()
			if r.Context().Err() != nil {
				if bufPtr != nil {
					bufPool.Put(bufPtr)
				}
				return
			}

			w.Header().Set("Content-Type", contentType)
			w.Header().Set("ETag", etag)
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Last-Modified", lastModified)
			w.Header().Set("Accept-Ranges", "bytes")
			w.Header().Set("Content-Length", strconv.Itoa(len(data)))
			writeBufferedResponse(w, http.StatusOK, data)
			if bufPtr != nil {
				bufPool.Put(bufPtr)
			}
			return
		}

		// Range requests or >16 MiB files use stdlib http.ServeContent.
		if r.Method == http.MethodGet {
			now := time.Now()
			if now.Sub(modTime) >= thumbTouchInterval {
				if touchFn != nil {
					touchFn(sess, relPath, now)
				} else if err := sess.TouchThumbFile(relPath, now); err != nil {
					logger.Warn("touch thumbnail mtime failed", "rel", relPath, "err", err)
				} else {
					modTime = now
				}
			}
		}
		releaseJob()
		if r.Context().Err() != nil {
			return
		}

		w.Header().Set("Content-Type", contentType)
		w.Header().Set("ETag", etag)
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		w.Header().Set("X-Content-Type-Options", "nosniff")

		http.ServeContent(w, r, path.Base(relPath), modTime, f)
	})
}

func etagMatchesIfNoneMatch(headerVal, etag string) bool {
	if headerVal == "" {
		return false
	}
	trimmed := strings.TrimSpace(headerVal)
	if trimmed == "*" {
		return true
	}
	if trimmed == etag {
		return true
	}
	for trimmed != "" {
		var part string
		part, trimmed, _ = strings.Cut(trimmed, ",")
		cand := strings.TrimSpace(part)
		cand = strings.TrimPrefix(cand, "W/")
		if cand == etag || cand == "*" {
			return true
		}
	}
	return false
}

func parseThumbRoute(rawPath string) (libUUID, assetUUID string, rev int64, variant string, ok bool) {
	rest, hasPrefix := strings.CutPrefix(rawPath, thumbURLPrefix)
	if !hasPrefix {
		return "", "", 0, "", false
	}

	var afterLib, afterAsset, revStr string
	var found bool
	libUUID, afterLib, found = strings.Cut(rest, "/")
	if !found {
		return "", "", 0, "", false
	}
	assetUUID, afterAsset, found = strings.Cut(afterLib, "/")
	if !found {
		return "", "", 0, "", false
	}
	revStr, variant, found = strings.Cut(afterAsset, "/")
	if !found || strings.ContainsRune(variant, '/') {
		return "", "", 0, "", false
	}

	if !isSafeHexUUID(libUUID) || !isSafeHexUUID(assetUUID) {
		return "", "", 0, "", false
	}

	parsedRev, err := strconv.ParseInt(revStr, 10, 64)
	if err != nil || parsedRev <= 0 {
		return "", "", 0, "", false
	}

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
	rel  string
	mime string
}

func thumbCandidatesForVariant(baseRel, variant string) []thumbCandidate {
	if variant == "preview" {
		return []thumbCandidate{
			{rel: baseRel + ".jpg", mime: "image/jpeg"},
			{rel: baseRel + ".png", mime: "image/png"},
			{rel: baseRel + ".webp", mime: "image/webp"},
		}
	}
	return []thumbCandidate{
		{rel: baseRel + ".jpg", mime: "image/jpeg"},
		{rel: baseRel + ".png", mime: "image/png"},
	}
}

func openCachedThumb(
	sess *library.Session,
	candidates []thumbCandidate,
) (*os.File, fs.FileInfo, string, string, bool) {
	for _, cand := range candidates {
		f, info, err := sess.OpenThumbFile(cand.rel)
		if err != nil {
			continue
		}
		return f, info, cand.rel, cand.mime, true
	}
	return nil, nil, "", "", false
}

func regenerateThumb(
	ctx context.Context,
	sess *library.Session,
	_ []thumbCandidate,
	assetUUID string,
	rev int64,
	variant string,
) (file *os.File, info fs.FileInfo, relPath string, contentType string, statusCode int, err error) {
	mutationSeq := sess.MediaMutationSeq()

	src, err := sess.ResolveThumbSource(ctx, assetUUID, rev)
	if err != nil {
		if errors.Is(err, library.ErrAssetNotFound) || errors.Is(err, library.ErrRootUnavailable) {
			return nil, nil, "", "", http.StatusNotFound, err
		}
		return nil, nil, "", "", http.StatusInternalServerError, err
	}

	var res media.ThumbResult
	if variant == "preview" {
		res, err = sess.EnsureLightboxPreview(ctx, library.ThumbRequest{
			RootID:              src.RootID,
			AssetID:             src.AssetID,
			SourcePath:          src.SourcePath,
			UUID:                src.UUID,
			Rev:                 src.Rev,
			Format:              src.Format,
			SizeBytes:           src.SizeBytes,
			Width:               src.Width,
			Height:              src.Height,
			Orientation:         src.Orientation,
			ColorSpace:          src.ColorSpace,
			ExpectedMutationSeq: mutationSeq,
		})
	} else {
		res, err = sess.EnsureGridThumb(ctx, library.ThumbRequest{
			RootID:              src.RootID,
			AssetID:             src.AssetID,
			SourcePath:          src.SourcePath,
			UUID:                src.UUID,
			Rev:                 src.Rev,
			ExpectedMutationSeq: mutationSeq,
		})
	}
	if err != nil {
		if errors.Is(err, library.ErrRootUnavailable) || errors.Is(err, context.Canceled) || errors.Is(err, os.ErrNotExist) {
			return nil, nil, "", "", http.StatusNotFound, err
		}
		return nil, nil, "", "", http.StatusInternalServerError, fmt.Errorf("regenerate thumb: %w", err)
	}

	rel, err := relativeWithinDir(sess.ThumbsDir, res.Path)
	if err != nil {
		return nil, nil, "", "", http.StatusNotFound, err
	}
	relSlash := filepath.ToSlash(rel)

	f, stat, openErr := sess.OpenThumbFile(relSlash)
	if openErr != nil && errors.Is(openErr, os.ErrNotExist) {
		if refErr := sess.RefreshThumbsRoot(); refErr == nil {
			f, stat, openErr = sess.OpenThumbFile(relSlash)
		}
	}
	if openErr != nil {
		if errors.Is(openErr, os.ErrNotExist) {
			return nil, nil, "", "", http.StatusNotFound, openErr
		}
		return nil, nil, "", "", http.StatusInternalServerError, fmt.Errorf("open thumbnail: %w", openErr)
	}

	mime := "image/jpeg"
	switch res.Format {
	case media.FormatPNG:
		mime = "image/png"
	case media.FormatWebP:
		mime = "image/webp"
	}
	return f, stat, relSlash, mime, http.StatusOK, nil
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
