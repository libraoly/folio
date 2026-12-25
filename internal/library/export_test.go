package library_test

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"folio/internal/export"
	"folio/internal/library"
	"folio/internal/media"
)

func writeRealPNG(tb testing.TB, path string, w, h int, c color.NRGBA) []byte {
	tb.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		tb.Fatalf("MkdirAll: %v", err)
	}
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.SetNRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		tb.Fatalf("png.Encode: %v", err)
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o600); err != nil {
		tb.Fatalf("WriteFile: %v", err)
	}
	return buf.Bytes()
}

func TestSessionExportFormatsCollectionOrderCollisionsAndUntouchedOriginals(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	backend := media.NewBackend()
	var completedMu sync.Mutex
	var summaries []export.Summary
	var progresses []export.Progress

	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
		library.WithSessionHooks(library.SessionHooks{
			OnExportProgress: func(p export.Progress) {
				completedMu.Lock()
				progresses = append(progresses, p)
				completedMu.Unlock()
			},
			OnExportCompleted: func(s export.Summary) {
				completedMu.Lock()
				summaries = append(summaries, s)
				completedMu.Unlock()
			},
		}),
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
	rootDir := filepath.Join(t.TempDir(), "Originals")
	raw1 := writeRealPNG(t, filepath.Join(rootDir, "alpha.png"), 320, 200, color.NRGBA{R: 200, G: 80, B: 40, A: 255})
	raw2 := writeRealPNG(t, filepath.Join(rootDir, "beta.png"), 200, 320, color.NRGBA{R: 40, G: 130, B: 200, A: 255})
	writeRealPNG(t, filepath.Join(rootDir, "gone.png"), 100, 100, color.NRGBA{R: 90, G: 90, B: 90, A: 255})

	root, err := sess.AddRoot(ctx, rootDir, "Originals")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	if err := os.Remove(filepath.Join(rootDir, "gone.png")); err != nil {
		t.Fatalf("Remove gone.png: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan 2: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle: %v", err)
	}

	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot: %v", err)
	}
	byName := make(map[string]int64, len(assets))
	for _, a := range assets {
		byName[a.Filename] = a.ID
	}

	// Create collection in explicit manual order [beta, gone, alpha].
	col, err := sess.CreateCollection(ctx, "Kyoto Trip", "", []int64{byName["beta.png"], byName["gone.png"], byName["alpha.png"]})
	if err != nil {
		t.Fatalf("CreateCollection: %v", err)
	}

	// Export entire collection across every supported format.
	for _, fmtOut := range sess.SupportedExportFormats() {
		destDir := filepath.Join(t.TempDir(), "out-"+string(fmtOut))
		if err := os.MkdirAll(destDir, 0o750); err != nil {
			t.Fatalf("MkdirAll dest: %v", err)
		}
		_, err := sess.StartExport(ctx, library.ExportRequest{
			CollectionID: col.ID,
			Options: export.Options{
				Format:           fmtOut,
				Quality:          88,
				ScalePercent:     50,
				FilenameTemplate: "{seq}_{collection}_{name}",
				CollisionPolicy:  export.CollisionSuffix,
				DestinationDir:   destDir,
			},
		})
		if err != nil {
			t.Fatalf("StartExport(%s): %v", fmtOut, err)
		}
		if err := sess.WaitIdle(ctx); err != nil {
			t.Fatalf("WaitIdle(%s): %v", fmtOut, err)
		}

		ext := media.FileExtension(fmtOut)
		want1 := filepath.Join(destDir, "001_Kyoto Trip_beta"+ext)
		want2 := filepath.Join(destDir, "002_Kyoto Trip_alpha"+ext)
		for _, p := range []string{want1, want2} {
			info, statErr := os.Stat(p)
			if statErr != nil || info.Size() == 0 {
				t.Fatalf("expected exported file %s, err=%v", p, statErr)
			}
			meta, metaErr := backend.ReadMetadata(ctx, p)
			if metaErr != nil {
				t.Fatalf("ReadMetadata(%s): %v", p, metaErr)
			}
			if max(meta.Width, meta.Height) != 160 {
				t.Fatalf("expected max edge 160 (50%%) for %s, got %dx%d", p, meta.Width, meta.Height)
			}
		}
	}

	// Verify collision skip & suffix on asset selection.
	collDir := filepath.Join(t.TempDir(), "collisions")
	if err := os.MkdirAll(collDir, 0o750); err != nil {
		t.Fatalf("MkdirAll collDir: %v", err)
	}
	existing := filepath.Join(collDir, "alpha.jpg")
	if err := os.WriteFile(existing, []byte("keep-me"), 0o600); err != nil {
		t.Fatalf("WriteFile existing: %v", err)
	}
	if _, err := sess.StartExport(ctx, library.ExportRequest{
		AssetIDs: []int64{byName["alpha.png"]},
		Options: export.Options{
			Format:           media.FormatJPEG,
			Quality:          90,
			FilenameTemplate: "{name}",
			CollisionPolicy:  export.CollisionSkip,
			DestinationDir:   collDir,
		},
	}); err != nil {
		t.Fatalf("StartExport skip: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle skip: %v", err)
	}
	kept, err := os.ReadFile(existing) // #nosec G304 -- reading test fixture in t.TempDir().
	if err != nil || string(kept) != "keep-me" {
		t.Fatalf("skip policy overwrote existing file: %q err=%v", string(kept), err)
	}

	// Verify ExportCollectionPreview and CheckExportConflicts.
	firstRow, allJPEG, err := sess.ExportCollectionPreview(ctx, col.ID)
	if err != nil || firstRow == nil || firstRow.Filename != "beta.png" || allJPEG {
		t.Fatalf("ExportCollectionPreview unexpected: row=%+v allJPEG=%v err=%v", firstRow, allJPEG, err)
	}

	conflicts, err := sess.CheckExportConflicts(ctx, library.ExportConflictCheckRequest{
		AssetIDs:         []int64{byName["alpha.png"], byName["beta.png"]},
		Format:           media.FormatJPEG,
		FilenameTemplate: "{name}",
		DestinationDir:   collDir,
	})
	if err != nil {
		t.Fatalf("CheckExportConflicts: %v", err)
	}
	if conflicts.ConflictCount != 1 || len(conflicts.SampleNames) != 1 || conflicts.SampleNames[0] != "alpha.jpg" {
		t.Fatalf("unexpected conflicts: %+v", conflicts)
	}

	// Verify originals were never touched.
	gotRaw1, err1 := os.ReadFile(filepath.Join(rootDir, "alpha.png")) // #nosec G304 -- reading test fixture in t.TempDir().
	gotRaw2, err2 := os.ReadFile(filepath.Join(rootDir, "beta.png"))  // #nosec G304 -- reading test fixture in t.TempDir().
	if err1 != nil || err2 != nil || !bytes.Equal(gotRaw1, raw1) || !bytes.Equal(gotRaw2, raw2) {
		t.Fatalf("original source files were modified or unreadable: err1=%v err2=%v", err1, err2)
	}

	completedMu.Lock()
	defer completedMu.Unlock()
	if len(summaries) == 0 || len(progresses) == 0 {
		t.Fatalf("expected export hooks to fire, got summaries=%d progresses=%d", len(summaries), len(progresses))
	}
	last := summaries[len(summaries)-1]
	if last.Skipped != 1 || last.Succeeded != 0 || last.Canceled {
		t.Fatalf("unexpected skip summary: %+v", last)
	}
	if summaries[0].MissingSkipped != 1 || summaries[0].Succeeded != 2 {
		t.Fatalf("expected first collection export to skip 1 missing and export 2 online, got %+v", summaries[0])
	}
}

func TestExportDoesNotStarveHighPriorityGridThumbs(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	maxWorkers := max(2, min(runtime.GOMAXPROCS(0), 6))
	reservedHigh := 1
	if maxWorkers >= 4 {
		reservedHigh = 2
	}
	maxBgWorkers := max(1, maxWorkers-reservedHigh)

	bgStarted := make(chan struct{})
	releaseBg := make(chan struct{})
	var mu sync.Mutex
	bgEntered := 0

	backend := &fakeMediaBackend{
		onDecode: func(dCtx context.Context, path string) error {
			if filepath.Base(path) == "urgent.jpg" {
				return nil
			}
			mu.Lock()
			bgEntered++
			if bgEntered == maxBgWorkers {
				close(bgStarted)
			}
			mu.Unlock()
			select {
			case <-releaseBg:
				return nil
			case <-dCtx.Done():
				return dCtx.Err()
			}
		},
	}

	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
	)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		close(releaseBg)
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "Photos")
	var exportIDs []int64
	for i := 1; i <= maxBgWorkers+4; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "exp_"+strconv.Itoa(i)+".jpg"))
	}
	writeDummyPhoto(t, filepath.Join(rootDir, "urgent.jpg"))

	root, err := sess.AddRoot(ctx, rootDir, "Photos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot: %v", err)
	}
	var urgentReq library.ThumbRequest
	for _, a := range assets {
		if a.Filename == "urgent.jpg" {
			urgentReq = library.ThumbRequest{
				RootID:     root.ID,
				AssetID:    a.ID,
				SourcePath: filepath.Join(root.AbsPath, filepath.FromSlash(a.RelPath)),
				UUID:       a.Uuid,
				Rev:        a.Rev,
				Variant:    "grid",
			}
		} else {
			exportIDs = append(exportIDs, a.ID)
		}
	}

	destDir := t.TempDir()
	if _, err := sess.StartExport(ctx, library.ExportRequest{
		AssetIDs: exportIDs,
		Options: export.Options{
			Format:         media.FormatJPEG,
			Quality:        85,
			DestinationDir: destDir,
		},
	}); err != nil {
		t.Fatalf("StartExport: %v", err)
	}

	select {
	case <-bgStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for export workers to saturate maxBgWorkers")
	}

	// Visible-grid thumbnail MUST complete promptly via reserved high-priority headroom.
	doneUrgent := make(chan error, 1)
	go func() {
		_, thumbErr := sess.EnsureGridThumb(ctx, urgentReq)
		doneUrgent <- thumbErr
	}()
	select {
	case thumbErr := <-doneUrgent:
		if thumbErr != nil {
			t.Fatalf("EnsureGridThumb urgent: %v", thumbErr)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("high-priority EnsureGridThumb starved behind active export")
	}
}

func TestCancelExportStopsPromptlyAndLeavesNoTempFiles(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	firstStarted := make(chan struct{})
	releaseFirst := make(chan struct{})
	var once sync.Once
	backend := &fakeMediaBackend{
		onDecode: func(dCtx context.Context, _ string) error {
			once.Do(func() { close(firstStarted) })
			select {
			case <-releaseFirst:
				return nil
			case <-dCtx.Done():
				return dCtx.Err()
			}
		},
	}

	var mu sync.Mutex
	var completed []export.Summary
	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
		library.WithSessionHooks(library.SessionHooks{
			OnExportCompleted: func(s export.Summary) {
				mu.Lock()
				completed = append(completed, s)
				mu.Unlock()
			},
		}),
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
	rootDir := filepath.Join(t.TempDir(), "CancelRoot")
	for i := 1; i <= 12; i++ {
		writeDummyPhoto(t, filepath.Join(rootDir, "c_"+strconv.Itoa(i)+".jpg"))
	}
	root, err := sess.AddRoot(ctx, rootDir, "CancelRoot")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot: %v", err)
	}
	ids := make([]int64, 0, len(assets))
	for _, a := range assets {
		ids = append(ids, a.ID)
	}

	destDir := t.TempDir()
	if _, err := sess.StartExport(ctx, library.ExportRequest{
		AssetIDs: ids,
		Options: export.Options{
			Format:         media.FormatPNG,
			DestinationDir: destDir,
		},
	}); err != nil {
		t.Fatalf("StartExport: %v", err)
	}

	select {
	case <-firstStarted:
	case <-ctx.Done():
		t.Fatal("timed out waiting for export decode")
	}

	sess.CancelExport()
	close(releaseFirst)
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle after CancelExport: %v", err)
	}

	mu.Lock()
	defer mu.Unlock()
	if len(completed) != 1 || !completed[0].Canceled {
		t.Fatalf("expected 1 canceled summary, got %+v", completed)
	}
	if completed[0].Succeeded >= len(ids) {
		t.Fatalf("expected export to stop early on cancel, succeeded=%d/%d", completed[0].Succeeded, len(ids))
	}

	entries, err := os.ReadDir(destDir)
	if err != nil {
		t.Fatalf("ReadDir destDir: %v", err)
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".folio-export-") {
			t.Fatalf("leftover temp export file after cancel: %s", e.Name())
		}
	}
}

func TestLibrarySwitchDuringExportKeepsRetiringSessionAliveAndShutdownClean(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	gate := make(chan struct{})
	started := make(chan struct{})
	var startOnce sync.Once
	backend := &fakeMediaBackend{
		onDecode: func(dCtx context.Context, _ string) error {
			startOnce.Do(func() { close(started) })
			select {
			case <-gate:
				return nil
			case <-dCtx.Done():
				return dCtx.Err()
			}
		},
	}

	appDir := filepath.Join(t.TempDir(), "app")
	libBDir := filepath.Join(t.TempDir(), "libB")
	var doneMu sync.Mutex
	var completed []export.Summary

	mgr, err := library.NewManager(
		ctx,
		appDir,
		library.WithMediaBackend(backend),
		library.WithAutoPrewarmBudget(0),
		library.WithSessionHooks(library.SessionHooks{
			OnExportCompleted: func(s export.Summary) {
				doneMu.Lock()
				completed = append(completed, s)
				doneMu.Unlock()
			},
		}),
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
	rootDir := filepath.Join(t.TempDir(), "LibAPhotos")
	writeDummyPhoto(t, filepath.Join(rootDir, "p1.jpg"))
	writeDummyPhoto(t, filepath.Join(rootDir, "p2.jpg"))
	root, err := sessA.AddRoot(ctx, rootDir, "LibAPhotos")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sessA.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}
	assets, err := sessA.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot: %v", err)
	}
	ids := []int64{assets[0].ID, assets[1].ID}

	destDir := t.TempDir()
	if _, err := sessA.StartExport(ctx, library.ExportRequest{
		AssetIDs: ids,
		Options: export.Options{
			Format:         media.FormatJPEG,
			Quality:        85,
			DestinationDir: destDir,
		},
	}); err != nil {
		t.Fatalf("StartExport: %v", err)
	}

	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("timed out waiting for export start")
	}

	// Switch to Library B while Library A export is running.
	if _, err := mgr.CreateLibrary(ctx, libBDir, "Library B"); err != nil {
		t.Fatalf("CreateLibrary B: %v", err)
	}
	if sessA.IsClosed() {
		t.Fatal("expected retiring Library A session to stay open while export is running")
	}

	close(gate)
	if err := sessA.WaitClosed(ctx); err != nil {
		t.Fatalf("WaitClosed A after export finished: %v", err)
	}

	doneMu.Lock()
	if len(completed) != 1 || completed[0].LibraryUUID != sessA.Meta.UUID || completed[0].Succeeded != 2 {
		t.Fatalf("expected Library A export to finish cleanly after switch, got %+v", completed)
	}
	doneMu.Unlock()

	// Test mid-export Manager.Close shutdown leaves zero temp files and reopenable DB.
	sessB := mgr.ActiveSession()
	gate2 := make(chan struct{})
	started2 := make(chan struct{})
	var once2 sync.Once
	backend.mu.Lock()
	backend.onDecode = func(dCtx context.Context, _ string) error {
		once2.Do(func() { close(started2) })
		select {
		case <-gate2:
			return nil
		case <-dCtx.Done():
			return dCtx.Err()
		}
	}
	backend.mu.Unlock()

	rootBDir := filepath.Join(t.TempDir(), "LibBPhotos")
	writeDummyPhoto(t, filepath.Join(rootBDir, "b1.jpg"))
	rootB, err := sessB.AddRoot(ctx, rootBDir, "LibBPhotos")
	if err != nil {
		t.Fatalf("AddRoot B: %v", err)
	}
	if _, err := sessB.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{rootB.ID}}); err != nil {
		t.Fatalf("Scan B: %v", err)
	}
	assetsB, err := sessB.Store.Queries().ListAssetsByRoot(ctx, rootB.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot B: %v", err)
	}

	destB := t.TempDir()
	if _, err := sessB.StartExport(ctx, library.ExportRequest{
		AssetIDs: []int64{assetsB[0].ID},
		Options: export.Options{
			Format:         media.FormatJPEG,
			Quality:        85,
			DestinationDir: destB,
		},
	}); err != nil {
		t.Fatalf("StartExport B: %v", err)
	}
	select {
	case <-started2:
	case <-ctx.Done():
		t.Fatal("timed out waiting for LibB export start")
	}

	if err := mgr.Close(ctx); err != nil {
		t.Fatalf("Manager.Close mid-export: %v", err)
	}
	close(gate2)

	entriesB, err := os.ReadDir(destB)
	if err != nil {
		t.Fatalf("ReadDir destB: %v", err)
	}
	for _, e := range entriesB {
		if strings.HasPrefix(e.Name(), ".folio-export-") {
			t.Fatalf("leftover temp file after shutdown: %s", e.Name())
		}
	}

	// Reopening Library B must succeed cleanly.
	mgr2, err := library.NewManager(ctx, appDir, library.WithMediaBackend(media.NewBackend()), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("reopen NewManager after mid-export shutdown: %v", err)
	}
	_ = mgr2.Close(ctx)
}

func TestSessionExportWithWatermarkAndEXIFFrameOverridesAndNoMtimeLeak(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()

	backend := media.NewBackend()
	mgr, err := library.NewManager(
		ctx,
		filepath.Join(t.TempDir(), "app"),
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
	rootDir := filepath.Join(t.TempDir(), "PNGs")
	rawA := writeRealPNG(t, filepath.Join(rootDir, "annotated.png"), 640, 400, color.NRGBA{R: 120, G: 90, B: 60, A: 255})
	rawB := writeRealPNG(t, filepath.Join(rootDir, "unannotated.png"), 640, 400, color.NRGBA{R: 60, G: 110, B: 160, A: 255})

	root, err := sess.AddRoot(ctx, rootDir, "PNGs")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}
	if _, err := sess.Scan(ctx, library.NewMediaProber(backend), library.ScanOptions{RootIDs: []int64{root.ID}}); err != nil {
		t.Fatalf("Scan: %v", err)
	}

	assets, err := sess.Store.Queries().ListAssetsByRoot(ctx, root.ID)
	if err != nil {
		t.Fatalf("ListAssetsByRoot: %v", err)
	}
	byName := make(map[string]int64, len(assets))
	for _, a := range assets {
		byName[a.Filename] = a.ID
	}

	// Fill missing EXIF on annotated.png via S2 overrides, and explicitly hide lens_model.
	camMake := "FUJIFILM"
	camModel := "X-T5"
	lens := "XF35mmF1.4 R"
	shutter := "1/250"
	iso := int64(400)
	capturedMS := time.Date(2026, 11, 2, 15, 0, 0, 0, time.Local).UnixNano()
	if _, err := sess.UpdateAssetExifOverride(ctx, byName["annotated.png"], library.ExifOverridePatch{
		Field:       library.ExifFieldMake,
		StringValue: &camMake,
	}); err != nil {
		t.Fatalf("override make: %v", err)
	}
	if _, err := sess.UpdateAssetExifOverride(ctx, byName["annotated.png"], library.ExifOverridePatch{
		Field:       library.ExifFieldModel,
		StringValue: &camModel,
	}); err != nil {
		t.Fatalf("override model: %v", err)
	}
	if _, err := sess.UpdateAssetExifOverride(ctx, byName["annotated.png"], library.ExifOverridePatch{
		Field:       library.ExifFieldLensModel,
		StringValue: &lens,
		Hidden:      true,
	}); err != nil {
		t.Fatalf("override lens hidden: %v", err)
	}
	if _, err := sess.UpdateAssetExifOverride(ctx, byName["annotated.png"], library.ExifOverridePatch{
		Field:       library.ExifFieldShutterSpeed,
		StringValue: &shutter,
	}); err != nil {
		t.Fatalf("override shutter: %v", err)
	}
	if _, err := sess.UpdateAssetExifOverride(ctx, byName["annotated.png"], library.ExifOverridePatch{
		Field:    library.ExifFieldISO,
		IntValue: &iso,
	}); err != nil {
		t.Fatalf("override iso: %v", err)
	}
	if _, err := sess.UpdateAssetExifOverride(ctx, byName["annotated.png"], library.ExifOverridePatch{
		Field:        library.ExifFieldCapturedAt,
		CapturedAtNS: &capturedMS,
	}); err != nil {
		t.Fatalf("override captured_at: %v", err)
	}

	// Verify unannotated.png keeps nil CapturedAt in export EXIF (never leaking file mtime_ns).
	_, unannotatedExif, err := sess.ResolveAssetExportExif(ctx, byName["unannotated.png"])
	if err != nil {
		t.Fatalf("ResolveAssetExportExif unannotated: %v", err)
	}
	if unannotatedExif.CapturedAt != nil || unannotatedExif.Make != "" || unannotatedExif.Model != "" {
		t.Fatalf("expected empty EXIF for unannotated PNG (no mtime_ns leak), got %+v", unannotatedExif)
	}

	_, annotatedExif, err := sess.ResolveAssetExportExif(ctx, byName["annotated.png"])
	if err != nil {
		t.Fatalf("ResolveAssetExportExif annotated: %v", err)
	}
	if annotatedExif.Make != "FUJIFILM" || annotatedExif.Model != "X-T5" || annotatedExif.LensModel != "" || annotatedExif.CapturedAt == nil {
		t.Fatalf("unexpected resolved annotated EXIF: %+v", annotatedExif)
	}

	destDir := t.TempDir()
	frameOpts := export.FrameOptions{
		Template: export.FrameClassic,
		Tone:     export.FrameTonePaper,
		Fields:   export.DefaultFrameFields(),
	}
	if _, err := sess.StartExport(ctx, library.ExportRequest{
		AssetIDs: []int64{byName["annotated.png"], byName["unannotated.png"]},
		Options: export.Options{
			Format:          media.FormatJPEG,
			Quality:         90,
			CollisionPolicy: export.CollisionSuffix,
			DestinationDir:  destDir,
			Watermark: export.WatermarkOptions{
				Mode:          export.WatermarkText,
				Text:          "© Folio S6",
				Font:          export.WatermarkFontSans,
				Color:         export.WatermarkColorWhite,
				Shadow:        true,
				SizePercent:   4.0,
				Anchor:        export.AnchorBottomRight,
				MarginPercent: 4.0,
				Opacity:       80,
			},
			Frame: frameOpts,
		},
	}); err != nil {
		t.Fatalf("StartExport S6: %v", err)
	}
	if err := sess.WaitIdle(ctx); err != nil {
		t.Fatalf("WaitIdle S6: %v", err)
	}

	wantW, wantH := export.ComputeOutputDimensions(640, 400, 100, frameOpts)
	for _, outName := range []string{"annotated.jpg", "unannotated.jpg"} {
		outPath := filepath.Join(destDir, outName)
		meta, metaErr := backend.ReadMetadata(ctx, outPath)
		if metaErr != nil {
			t.Fatalf("ReadMetadata(%s): %v", outName, metaErr)
		}
		if meta.Width != wantW || meta.Height != wantH {
			t.Fatalf("%s dims %dx%d != want %dx%d", outName, meta.Width, meta.Height, wantW, wantH)
		}
		if meta.Make.Valid || meta.Model.Valid || meta.GPSLat.Valid || meta.CameraSerial.Valid {
			t.Fatalf("%s leaked metadata on export: %+v", outName, meta)
		}
	}

	// Verify originals remain byte-identical.
	afterA, errA := os.ReadFile(filepath.Join(rootDir, "annotated.png"))   // #nosec G304 -- reading test fixture in t.TempDir().
	afterB, errB := os.ReadFile(filepath.Join(rootDir, "unannotated.png")) // #nosec G304 -- reading test fixture in t.TempDir().
	if errA != nil || errB != nil || !bytes.Equal(afterA, rawA) || !bytes.Equal(afterB, rawB) {
		t.Fatalf("originals were modified: errA=%v errB=%v", errA, errB)
	}
}
