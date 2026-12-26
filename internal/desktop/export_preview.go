package desktop

import (
	"bytes"
	"container/list"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"folio/internal/export"
	"folio/internal/library"
	"folio/internal/media"

	"golang.org/x/sync/singleflight"
)

const (
	exportPreviewURLPrefix      = "/export-preview/"
	exportPreviewMaxEdge        = 1280
	exportPreviewLogoMax        = 2048
	exportPreviewBaseCap        = 2
	exportPreviewLogoCap        = 2
	exportPreviewOutCap         = 6
	exportPreviewIdleEvictDelay = 30 * time.Second
	logoThumbMaxEdge            = 96
)

type exportBaseKey struct {
	libUUID    string
	assetUUID  string
	rev        int64
	decodeEdge int
}

type exportRenderKey struct {
	libUUID         string
	assetUUID       string
	rev             int64
	exifFingerprint string
	query           string
}

type renderedPreviewEntry struct {
	data        []byte
	contentType string
	outW        int
	outH        int
}

type logoCacheEntry struct {
	dto  WatermarkLogoDTO
	img  *image.NRGBA
	path string
}

type lruCache[K comparable, V any] struct {
	cap   int
	items map[K]*list.Element
	order *list.List
}

type lruEntry[K comparable, V any] struct {
	key K
	val V
}

func newLRUCache[K comparable, V any](capacity int) *lruCache[K, V] {
	return &lruCache[K, V]{
		cap:   max(1, capacity),
		items: make(map[K]*list.Element, capacity),
		order: list.New(),
	}
}

func (c *lruCache[K, V]) get(key K) (V, bool) {
	if el, ok := c.items[key]; ok {
		c.order.MoveToFront(el)
		return el.Value.(lruEntry[K, V]).val, true
	}
	var zero V
	return zero, false
}

func (c *lruCache[K, V]) put(key K, val V) {
	if el, ok := c.items[key]; ok {
		el.Value = lruEntry[K, V]{key: key, val: val}
		c.order.MoveToFront(el)
		return
	}
	if c.order.Len() >= c.cap {
		oldest := c.order.Back()
		if oldest != nil {
			c.order.Remove(oldest)
			delete(c.items, oldest.Value.(lruEntry[K, V]).key)
		}
	}
	el := c.order.PushFront(lruEntry[K, V]{key: key, val: val})
	c.items[key] = el
}

type ExportPreviewService struct {
	mu        sync.Mutex
	bases     *lruCache[exportBaseKey, media.DecodedImage]
	logos     *lruCache[string, logoCacheEntry]
	rendered  *lruCache[exportRenderKey, renderedPreviewEntry]
	idleTimer *time.Timer
	onIdle    func()
	closed    bool
	baseGroup singleflight.Group
}

func (s *ExportPreviewService) touchIdleTimerLocked() {
	if s.closed {
		return
	}
	if s.idleTimer == nil {
		s.idleTimer = time.AfterFunc(exportPreviewIdleEvictDelay, s.EvictIdle)
		return
	}
	s.idleTimer.Reset(exportPreviewIdleEvictDelay)
}

func (s *ExportPreviewService) clearTransientLocked(libUUID string) {
	for el := s.bases.order.Front(); el != nil; {
		next := el.Next()
		ent := el.Value.(lruEntry[exportBaseKey, media.DecodedImage])
		if libUUID == "" || ent.key.libUUID == libUUID {
			s.bases.order.Remove(el)
			delete(s.bases.items, ent.key)
		}
		el = next
	}
	for el := s.rendered.order.Front(); el != nil; {
		next := el.Next()
		ent := el.Value.(lruEntry[exportRenderKey, renderedPreviewEntry])
		if libUUID == "" || ent.key.libUUID == libUUID {
			s.rendered.order.Remove(el)
			delete(s.rendered.items, ent.key)
		}
		el = next
	}
}

// EvictIdle drops cached base images, rendered previews, and decoded logo pixel buffers
// while preserving logo metadata so active watermark IDs re-decode lazily on demand.
func (s *ExportPreviewService) EvictIdle() {
	if s == nil {
		return
	}
	s.mu.Lock()
	closed := s.closed
	onIdle := s.onIdle
	s.clearTransientLocked("")
	for el := s.logos.order.Front(); el != nil; el = el.Next() {
		ent := el.Value.(lruEntry[string, logoCacheEntry])
		if ent.val.img != nil {
			ent.val.img = nil
			el.Value = ent
		}
	}
	s.mu.Unlock()
	if !closed && onIdle != nil {
		onIdle()
	}
}

func (s *ExportPreviewService) Close() {
	if s == nil {
		return
	}
	s.mu.Lock()
	s.closed = true
	if s.idleTimer != nil {
		s.idleTimer.Stop()
		s.idleTimer = nil
	}
	s.clearTransientLocked("")
	for el := s.logos.order.Front(); el != nil; {
		next := el.Next()
		ent := el.Value.(lruEntry[string, logoCacheEntry])
		s.logos.order.Remove(el)
		delete(s.logos.items, ent.key)
		el = next
	}
	s.mu.Unlock()
}

func (s *ExportPreviewService) ClearLibrary(libUUID string) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.clearTransientLocked(libUUID)
}

func newExportPreviewService() *ExportPreviewService {
	return newExportPreviewServiceWithOnIdle(nil)
}

func newExportPreviewServiceWithOnIdle(onIdle func()) *ExportPreviewService {
	return &ExportPreviewService{
		bases:    newLRUCache[exportBaseKey, media.DecodedImage](exportPreviewBaseCap),
		logos:    newLRUCache[string, logoCacheEntry](exportPreviewLogoCap),
		rendered: newLRUCache[exportRenderKey, renderedPreviewEntry](exportPreviewOutCap),
		onIdle:   onIdle,
	}
}

// RegisterLogo validates a PNG watermark logo, decodes it to sRGB, caches it under
// an opaque logoId, and returns metadata + a small data URL thumbnail for the UI.
func (s *ExportPreviewService) RegisterLogo(ctx context.Context, backend media.Backend, rawPath string) (*WatermarkLogoDTO, error) {
	clean := filepath.Clean(strings.TrimSpace(rawPath))
	if clean == "" || !filepath.IsAbs(clean) {
		return nil, fmt.Errorf("%w: choose a PNG watermark logo file", export.ErrInvalidWatermarkLogo)
	}
	if !strings.EqualFold(filepath.Ext(clean), ".png") {
		return nil, fmt.Errorf("%w: watermark logo must be a PNG image", export.ErrInvalidWatermarkLogo)
	}
	info, err := os.Stat(clean)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", export.ErrInvalidWatermarkLogo, err)
	}
	if info.IsDir() {
		return nil, fmt.Errorf("%w: selected logo path is a directory", export.ErrInvalidWatermarkLogo)
	}

	sum := sha256.Sum256([]byte(fmt.Sprintf("%s|%d|%d", clean, info.Size(), info.ModTime().UnixNano())))
	logoID := hex.EncodeToString(sum[:12])

	s.mu.Lock()
	if cached, ok := s.logos.get(logoID); ok {
		dto := cached.dto
		s.mu.Unlock()
		return &dto, nil
	}
	s.mu.Unlock()

	if backend == nil {
		backend = media.NewBackend()
	}
	img, err := export.DecodeWatermarkLogo(ctx, backend, clean, exportPreviewLogoMax)
	if err != nil {
		return nil, err
	}

	thumbDataURL, err := encodeLogoThumbDataURL(img)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", export.ErrInvalidWatermarkLogo, err)
	}

	b := img.Bounds()
	dto := WatermarkLogoDTO{
		LogoID:         logoID,
		Path:           clean,
		Filename:       filepath.Base(clean),
		Width:          b.Dx(),
		Height:         b.Dy(),
		PreviewDataURL: thumbDataURL,
	}

	s.mu.Lock()
	s.logos.put(logoID, logoCacheEntry{
		dto:  dto,
		img:  img,
		path: clean,
	})
	s.touchIdleTimerLocked()
	s.mu.Unlock()

	return &dto, nil
}

func (s *ExportPreviewService) setLogoImage(logoID string, img *image.NRGBA) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if el, ok := s.logos.items[logoID]; ok {
		ent := el.Value.(lruEntry[string, logoCacheEntry])
		ent.val.img = img
		el.Value = ent
		s.logos.order.MoveToFront(el)
	}
}

func (s *ExportPreviewService) getLogo(logoID string) (*image.NRGBA, string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	entry, ok := s.logos.get(logoID)
	if !ok {
		return nil, "", false
	}
	return entry.img, entry.path, true
}

func (s *ExportPreviewService) getRendered(key exportRenderKey) (renderedPreviewEntry, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.rendered.get(key)
}

func (s *ExportPreviewService) putRendered(key exportRenderKey, val renderedPreviewEntry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.rendered.put(key, val)
}

func (s *ExportPreviewService) getBase(key exportBaseKey) (media.DecodedImage, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.bases.get(key)
}

func (s *ExportPreviewService) putBase(key exportBaseKey, val media.DecodedImage) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.bases.put(key, val)
}

func encodeLogoThumbDataURL(img *image.NRGBA) (string, error) {
	b := img.Bounds()
	w := b.Dx()
	h := b.Dy()
	target := img
	if max(w, h) > logoThumbMaxEdge {
		var tw, th int
		if w >= h {
			tw = logoThumbMaxEdge
			th = max(1, (h*logoThumbMaxEdge)/w)
		} else {
			th = logoThumbMaxEdge
			tw = max(1, (w*logoThumbMaxEdge)/h)
		}
		if scaled := export.ScaleNRGBA(img, tw, th); scaled != nil {
			target = scaled
		}
	}
	var buf bytes.Buffer
	enc := png.Encoder{CompressionLevel: png.BestSpeed}
	if err := enc.Encode(&buf, target); err != nil {
		return "", err
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes()), nil
}

func newExportPreviewHandler(mgr *library.Manager, svc *ExportPreviewService, logger *slog.Logger) http.Handler {
	return newExportPreviewHandlerWithProvider(func() *library.Manager { return mgr }, svc, logger)
}

func newExportPreviewHandlerWithProvider(mgrProvider func() *library.Manager, svc *ExportPreviewService, logger *slog.Logger) http.Handler {
	if logger == nil {
		logger = slog.Default()
	}
	if svc == nil {
		svc = newExportPreviewService()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}

		libUUID, assetUUID, rev, ok := parseExportPreviewRoute(r.URL.Path)
		if !ok {
			http.NotFound(w, r)
			return
		}

		reqParams, err := parseExportPreviewQuery(r.URL.Query())
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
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

		if retiring {
			releaseJob()
			http.NotFound(w, r)
			return
		}

		src, err := sess.ResolveExportPreviewSource(r.Context(), assetUUID, rev)
		if err != nil {
			releaseJob()
			if errors.Is(err, library.ErrAssetNotFound) || errors.Is(err, library.ErrRootUnavailable) {
				http.NotFound(w, r)
				return
			}
			logger.Error("resolve export preview source failed", "asset_uuid", assetUUID, "err", err)
			http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
			return
		}

		var logoImg *image.NRGBA
		if reqParams.wm.Mode == export.WatermarkLogo {
			var logoPath string
			var logoFound bool
			logoImg, logoPath, logoFound = svc.getLogo(reqParams.logoID)
			if !logoFound {
				releaseJob()
				http.Error(w, "watermark logo is not registered", http.StatusBadRequest)
				return
			}
			reqParams.wm.LogoPath = logoPath
		}

		renderKey := exportRenderKey{
			libUUID:         libUUID,
			assetUUID:       assetUUID,
			rev:             rev,
			exifFingerprint: src.ExifFingerprint,
			query:           r.URL.RawQuery,
		}

		var entry renderedPreviewEntry
		if cached, hit := svc.getRendered(renderKey); hit {
			svc.mu.Lock()
			svc.touchIdleTimerLocked()
			svc.mu.Unlock()
			entry = cached
		} else {
			decodeEdge := exportPreviewMaxEdge
			if reqParams.scalePercent < 100 && src.Width > 0 && src.Height > 0 {
				if scaledMax := export.ComputeDecodeMaxEdge(src.Width, src.Height, reqParams.scalePercent); scaledMax > 0 && scaledMax < decodeEdge {
					decodeEdge = scaledMax
				}
			}
			baseKey := exportBaseKey{
				libUUID:    libUUID,
				assetUUID:  assetUUID,
				rev:        rev,
				decodeEdge: decodeEdge,
			}
			baseDecoded, baseHit := svc.getBase(baseKey)
			if !baseHit {
				flightKey := libUUID + "/" + assetUUID + "/" + strconv.FormatInt(rev, 10) + "/" + strconv.Itoa(decodeEdge)
				ch := svc.baseGroup.DoChan(flightKey, func() (any, error) {
					if cached, hit := svc.getBase(baseKey); hit {
						return cached, nil
					}
					sfRetiring, sfErr := sess.AcquireThumbServeJob()
					if sfErr != nil || sfRetiring {
						if sfErr == nil {
							sess.ReleaseJob()
						}
						return media.DecodedImage{}, library.ErrRootUnavailable
					}
					defer sess.ReleaseJob()

					bgCtx, cancel := context.WithTimeout(sess.ShutdownContext(), 30*time.Second)
					defer cancel()
					dec, decErr := loadPreviewBaseImage(bgCtx, sess, src.ThumbSource, decodeEdge)
					if decErr != nil {
						return media.DecodedImage{}, decErr
					}
					svc.putBase(baseKey, dec)
					return dec, nil
				})
				var res singleflight.Result
				select {
				case res = <-ch:
				case <-r.Context().Done():
					releaseJob()
					http.NotFound(w, r)
					return
				}
				if res.Err != nil {
					releaseJob()
					if errors.Is(res.Err, context.Canceled) || errors.Is(res.Err, library.ErrRootUnavailable) || errors.Is(res.Err, os.ErrNotExist) {
						http.NotFound(w, r)
						return
					}
					logger.Error("decode export preview base failed", "asset_uuid", assetUUID, "err", res.Err)
					http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
					return
				}
				baseDecoded = res.Val.(media.DecodedImage)
			}

			if reqParams.wm.Mode == export.WatermarkLogo && logoImg == nil {
				redecoded, logoErr := export.DecodeWatermarkLogo(r.Context(), sess.Backend(), reqParams.wm.LogoPath, exportPreviewLogoMax)
				if logoErr != nil {
					releaseJob()
					if errors.Is(logoErr, context.Canceled) {
						http.NotFound(w, r)
						return
					}
					http.Error(w, "watermark logo unavailable", http.StatusBadRequest)
					return
				}
				logoImg = redecoded
				svc.setLogoImage(reqParams.logoID, logoImg)
			}

			composited, compErr := export.Composite(r.Context(), export.CompositeInput{
				Decoded: baseDecoded,
				Item: export.Item{
					AssetID: src.AssetID,
					UUID:    src.UUID,
					Title:   src.Title,
					Exif:    src.Exif,
				},
				Options: export.Options{
					ScalePercent: reqParams.scalePercent,
					Watermark:    reqParams.wm,
					Frame:        reqParams.frame,
				},
				Logo:    logoImg,
				InPlace: false,
			})
			if compErr != nil {
				releaseJob()
				if errors.Is(compErr, context.Canceled) {
					http.NotFound(w, r)
					return
				}
				logger.Error("composite export preview failed", "asset_uuid", assetUUID, "err", compErr)
				http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
				return
			}

			encodedBytes, contentType, encErr := encodeFastPreviewImage(composited)
			if encErr != nil {
				releaseJob()
				logger.Error("encode export preview failed", "asset_uuid", assetUUID, "err", encErr)
				http.Error(w, http.StatusText(http.StatusInternalServerError), http.StatusInternalServerError)
				return
			}

			outW, outH := export.ComputeOutputDimensions(src.Width, src.Height, reqParams.scalePercent, reqParams.frame)
			if outW <= 0 || outH <= 0 {
				b := composited.Image.Bounds()
				outW, outH = b.Dx(), b.Dy()
			}

			entry = renderedPreviewEntry{
				data:        encodedBytes,
				contentType: contentType,
				outW:        outW,
				outH:        outH,
			}
			svc.putRendered(renderKey, entry)
			svc.mu.Lock()
			svc.touchIdleTimerLocked()
			svc.mu.Unlock()
		}

		// Release the session job before writing to w because Wails asset responses
		// hop synchronously to the main thread, which may be blocked in Shutdown.
		releaseJob()
		if r.Context().Err() != nil {
			return
		}

		w.Header().Set("Content-Type", entry.contentType)
		w.Header().Set("X-Folio-Export-Width", strconv.Itoa(entry.outW))
		w.Header().Set("X-Folio-Export-Height", strconv.Itoa(entry.outH))
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Length", strconv.Itoa(len(entry.data)))
		var body []byte
		if r.Method != http.MethodHead {
			body = entry.data
		}
		writeBufferedResponse(w, http.StatusOK, body)
	})
}

func loadPreviewBaseImage(ctx context.Context, sess *library.Session, src library.ThumbSource, maxEdge int) (media.DecodedImage, error) {
	backend := sess.Backend()
	if backend == nil {
		backend = media.NewBackend()
	}

	revStr := strconv.FormatInt(src.Rev, 10)
	baseRel := src.UUID[:2] + "/" + src.UUID + "_" + revStr + "_preview"
	candidates := thumbCandidatesForVariant(baseRel, "preview")
	for _, cand := range candidates {
		f, _, err := sess.OpenThumbFile(cand.rel)
		if err == nil {
			_ = f.Close()
			thumbPath := filepath.Join(sess.ThumbsDir, filepath.FromSlash(cand.rel))
			if decoded, decErr := backend.Decode(ctx, thumbPath, media.DecodeOptions{MaxEdge: maxEdge}); decErr == nil && decoded.Image != nil {
				return decoded, nil
			}
		}
	}

	return backend.Decode(ctx, src.SourcePath, media.DecodeOptions{MaxEdge: maxEdge})
}

func encodeFastPreviewImage(res export.CompositeResult) ([]byte, string, error) {
	var buf bytes.Buffer
	if res.HasAlpha {
		enc := png.Encoder{CompressionLevel: png.BestSpeed}
		if err := enc.Encode(&buf, res.Image); err != nil {
			return nil, "", err
		}
		return buf.Bytes(), "image/png", nil
	}
	// image/jpeg fast-paths *image.RGBA; opaque NRGBA shares identical Pix bytes without copying.
	rgba := &image.RGBA{
		Pix:    res.Image.Pix,
		Stride: res.Image.Stride,
		Rect:   res.Image.Rect,
	}
	if err := jpeg.Encode(&buf, rgba, &jpeg.Options{Quality: 85}); err != nil {
		return nil, "", err
	}
	return buf.Bytes(), "image/jpeg", nil
}

func parseExportPreviewRoute(rawPath string) (libUUID, assetUUID string, rev int64, ok bool) {
	rest, hasPrefix := strings.CutPrefix(rawPath, exportPreviewURLPrefix)
	if !hasPrefix {
		return "", "", 0, false
	}
	var afterLib, afterAsset string
	var found bool
	libUUID, afterLib, found = strings.Cut(rest, "/")
	if !found {
		return "", "", 0, false
	}
	assetUUID, afterAsset, found = strings.Cut(afterLib, "/")
	if !found || strings.ContainsRune(afterAsset, '/') {
		return "", "", 0, false
	}
	if !isSafeHexUUID(libUUID) || !isSafeHexUUID(assetUUID) {
		return "", "", 0, false
	}
	parsedRev, err := strconv.ParseInt(afterAsset, 10, 64)
	if err != nil || parsedRev <= 0 {
		return "", "", 0, false
	}
	return libUUID, assetUUID, parsedRev, true
}

type parsedExportPreviewQuery struct {
	scalePercent int
	logoID       string
	wm           export.WatermarkOptions
	frame        export.FrameOptions
}

func parseExportPreviewQuery(q url.Values) (parsedExportPreviewQuery, error) {
	out := parsedExportPreviewQuery{scalePercent: 100}
	if rawScale := strings.TrimSpace(q.Get("scale")); rawScale != "" {
		v, err := strconv.Atoi(rawScale)
		if err != nil || v < 10 || v > 100 {
			return out, errors.New("invalid scale")
		}
		out.scalePercent = v
	}

	wm := export.WatermarkOptions{
		Mode:   export.WatermarkMode(q.Get("wmMode")),
		Text:   q.Get("wmText"),
		Font:   export.WatermarkFont(q.Get("wmFont")),
		Color:  export.WatermarkColor(q.Get("wmColor")),
		Shadow: q.Get("wmShadow") == "1" || strings.EqualFold(q.Get("wmShadow"), "true"),
		Anchor: export.WatermarkAnchor(q.Get("wmAnchor")),
	}
	out.logoID = strings.TrimSpace(q.Get("wmLogoId"))
	if rawSize := strings.TrimSpace(q.Get("wmSize")); rawSize != "" {
		v, err := strconv.ParseFloat(rawSize, 64)
		if err != nil {
			return out, errors.New("invalid wmSize")
		}
		wm.SizePercent = v
	}
	if rawMargin := strings.TrimSpace(q.Get("wmMargin")); rawMargin != "" {
		v, err := strconv.ParseFloat(rawMargin, 64)
		if err != nil {
			return out, errors.New("invalid wmMargin")
		}
		wm.MarginPercent = v
	}
	if rawOpacity := strings.TrimSpace(q.Get("wmOpacity")); rawOpacity != "" {
		v, err := strconv.Atoi(rawOpacity)
		if err != nil {
			return out, errors.New("invalid wmOpacity")
		}
		wm.Opacity = v
	}

	fields := export.DefaultFrameFields()
	if q.Has("frameFields") {
		rawFields := strings.TrimSpace(q.Get("frameFields"))
		fields = export.FrameFields{}
		if rawFields != "" {
			for _, f := range strings.Split(rawFields, ",") {
				switch strings.ToLower(strings.TrimSpace(f)) {
				case "camera":
					fields.Camera = true
				case "lens":
					fields.Lens = true
				case "settings":
					fields.Settings = true
				case "date":
					fields.Date = true
				case "title":
					fields.Title = true
				}
			}
		}
	}

	frame := export.FrameOptions{
		Template: export.FrameTemplate(q.Get("frame")),
		Tone:     export.FrameTone(q.Get("frameTone")),
		Fields:   fields,
	}

	normWM, normFrame, err := export.ValidateCompositeOptions(wm, frame, false)
	if err != nil {
		return out, err
	}
	if normWM.Mode == export.WatermarkLogo && out.logoID == "" {
		return out, errors.New("missing wmLogoId")
	}

	out.wm = normWM
	out.frame = normFrame
	return out, nil
}
