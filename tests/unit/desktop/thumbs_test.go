package desktop_test

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"folio/internal/desktop"
	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store"
	"folio/tests/testkit"
)

type stubBlockingThumbBackend struct {
	started  chan struct{}
	once     sync.Once
	canceled bool
	mu       sync.Mutex
}

func (b *stubBlockingThumbBackend) SupportedFormats() []media.Format {
	return []media.Format{media.FormatJPEG, media.FormatPNG}
}

func (b *stubBlockingThumbBackend) ReadMetadata(_ context.Context, _ string) (media.Metadata, error) {
	return media.Metadata{Width: 120, Height: 80, Orientation: 1}, nil
}

func (b *stubBlockingThumbBackend) Decode(ctx context.Context, _ string, _ media.DecodeOptions) (media.DecodedImage, error) {
	b.once.Do(func() { close(b.started) })
	<-ctx.Done()
	b.mu.Lock()
	b.canceled = true
	b.mu.Unlock()
	return media.DecodedImage{}, ctx.Err()
}

func (b *stubBlockingThumbBackend) Encode(img image.Image, _ media.EncodeOptions) ([]byte, error) {
	return encodePNGBytes(img)
}

func TestThumbMiddlewareRoutesCacheHeadersAndRegeneration(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if _, err := sess.AddRoot(ctx, rootDir, "Photos"); err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "opaque.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "alpha.png"), true)

	backend := media.NewBackend()
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}

	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 2 {
		t.Fatalf("ListAssets: got %d err=%v", len(assets), err)
	}

	cache := media.NewThumbCache(sess.ThumbsDir)
	uuidByName := make(map[string]string, len(assets))
	for _, a := range assets {
		uuidByName[a.Filename] = a.Uuid
		src := filepath.Join(rootDir, a.Filename)
		if _, err := cache.GenerateGridThumb(ctx, backend, src, a.Uuid, a.Rev); err != nil {
			t.Fatalf("GenerateGridThumb %s: %v", a.Filename, err)
		}
	}

	nextCalled := false
	next := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		nextCalled = true
		w.WriteHeader(http.StatusTeapot)
	})
	handler := desktop.NewThumbHandler(mgr, nil, next)

	// 1. Non-/thumbs/ route passes through to next handler.
	reqOther := httptest.NewRequest(http.MethodGet, "/index.html", nil)
	recOther := httptest.NewRecorder()
	handler.ServeHTTP(recOther, reqOther)
	if !nextCalled || recOther.Code != http.StatusTeapot {
		t.Fatalf("expected fallthrough to next handler, called=%v code=%d", nextCalled, recOther.Code)
	}

	// 2. Traversal, unknown library, bad method, and bad variant are rejected safely.
	badPaths := []string{
		"/thumbs/../etc/passwd/1/grid",
		"/thumbs/" + sess.Meta.UUID + "/bad..uuid/1/grid",
		"/thumbs/00000000-0000-0000-0000-000000000000/" + uuidByName["opaque.png"] + "/1/grid",
		"/thumbs/" + sess.Meta.UUID + "/" + uuidByName["opaque.png"] + "/0/grid",
		"/thumbs/" + sess.Meta.UUID + "/" + uuidByName["opaque.png"] + "/1/original",
	}
	for _, p := range badPaths {
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, p, nil))
		if rec.Code != http.StatusNotFound {
			t.Fatalf("expected 404 for %q, got %d", p, rec.Code)
		}
	}

	recPost := httptest.NewRecorder()
	handler.ServeHTTP(recPost, httptest.NewRequest(http.MethodPost, "/thumbs/"+sess.Meta.UUID+"/"+uuidByName["opaque.png"]+"/1/grid", nil))
	if recPost.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 on POST, got %d", recPost.Code)
	}

	// 3. Cached JPEG and PNG stream with proper Content-Type, ETag, 304, and Range support.
	opaqueURL := "/thumbs/" + sess.Meta.UUID + "/" + uuidByName["opaque.png"] + "/1/grid"
	recJpg := httptest.NewRecorder()
	handler.ServeHTTP(recJpg, httptest.NewRequest(http.MethodGet, opaqueURL, nil))
	if recJpg.Code != http.StatusOK {
		t.Fatalf("expected 200 for opaque.png thumb, got %d", recJpg.Code)
	}
	if ct := recJpg.Header().Get("Content-Type"); ct != "image/jpeg" {
		t.Fatalf("expected image/jpeg, got %q", ct)
	}
	etag := recJpg.Header().Get("ETag")
	if etag == "" || !strings.Contains(recJpg.Header().Get("Cache-Control"), "immutable") {
		t.Fatalf("missing ETag or immutable cache header: etag=%q cc=%q", etag, recJpg.Header().Get("Cache-Control"))
	}

	reqNotMod := httptest.NewRequest(http.MethodGet, opaqueURL, nil)
	reqNotMod.Header.Set("If-None-Match", etag)
	recNotMod := httptest.NewRecorder()
	handler.ServeHTTP(recNotMod, reqNotMod)
	if recNotMod.Code != http.StatusNotModified {
		t.Fatalf("expected 304 for matching ETag, got %d", recNotMod.Code)
	}

	reqRange := httptest.NewRequest(http.MethodGet, opaqueURL, nil)
	reqRange.Header.Set("Range", "bytes=0-15")
	recRange := httptest.NewRecorder()
	handler.ServeHTTP(recRange, reqRange)
	if recRange.Code != http.StatusPartialContent || recRange.Body.Len() != 16 {
		t.Fatalf("expected 206 Partial Content with 16 bytes, got %d len=%d", recRange.Code, recRange.Body.Len())
	}

	alphaURL := "/thumbs/" + sess.Meta.UUID + "/" + uuidByName["alpha.png"] + "/1/grid"
	recPng := httptest.NewRecorder()
	handler.ServeHTTP(recPng, httptest.NewRequest(http.MethodGet, alphaURL, nil))
	if recPng.Code != http.StatusOK || recPng.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("expected 200 image/png for transparent source, got %d ct=%q", recPng.Code, recPng.Header().Get("Content-Type"))
	}

	// 4. Purging cache regenerates missing grid thumbnail on demand and populates blank thumbhash.
	if _, err := sess.Store.DB().ExecContext(ctx, `UPDATE assets SET thumbhash = '' WHERE uuid = ?`, uuidByName["opaque.png"]); err != nil {
		t.Fatalf("clear thumbhash: %v", err)
	}
	if err := cache.Purge(); err != nil {
		t.Fatalf("Purge: %v", err)
	}

	recRegen := httptest.NewRecorder()
	handler.ServeHTTP(recRegen, httptest.NewRequest(http.MethodGet, opaqueURL, nil))
	if recRegen.Code != http.StatusOK || recRegen.Body.Len() == 0 {
		t.Fatalf("expected on-demand regeneration 200, got %d len=%d", recRegen.Code, recRegen.Body.Len())
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}
	refreshed, err := sess.Store.Queries().GetAssetByUUID(ctx, uuidByName["opaque.png"])
	if err != nil || refreshed.Thumbhash == "" {
		t.Fatalf("expected thumbhash repopulated after on-demand regeneration, err=%v thumbhash=%q", err, refreshed.Thumbhash)
	}
}

func TestThumbMiddlewareCanceledByRemoveRootLeavesNoOrphanThumb(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	backend := &stubBlockingThumbBackend{started: make(chan struct{})}
	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	root, err := sess.AddRoot(ctx, rootDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "sample.png"), false)

	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 1 {
		t.Fatalf("ListAssets: got %d err=%v", len(assets), err)
	}

	handler := desktop.NewThumbHandler(mgr, nil, nil)

	rec := httptest.NewRecorder()
	httpDone := make(chan struct{})
	go func() {
		defer close(httpDone)
		url := "/thumbs/" + sess.Meta.UUID + "/" + assets[0].Uuid + "/1/grid"
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, url, nil))
	}()

	select {
	case <-backend.started:
	case <-ctx.Done():
		t.Fatal("timed out waiting for thumb decode to start")
	}

	if err := sess.RemoveRoot(ctx, root.ID); err != nil {
		t.Fatalf("RemoveRoot: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	select {
	case <-httpDone:
	case <-ctx.Done():
		t.Fatal("timed out waiting for HTTP handler to return")
	}

	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 after RemoveRoot canceled decode, got %d", rec.Code)
	}
	backend.mu.Lock()
	canceled := backend.canceled
	backend.mu.Unlock()
	if !canceled {
		t.Fatal("expected HTTP thumb decode context to be canceled")
	}
	entries, err := os.ReadDir(sess.ThumbsDir)
	if err != nil {
		t.Fatalf("ReadDir ThumbsDir: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("expected 0 orphan files in ThumbsDir, got %d", len(entries))
	}
}

func TestThumbMiddlewareThrottlesMtimeTouch(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if _, err := sess.AddRoot(ctx, rootDir, "Photos"); err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "sample.png"), false)

	backend := media.NewBackend()
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 1 {
		t.Fatalf("ListAssets: got %d err=%v", len(assets), err)
	}

	cache := media.NewThumbCache(sess.ThumbsDir)
	res, err := cache.GenerateGridThumb(ctx, backend, filepath.Join(rootDir, assets[0].Filename), assets[0].Uuid, assets[0].Rev)
	if err != nil {
		t.Fatalf("GenerateGridThumb: %v", err)
	}

	handler := desktop.NewThumbHandler(mgr, nil, nil)
	url := "/thumbs/" + sess.Meta.UUID + "/" + assets[0].Uuid + "/1/grid"

	recent := time.Now().Add(-5 * time.Minute).Truncate(time.Second)
	if err := os.Chtimes(res.Path, recent, recent); err != nil {
		t.Fatalf("Chtimes recent: %v", err)
	}
	recRecent := httptest.NewRecorder()
	handler.ServeHTTP(recRecent, httptest.NewRequest(http.MethodGet, url, nil))
	if recRecent.Code != http.StatusOK {
		t.Fatalf("expected 200 on recent thumb, got %d", recRecent.Code)
	}
	infoRecent, err := os.Stat(res.Path)
	if err != nil {
		t.Fatalf("Stat recent: %v", err)
	}
	if !infoRecent.ModTime().Equal(recent) {
		t.Fatalf("expected mtime %v unchanged within touch interval, got %v", recent, infoRecent.ModTime())
	}

	stale := time.Now().Add(-2 * time.Hour).Truncate(time.Second)
	if err := os.Chtimes(res.Path, stale, stale); err != nil {
		t.Fatalf("Chtimes stale: %v", err)
	}
	beforeServe := time.Now()
	recStale := httptest.NewRecorder()
	handler.ServeHTTP(recStale, httptest.NewRequest(http.MethodGet, url, nil))
	if recStale.Code != http.StatusOK {
		t.Fatalf("expected 200 on stale thumb, got %d", recStale.Code)
	}
	infoStale, err := os.Stat(res.Path)
	if err != nil {
		t.Fatalf("Stat stale: %v", err)
	}
	if infoStale.ModTime().Before(beforeServe.Add(-2 * time.Second)) {
		t.Fatalf("expected stale mtime to be refreshed near %v, got %v", beforeServe, infoStale.ModTime())
	}
}

func TestThumbMiddlewareRetiringSessionServesCachedButSkipsUncachedDecode(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(media.NewBackend()),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	sessA := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if _, err := sessA.AddRoot(ctx, rootDir, "Photos"); err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "cached.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "uncached.png"), false)

	backend := media.NewBackend()
	if _, err := sessA.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sessA.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 2 {
		t.Fatalf("ListAssets: got %d err=%v", len(assets), err)
	}
	byName := make(map[string]string, len(assets))
	for _, a := range assets {
		byName[a.Filename] = a.Uuid
	}

	// Pre-populate only cached.png on disk.
	cache := media.NewThumbCache(sessA.ThumbsDir)
	if _, err := cache.GenerateGridThumb(ctx, backend, filepath.Join(rootDir, "cached.png"), byName["cached.png"], 1); err != nil {
		t.Fatalf("GenerateGridThumb: %v", err)
	}

	// Hold an active job on sessA, then switch to Library B so sessA stays retiring.
	if err := sessA.AcquireJob(); err != nil {
		t.Fatalf("AcquireJob: %v", err)
	}
	defer sessA.ReleaseJob()

	if _, err := mgr.CreateLibrary(ctx, filepath.Join(t.TempDir(), "LibB"), "LibB"); err != nil {
		t.Fatalf("CreateLibrary B: %v", err)
	}
	if sessA.IsClosed() {
		t.Fatal("expected sessA to remain open while retiring with active job")
	}

	handler := desktop.NewThumbHandler(mgr, nil, nil)

	// Cached file on retiring session A must still serve 200.
	cachedURL := "/thumbs/" + sessA.Meta.UUID + "/" + byName["cached.png"] + "/1/grid"
	recCached := httptest.NewRecorder()
	handler.ServeHTTP(recCached, httptest.NewRequest(http.MethodGet, cachedURL, nil))
	if recCached.Code != http.StatusOK || recCached.Body.Len() == 0 {
		t.Fatalf("expected 200 for cached thumb on retiring session, got %d len=%d", recCached.Code, recCached.Body.Len())
	}

	// Uncached file on retiring session A must return 404 without decoding.
	uncachedURL := "/thumbs/" + sessA.Meta.UUID + "/" + byName["uncached.png"] + "/1/grid"
	recUncached := httptest.NewRecorder()
	handler.ServeHTTP(recUncached, httptest.NewRequest(http.MethodGet, uncachedURL, nil))
	if recUncached.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for uncached thumb on retiring session, got %d", recUncached.Code)
	}
}

func TestThumbMiddlewareReleasesJobBeforeResponseWrite(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// 1. Warm cached response blocked in WriteHeader must not block mgr.Close.
	appDirWarm := filepath.Join(t.TempDir(), "app-warm")
	mgrWarm, err := library.NewManager(ctx, appDirWarm, library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager warm: %v", err)
	}
	sessWarm := mgrWarm.ActiveSession()
	rootWarm := filepath.Join(t.TempDir(), "PhotosWarm")
	if err := os.MkdirAll(rootWarm, 0o750); err != nil {
		t.Fatalf("MkdirAll warm: %v", err)
	}
	if _, err := sessWarm.AddRoot(ctx, rootWarm, "PhotosWarm"); err != nil {
		t.Fatalf("AddRoot warm: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootWarm, "warm.png"), false)
	if _, err := sessWarm.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan warm: %v", err)
	}
	assetsWarm, err := sessWarm.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assetsWarm) != 1 {
		t.Fatalf("ListAssets warm: got %d err=%v", len(assetsWarm), err)
	}
	cacheWarm := media.NewThumbCache(sessWarm.ThumbsDir)
	if _, err := cacheWarm.GenerateGridThumb(ctx, media.NewBackend(), filepath.Join(rootWarm, "warm.png"), assetsWarm[0].Uuid, 1); err != nil {
		t.Fatalf("GenerateGridThumb warm: %v", err)
	}

	bwWarm := newBlockingResponseWriter()
	warmDone := make(chan struct{})
	handlerWarm := desktop.NewThumbHandler(mgrWarm, nil, nil)
	go func() {
		defer close(warmDone)
		url := "/thumbs/" + sessWarm.Meta.UUID + "/" + assetsWarm[0].Uuid + "/1/grid"
		handlerWarm.ServeHTTP(bwWarm, httptest.NewRequest(http.MethodGet, url, nil))
	}()

	select {
	case <-bwWarm.writeStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for warm WriteHeader")
	}

	closeWarmCtx, cancelCloseWarm := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelCloseWarm()
	if err := mgrWarm.Close(closeWarmCtx); err != nil {
		t.Fatalf("mgrWarm.Close deadlocked/failed while response write was blocked: %v", err)
	}
	close(bwWarm.allowWrite)
	select {
	case <-warmDone:
	case <-ctx.Done():
		t.Fatal("timed out waiting for warm handler return")
	}
	if bwWarm.code != http.StatusOK {
		t.Fatalf("expected warm status 200, got %d", bwWarm.code)
	}

	// 2. In-flight regeneration canceled by mgr.Close must release job before writing 404.
	backend := &stubBlockingThumbBackend{started: make(chan struct{})}
	appDirRegen := filepath.Join(t.TempDir(), "app-regen")
	mgrRegen, err := library.NewManager(
		ctx,
		appDirRegen,
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager regen: %v", err)
	}
	sessRegen := mgrRegen.ActiveSession()
	rootRegen := filepath.Join(t.TempDir(), "PhotosRegen")
	if err := os.MkdirAll(rootRegen, 0o750); err != nil {
		t.Fatalf("MkdirAll regen: %v", err)
	}
	if _, err := sessRegen.AddRoot(ctx, rootRegen, "PhotosRegen"); err != nil {
		t.Fatalf("AddRoot regen: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootRegen, "regen.png"), false)
	if _, err := sessRegen.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan regen: %v", err)
	}
	assetsRegen, err := sessRegen.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assetsRegen) != 1 {
		t.Fatalf("ListAssets regen: got %d err=%v", len(assetsRegen), err)
	}

	bwRegen := newBlockingResponseWriter()
	regenDone := make(chan struct{})
	handlerRegen := desktop.NewThumbHandler(mgrRegen, nil, nil)
	go func() {
		defer close(regenDone)
		url := "/thumbs/" + sessRegen.Meta.UUID + "/" + assetsRegen[0].Uuid + "/1/grid"
		handlerRegen.ServeHTTP(bwRegen, httptest.NewRequest(http.MethodGet, url, nil))
	}()

	select {
	case <-backend.started:
	case <-ctx.Done():
		t.Fatal("timed out waiting for regen Decode")
	}

	closeRegenCtx, cancelCloseRegen := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelCloseRegen()
	if err := mgrRegen.Close(closeRegenCtx); err != nil {
		t.Fatalf("mgrRegen.Close deadlocked/failed while canceled 404 write was blocked: %v", err)
	}
	select {
	case <-bwRegen.writeStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for 404 WriteHeader")
	}
	close(bwRegen.allowWrite)
	select {
	case <-regenDone:
	case <-ctx.Done():
		t.Fatal("timed out waiting for regen handler return")
	}
	if bwRegen.code != http.StatusNotFound {
		t.Fatalf("expected canceled regen status 404, got %d", bwRegen.code)
	}
}

func TestThumbMiddlewareLightboxPreviewsAndDirectCopy(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if _, err := sess.AddRoot(ctx, rootDir, "Photos"); err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "opaque.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "alpha.png"), true)
	var jpgBuf bytes.Buffer
	img := image.NewNRGBA(image.Rect(0, 0, 160, 100))
	for y := range 100 {
		for x := range 160 {
			img.SetNRGBA(x, y, color.NRGBA{R: 50, G: 120, B: 200, A: 255})
		}
	}
	encodedJPG, err := media.NewBackend().Encode(img, media.EncodeOptions{Format: media.FormatJPEG, Quality: 90})
	if err != nil {
		t.Fatalf("Encode jpg: %v", err)
	}
	jpgBuf.Write(encodedJPG)
	if err := os.WriteFile(filepath.Join(rootDir, "direct.jpg"), jpgBuf.Bytes(), 0o600); err != nil {
		t.Fatalf("WriteFile direct.jpg: %v", err)
	}

	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 3 {
		t.Fatalf("ListAssets: got %d err=%v", len(assets), err)
	}
	byName := make(map[string]string, len(assets))
	for _, a := range assets {
		byName[a.Filename] = a.Uuid
	}

	handler := desktop.NewThumbHandler(mgr, nil, nil)

	// 1. Opaque PNG preview generates on demand as image/jpeg with ETag, 304, and Range.
	opaquePreviewURL := "/thumbs/" + sess.Meta.UUID + "/" + byName["opaque.png"] + "/1/preview"
	recOpaque := httptest.NewRecorder()
	handler.ServeHTTP(recOpaque, httptest.NewRequest(http.MethodGet, opaquePreviewURL, nil))
	if recOpaque.Code != http.StatusOK || recOpaque.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("expected 200 image/jpeg for opaque PNG preview, got %d ct=%q", recOpaque.Code, recOpaque.Header().Get("Content-Type"))
	}
	etag := recOpaque.Header().Get("ETag")
	if etag == "" || !strings.Contains(etag, "-preview") {
		t.Fatalf("expected preview ETag, got %q", etag)
	}
	req304 := httptest.NewRequest(http.MethodGet, opaquePreviewURL, nil)
	req304.Header.Set("If-None-Match", etag)
	rec304 := httptest.NewRecorder()
	handler.ServeHTTP(rec304, req304)
	if rec304.Code != http.StatusNotModified {
		t.Fatalf("expected 304 on preview ETag match, got %d", rec304.Code)
	}

	// 2. Alpha PNG preview generates as image/png.
	alphaPreviewURL := "/thumbs/" + sess.Meta.UUID + "/" + byName["alpha.png"] + "/1/preview"
	recAlpha := httptest.NewRecorder()
	handler.ServeHTTP(recAlpha, httptest.NewRequest(http.MethodGet, alphaPreviewURL, nil))
	if recAlpha.Code != http.StatusOK || recAlpha.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("expected 200 image/png for alpha PNG preview, got %d ct=%q", recAlpha.Code, recAlpha.Header().Get("Content-Type"))
	}

	// 3. Direct-copy sRGB JPEG preview returns exact bytes of source file.
	directPreviewURL := "/thumbs/" + sess.Meta.UUID + "/" + byName["direct.jpg"] + "/1/preview"
	recDirect := httptest.NewRecorder()
	handler.ServeHTTP(recDirect, httptest.NewRequest(http.MethodGet, directPreviewURL, nil))
	if recDirect.Code != http.StatusOK || !bytes.Equal(recDirect.Body.Bytes(), jpgBuf.Bytes()) {
		t.Fatalf("expected byte-identical direct copy preview, code=%d len=%d want=%d", recDirect.Code, recDirect.Body.Len(), jpgBuf.Len())
	}
}

type serialProbeWriter struct {
	header      http.Header
	inFlight    atomic.Int32
	maxInFlight atomic.Int32
	writes      atomic.Int32
	onWriteHead func()
	gate        chan struct{}
}

func (w *serialProbeWriter) Header() http.Header {
	return w.header
}

func (w *serialProbeWriter) WriteHeader(code int) {
	if code == 0 {
		return
	}
	cur := w.inFlight.Add(1)
	for {
		prev := w.maxInFlight.Load()
		if cur <= prev || w.maxInFlight.CompareAndSwap(prev, cur) {
			break
		}
	}
	if w.onWriteHead != nil {
		w.onWriteHead()
	}
	if w.gate != nil {
		<-w.gate
	}
	w.writes.Add(1)
	w.inFlight.Add(-1)
}

func (w *serialProbeWriter) Write(p []byte) (int, error) {
	cur := w.inFlight.Add(1)
	for {
		prev := w.maxInFlight.Load()
		if cur <= prev || w.maxInFlight.CompareAndSwap(prev, cur) {
			break
		}
	}
	w.inFlight.Add(-1)
	return len(p), nil
}

func TestAssetMiddlewareSerializesResponseWritesAndSkipsCanceled(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if _, err := sess.AddRoot(ctx, rootDir, "Photos"); err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "sample.png"), false)
	backend := media.NewBackend()
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 1 {
		t.Fatalf("QueryAssets: got %d err=%v", len(assets), err)
	}
	cache := media.NewThumbCache(sess.ThumbsDir)
	if _, err := cache.GenerateGridThumb(ctx, backend, filepath.Join(rootDir, "sample.png"), assets[0].Uuid, 1); err != nil {
		t.Fatalf("GenerateGridThumb: %v", err)
	}

	mw := desktop.NewAssetMiddleware(mgr, nil, nil)(http.NotFoundHandler())
	thumbURL := "/thumbs/" + sess.Meta.UUID + "/" + assets[0].Uuid + "/1/grid"

	started1 := make(chan struct{})
	var once1 sync.Once
	gate1 := make(chan struct{})
	w1 := &serialProbeWriter{
		header: make(http.Header),
		gate:   gate1,
		onWriteHead: func() {
			once1.Do(func() { close(started1) })
		},
	}

	done1 := make(chan struct{})
	go func() {
		defer close(done1)
		mw.ServeHTTP(w1, httptest.NewRequest(http.MethodGet, thumbURL, nil))
	}()

	select {
	case <-started1:
	case <-ctx.Done():
		t.Fatal("timed out waiting for writer 1")
	}

	// Start a second request with a shared counter probe that gets canceled while waiting on the write lock.
	wCanceled := &serialProbeWriter{header: make(http.Header)}
	reqCanceledCtx, cancelReq := context.WithCancel(ctx)
	doneCanceled := make(chan struct{})
	go func() {
		defer close(doneCanceled)
		mw.ServeHTTP(wCanceled, httptest.NewRequest(http.MethodGet, thumbURL, nil).WithContext(reqCanceledCtx))
	}()

	// Start a third healthy request to confirm serialization releases cleanly.
	w3 := &serialProbeWriter{header: make(http.Header)}
	done3 := make(chan struct{})
	go func() {
		defer close(done3)
		mw.ServeHTTP(w3, httptest.NewRequest(http.MethodGet, thumbURL, nil))
	}()

	time.Sleep(20 * time.Millisecond)
	cancelReq()

	select {
	case <-doneCanceled:
	case <-ctx.Done():
		t.Fatal("canceled request blocked on busy response writer")
	}
	if wCanceled.writes.Load() != 0 {
		t.Fatalf("expected canceled waiting request to skip writing, got %d writes", wCanceled.writes.Load())
	}

	close(gate1)
	select {
	case <-done1:
	case <-ctx.Done():
		t.Fatal("timed out waiting for writer 1")
	}
	select {
	case <-done3:
	case <-ctx.Done():
		t.Fatal("timed out waiting for writer 3")
	}

	if w1.maxInFlight.Load() != 1 || w3.writes.Load() != 1 {
		t.Fatalf("expected serialized writes (w1.max=%d, w3.writes=%d)", w1.maxInFlight.Load(), w3.writes.Load())
	}
}
