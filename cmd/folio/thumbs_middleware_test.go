package main

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"folio/internal/library"
	"folio/internal/media"
)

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

	writeTestPNGFile(t, filepath.Join(rootDir, "opaque.png"), false)
	writeTestPNGFile(t, filepath.Join(rootDir, "alpha.png"), true)

	backend := media.NewBackend()
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}

	assets, err := sess.Store.Queries().ListAssets(ctx)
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
	handler := newThumbHandler(mgr, backend, nil, next)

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
		"/thumbs/" + sess.Meta.UUID + "/" + uuidByName["opaque.png"] + "/1/preview",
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
	refreshed, err := sess.Store.Queries().GetAssetByUUID(ctx, uuidByName["opaque.png"])
	if err != nil || refreshed.Thumbhash == "" {
		t.Fatalf("expected thumbhash repopulated after on-demand regeneration, err=%v thumbhash=%q", err, refreshed.Thumbhash)
	}
}

func writeTestPNGFile(t *testing.T, path string, withAlpha bool) {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 120, 80))
	for y := range 80 {
		for x := range 120 {
			a := uint8(255)
			if withAlpha && x < 40 {
				a = 100
			}
			img.SetNRGBA(x, y, color.NRGBA{R: 180, G: 70, B: 40, A: a})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode png %s: %v", path, err)
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o600); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}
