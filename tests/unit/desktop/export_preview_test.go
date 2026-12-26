package desktop_test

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
	"runtime"
	"strings"
	"testing"
	"time"

	"folio/internal/desktop"
	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store"
	"folio/tests/testkit"
)

func TestExportPreviewEndpointHeadersContentTypesLogoAndCacheInvalidation(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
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

	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "alpha.png"), true)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "opaque.png"), false)

	logoPath := filepath.Join(t.TempDir(), "logo.png")
	testkit.WriteTestPNGFile(t, logoPath, true)

	backend := media.NewBackend()
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 2 {
		t.Fatalf("QueryAssets: got %d err=%v", len(assets), err)
	}
	byName := make(map[string]int64, len(assets))
	uuidByName := make(map[string]string, len(assets))
	for _, a := range assets {
		byName[a.Filename] = a.ID
		uuidByName[a.Filename] = a.Uuid
	}

	rt := desktop.NewRuntime(mgr, nil)
	svc := desktop.NewExportService(rt)
	mux := desktop.NewAssetMiddleware(mgr, rt.ExportPreview(), nil)(http.NotFoundHandler())

	// 1. Register PNG logo via ExportService.InspectWatermarkLogo.
	logoDTO, err := svc.InspectWatermarkLogo(ctx, logoPath)
	if err != nil || logoDTO == nil || logoDTO.LogoID == "" || logoDTO.PreviewDataURL == "" {
		t.Fatalf("InspectWatermarkLogo failed: dto=%+v err=%v", logoDTO, err)
	}

	// 2. Watermark-only over transparent alpha.png returns image/png with no-store cache header.
	alphaURL := "/export-preview/" + sess.Meta.UUID + "/" + uuidByName["alpha.png"] + "/1?wmMode=logo&wmLogoId=" + logoDTO.LogoID + "&wmSize=12&wmAnchor=bottom-right&wmMargin=4&wmOpacity=80&frame=none"
	recAlpha := httptest.NewRecorder()
	mux.ServeHTTP(recAlpha, httptest.NewRequest(http.MethodGet, alphaURL, nil))
	if recAlpha.Code != http.StatusOK {
		t.Fatalf("expected 200 for alpha watermark preview, got %d body=%q", recAlpha.Code, recAlpha.Body.String())
	}
	if ct := recAlpha.Header().Get("Content-Type"); ct != "image/png" {
		t.Fatalf("expected image/png for alpha watermark-only preview, got %q", ct)
	}
	if cc := recAlpha.Header().Get("Cache-Control"); cc != "no-store" {
		t.Fatalf("expected Cache-Control: no-store, got %q", cc)
	}
	if recAlpha.Header().Get("X-Folio-Export-Width") != "120" || recAlpha.Header().Get("X-Folio-Export-Height") != "80" {
		t.Fatalf("unexpected alpha dims headers: %s x %s",
			recAlpha.Header().Get("X-Folio-Export-Width"), recAlpha.Header().Get("X-Folio-Export-Height"))
	}

	// 3. Forged/unknown wmLogoId returns 400.
	badLogoURL := "/export-preview/" + sess.Meta.UUID + "/" + uuidByName["opaque.png"] + "/1?wmMode=logo&wmLogoId=unknown-id&frame=none"
	recBadLogo := httptest.NewRecorder()
	mux.ServeHTTP(recBadLogo, httptest.NewRequest(http.MethodGet, badLogoURL, nil))
	if recBadLogo.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for unregistered logoId, got %d", recBadLogo.Code)
	}

	// 4. EXIF frame returns image/jpeg and live-invalidates when EXIF override changes.
	frameURL := "/export-preview/" + sess.Meta.UUID + "/" + uuidByName["opaque.png"] + "/1?wmMode=none&frame=classic&frameTone=paper&frameFields=camera,settings"
	recFrame1 := httptest.NewRecorder()
	mux.ServeHTTP(recFrame1, httptest.NewRequest(http.MethodGet, frameURL, nil))
	if recFrame1.Code != http.StatusOK || recFrame1.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("expected 200 image/jpeg for frame preview, got %d ct=%q", recFrame1.Code, recFrame1.Header().Get("Content-Type"))
	}
	if recFrame1.Header().Get("X-Folio-Export-Width") != "120" || recFrame1.Header().Get("X-Folio-Export-Height") != "92" {
		t.Fatalf("unexpected classic frame dims: %s x %s",
			recFrame1.Header().Get("X-Folio-Export-Width"), recFrame1.Header().Get("X-Folio-Export-Height"))
	}

	cam := "LEICA Q3"
	if _, err := sess.UpdateAssetExifOverride(ctx, byName["opaque.png"], library.ExifOverridePatch{
		Field:       library.ExifFieldModel,
		StringValue: &cam,
	}); err != nil {
		t.Fatalf("UpdateAssetExifOverride: %v", err)
	}
	recFrame2 := httptest.NewRecorder()
	mux.ServeHTTP(recFrame2, httptest.NewRequest(http.MethodGet, frameURL, nil))
	if recFrame2.Code != http.StatusOK {
		t.Fatalf("expected 200 after EXIF override, got %d", recFrame2.Code)
	}
	if bytes.Equal(recFrame1.Body.Bytes(), recFrame2.Body.Bytes()) {
		t.Fatal("expected EXIF override change to produce updated live preview bytes")
	}

	// 4b. Framed preview with text watermark omits photo-only wmColor/wmShadow/wmAnchor/wmMargin and differs from wmMode=none.
	framedWMURL := "/export-preview/" + sess.Meta.UUID + "/" + uuidByName["opaque.png"] + "/1?frame=classic&frameTone=paper&frameFields=camera,settings&wmMode=text&wmText=Studio&wmSize=4&wmOpacity=80"
	recFramedWM := httptest.NewRecorder()
	mux.ServeHTTP(recFramedWM, httptest.NewRequest(http.MethodGet, framedWMURL, nil))
	if recFramedWM.Code != http.StatusOK || recFramedWM.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("expected 200 image/jpeg for framed watermark preview, got %d ct=%q", recFramedWM.Code, recFramedWM.Header().Get("Content-Type"))
	}
	if bytes.Equal(recFramedWM.Body.Bytes(), recFrame2.Body.Bytes()) {
		t.Fatal("expected framed watermark preview bytes to differ from frame-only preview")
	}

	// 5. GetExportExifSummary returns updated camera name.
	summary, err := svc.GetExportExifSummary(ctx, byName["opaque.png"])
	if err != nil || !summary.HasAny || summary.Camera != "LEICA Q3" {
		t.Fatalf("unexpected GetExportExifSummary: %+v err=%v", summary, err)
	}

	// 5b. Scale=50 scales output dimensions in headers, and system font renders cleanly.
	scaleURL := "/export-preview/" + sess.Meta.UUID + "/" + uuidByName["opaque.png"] + "/1?scale=50&wmMode=text&wmText=Scale&frame=none"
	recScale := httptest.NewRecorder()
	mux.ServeHTTP(recScale, httptest.NewRequest(http.MethodGet, scaleURL, nil))
	if recScale.Code != http.StatusOK {
		t.Fatalf("expected 200 for scale=50 preview, got %d", recScale.Code)
	}
	if recScale.Header().Get("X-Folio-Export-Width") != "60" || recScale.Header().Get("X-Folio-Export-Height") != "40" {
		t.Fatalf("unexpected scaled dims: %s x %s",
			recScale.Header().Get("X-Folio-Export-Width"), recScale.Header().Get("X-Folio-Export-Height"))
	}

	if runtime.GOOS == "darwin" {
		fonts, fontErr := svc.ListSystemFonts(ctx)
		if fontErr == nil {
			for _, f := range fonts {
				if !f.Builtin && strings.HasPrefix(f.ID, "sys:") {
					fontURL := "/export-preview/" + sess.Meta.UUID + "/" + uuidByName["opaque.png"] + "/1?wmMode=text&wmText=SysFont&wmFont=" + f.ID + "&frame=none"
					recFont := httptest.NewRecorder()
					mux.ServeHTTP(recFont, httptest.NewRequest(http.MethodGet, fontURL, nil))
					if recFont.Code != http.StatusOK {
						t.Fatalf("expected 200 for system font preview (%s), got %d", f.ID, recFont.Code)
					}
					break
				}
			}
		}
	}

	// 6. Retiring session returns 404 without decoding.
	if err := sess.AcquireJob(); err != nil {
		t.Fatalf("AcquireJob: %v", err)
	}
	if _, err := mgr.CreateLibrary(ctx, filepath.Join(t.TempDir(), "LibB"), "LibB"); err != nil {
		sess.ReleaseJob()
		t.Fatalf("CreateLibrary B: %v", err)
	}
	recRetiring := httptest.NewRecorder()
	mux.ServeHTTP(recRetiring, httptest.NewRequest(http.MethodGet, frameURL, nil))
	sess.ReleaseJob()
	if recRetiring.Code != http.StatusNotFound {
		t.Fatalf("expected 404 for retiring session export preview, got %d", recRetiring.Code)
	}
}

func TestExportPreviewReleasesJobBeforeResponseWrite(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	if _, err := sess.AddRoot(ctx, rootDir, "Photos"); err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	img := image.NewNRGBA(image.Rect(0, 0, 120, 80))
	for y := range 80 {
		for x := range 120 {
			img.SetNRGBA(x, y, color.NRGBA{R: 80, G: 120, B: 180, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	if err := os.WriteFile(filepath.Join(rootDir, "p.png"), buf.Bytes(), 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 1 {
		t.Fatalf("QueryAssets: got %d err=%v", len(assets), err)
	}

	bw := newBlockingResponseWriter()
	done := make(chan struct{})
	rt := desktop.NewRuntime(mgr, nil)
	handler := desktop.NewAssetMiddleware(mgr, rt.ExportPreview(), nil)(http.NotFoundHandler())
	go func() {
		defer close(done)
		u := "/export-preview/" + sess.Meta.UUID + "/" + assets[0].Uuid + "/1?wmMode=text&wmText=Folio&frame=classic"
		handler.ServeHTTP(bw, httptest.NewRequest(http.MethodGet, u, nil))
	}()

	select {
	case <-bw.writeStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for export preview WriteHeader")
	}

	closeCtx, cancelClose := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancelClose()
	if err := mgr.Close(closeCtx); err != nil {
		t.Fatalf("mgr.Close deadlocked while export preview response write was blocked: %v", err)
	}
	close(bw.allowWrite)
	select {
	case <-done:
	case <-ctx.Done():
		t.Fatal("timed out waiting for export preview handler return")
	}
	if bw.code != http.StatusOK {
		t.Fatalf("expected 200, got %d", bw.code)
	}
}

func TestExportPreviewEvictIdleReDecodesLogoOnDemand(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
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
	logoPath := filepath.Join(t.TempDir(), "logo.png")
	if err := png.Encode(&bytes.Buffer{}, testkit.MakeWhiteCircleLogo(128)); err != nil {
		t.Fatalf("png.Encode check: %v", err)
	}
	logoBytes := bytes.NewBuffer(nil)
	if err := png.Encode(logoBytes, testkit.MakeWhiteCircleLogo(128)); err != nil {
		t.Fatalf("png.Encode logo: %v", err)
	}
	if err := os.WriteFile(logoPath, logoBytes.Bytes(), 0o600); err != nil {
		t.Fatalf("WriteFile logo: %v", err)
	}

	if _, err := sess.Scan(ctx, library.NewMediaProber(media.NewBackend()), library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 1 {
		t.Fatalf("QueryAssets: got %d err=%v", len(assets), err)
	}

	rt := desktop.NewRuntime(mgr, nil)
	svc := desktop.NewExportService(rt)
	mux := desktop.NewAssetMiddleware(mgr, rt.ExportPreview(), nil)(http.NotFoundHandler())

	logoDTO, err := svc.InspectWatermarkLogo(ctx, logoPath)
	if err != nil || logoDTO == nil {
		t.Fatalf("InspectWatermarkLogo: %v", err)
	}

	plainURL := "/export-preview/" + sess.Meta.UUID + "/" + assets[0].Uuid + "/1?wmMode=none&frame=none"
	recPlain := httptest.NewRecorder()
	mux.ServeHTTP(recPlain, httptest.NewRequest(http.MethodGet, plainURL, nil))
	if recPlain.Code != http.StatusOK {
		t.Fatalf("plain preview got %d", recPlain.Code)
	}

	// Simulate idle eviction dropping decoded base images, rendered cache, and logo pixel buffer.
	rt.ExportPreview().EvictIdle()

	logoURL := "/export-preview/" + sess.Meta.UUID + "/" + assets[0].Uuid + "/1?wmMode=logo&wmLogoId=" + logoDTO.LogoID + "&wmSize=20&wmAnchor=bottom-right&wmMargin=4&wmOpacity=100&frame=none"
	recLogo := httptest.NewRecorder()
	mux.ServeHTTP(recLogo, httptest.NewRequest(http.MethodGet, logoURL, nil))
	if recLogo.Code != http.StatusOK || recLogo.Body.Len() == 0 {
		t.Fatalf("expected 200 after EvictIdle lazy logo re-decode, got %d body=%q", recLogo.Code, recLogo.Body.String())
	}
	if bytes.Equal(recLogo.Body.Bytes(), recPlain.Body.Bytes()) {
		t.Fatal("expected lazily re-decoded logo to modify preview output")
	}
}
