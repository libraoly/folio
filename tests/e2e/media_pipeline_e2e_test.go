package e2e_test

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"folio/internal/desktop"
	"folio/internal/library"
	"folio/internal/media"
	"folio/tests/testkit"
)

func TestMediaPipelineEndToEnd(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "folio-app")
	backend := media.NewBackend()
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(backend))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	rt := desktop.NewRuntime(mgr, nil)
	assetSvc := desktop.NewAssetService(rt)
	exportSvc := desktop.NewExportService(rt)
	middleware := desktop.NewAssetMiddleware(mgr, rt.ExportPreview(), nil)(http.NotFoundHandler())

	rootDir := filepath.Join(t.TempDir(), "Studio")
	if err := os.MkdirAll(rootDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "opaque.png"), false)
	testkit.WriteTestPNGFile(t, filepath.Join(rootDir, "translucent.png"), true)

	sess := mgr.ActiveSession()
	root, err := sess.AddRoot(ctx, rootDir, "Studio")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		t.Fatalf("EnqueueScan: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	assets, err := assetSvc.QueryAssets(ctx, desktop.AssetFilterDTO{RootID: root.ID})
	if err != nil || len(assets) != 2 {
		t.Fatalf("QueryAssets: len=%d err=%v", len(assets), err)
	}
	byName := make(map[string]desktop.AssetDTO, len(assets))
	for _, a := range assets {
		byName[a.Filename] = a
		if a.Thumbhash == "" {
			t.Fatalf("expected ThumbHash populated for %s", a.Filename)
		}
	}

	// 1. Stream grid thumbnail via HTTP middleware and verify ETag / 304 / Range.
	opaque := byName["opaque.png"]
	recGrid := httptest.NewRecorder()
	middleware.ServeHTTP(recGrid, httptest.NewRequest(http.MethodGet, opaque.ThumbURL, nil))
	if recGrid.Code != http.StatusOK || recGrid.Header().Get("Content-Type") != "image/jpeg" {
		t.Fatalf("grid thumb GET: code=%d ct=%q", recGrid.Code, recGrid.Header().Get("Content-Type"))
	}
	etag := recGrid.Header().Get("ETag")
	req304 := httptest.NewRequest(http.MethodGet, opaque.ThumbURL, nil)
	req304.Header.Set("If-None-Match", etag)
	rec304 := httptest.NewRecorder()
	middleware.ServeHTTP(rec304, req304)
	if rec304.Code != http.StatusNotModified {
		t.Fatalf("grid thumb 304: code=%d", rec304.Code)
	}

	reqRange := httptest.NewRequest(http.MethodGet, opaque.ThumbURL, nil)
	reqRange.Header.Set("Range", "bytes=0-11")
	recRange := httptest.NewRecorder()
	middleware.ServeHTTP(recRange, reqRange)
	if recRange.Code != http.StatusPartialContent || recRange.Body.Len() != 12 {
		t.Fatalf("grid thumb Range: code=%d len=%d", recRange.Code, recRange.Body.Len())
	}

	// 2. Stream Lightbox 2560px preview for translucent PNG as image/png.
	translucent := byName["translucent.png"]
	recPreview := httptest.NewRecorder()
	middleware.ServeHTTP(recPreview, httptest.NewRequest(http.MethodGet, translucent.PreviewURL, nil))
	if recPreview.Code != http.StatusOK || recPreview.Header().Get("Content-Type") != "image/png" {
		t.Fatalf("translucent preview GET: code=%d ct=%q", recPreview.Code, recPreview.Header().Get("Content-Type"))
	}

	// 3. Apply EXIF override, verify live export preview invalidation, then batch export with frame.
	previewURL := "/export-preview/" + sess.Meta.UUID + "/" + opaque.UUID + "/1?wmMode=text&wmText=Folio&frame=classic&frameTone=paper&frameFields=camera,settings"
	recExportPrev1 := httptest.NewRecorder()
	middleware.ServeHTTP(recExportPrev1, httptest.NewRequest(http.MethodGet, previewURL, nil))
	if recExportPrev1.Code != http.StatusOK {
		t.Fatalf("export preview 1: code=%d", recExportPrev1.Code)
	}

	cam := "X100VI"
	if _, err := assetSvc.UpdateAssetExifOverride(ctx, opaque.ID, desktop.ExifOverridePatchDTO{
		Field:       "model",
		StringValue: &cam,
	}); err != nil {
		t.Fatalf("UpdateAssetExifOverride: %v", err)
	}

	recExportPrev2 := httptest.NewRecorder()
	middleware.ServeHTTP(recExportPrev2, httptest.NewRequest(http.MethodGet, previewURL, nil))
	if recExportPrev2.Code != http.StatusOK || bytes.Equal(recExportPrev1.Body.Bytes(), recExportPrev2.Body.Bytes()) {
		t.Fatalf("expected updated export preview after EXIF override (code=%d)", recExportPrev2.Code)
	}

	// 4. Export across all supported formats and verify container metadata is completely stripped.
	for _, fmtName := range backend.SupportedFormats() {
		outDir := filepath.Join(t.TempDir(), "export-"+string(fmtName))
		if err := os.MkdirAll(outDir, 0o750); err != nil {
			t.Fatalf("MkdirAll %s: %v", fmtName, err)
		}
		if _, err := exportSvc.StartExport(ctx, desktop.StartExportRequestDTO{
			AssetIDs:         []int64{opaque.ID},
			Format:           string(fmtName),
			Quality:          88,
			ScalePercent:     100,
			FilenameTemplate: "{name}",
			CollisionPolicy:  "overwrite",
			DestinationDir:   outDir,
			Frame: desktop.FrameOptionsDTO{
				Template: "classic",
				Tone:     "paper",
				Fields:   desktop.FrameFieldsDTO{Camera: true, Settings: true},
			},
		}); err != nil {
			t.Fatalf("StartExport(%s): %v", fmtName, err)
		}
		if err := sess.WaitIdle(ctx); err != nil {
			t.Fatalf("WaitIdle(%s): %v", fmtName, err)
		}

		outFile := filepath.Join(outDir, "opaque"+media.FileExtension(fmtName))
		raw, err := os.ReadFile(outFile) // #nosec G304 -- outFile is under t.TempDir().
		if err != nil {
			t.Fatalf("ReadFile(%s): %v", outFile, err)
		}
		switch fmtName {
		case media.FormatPNG:
			testkit.AssertPNGNoTextOrExifChunks(t, raw)
		case media.FormatJPEG:
			testkit.AssertJPEGNoExifOrXMP(t, raw)
		case media.FormatWebP:
			testkit.AssertWebPNoMetadataChunks(t, raw)
		case media.FormatHEIC:
			if strings.Contains(string(raw), "X100VI") {
				t.Fatal("HEIC output unexpectedly leaked EXIF override string")
			}
		}
	}
}
