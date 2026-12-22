package library_test

import (
	"bytes"
	"context"
	"database/sql"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"folio/internal/library"
	"folio/internal/store/sqlcgen"
)

func TestHashFileSmallAndLargeBoundaries(t *testing.T) {
	dir := t.TempDir()

	small := filepath.Join(dir, "small.bin")
	if err := os.WriteFile(small, []byte("hello-folio"), 0o600); err != nil {
		t.Fatalf("WriteFile small: %v", err)
	}
	h1, s1, err := library.HashFile(small)
	if err != nil {
		t.Fatalf("HashFile small: %v", err)
	}
	if s1 != 11 || len(h1) != 16 {
		t.Fatalf("unexpected small hash/size: %q %d", h1, s1)
	}

	// Large file (> 128KB): changing middle byte leaves head/tail/size identical.
	large := filepath.Join(dir, "large.bin")
	data := bytes.Repeat([]byte{0x41}, 200*1024)
	if err := os.WriteFile(large, data, 0o600); err != nil {
		t.Fatalf("WriteFile large: %v", err)
	}
	hLarge1, _, err := library.HashFile(large)
	if err != nil {
		t.Fatalf("HashFile large1: %v", err)
	}

	data[100*1024] = 0x5A
	if err := os.WriteFile(large, data, 0o600); err != nil {
		t.Fatalf("WriteFile large middle edit: %v", err)
	}
	hLarge2, _, err := library.HashFile(large)
	if err != nil {
		t.Fatalf("HashFile large2: %v", err)
	}
	if hLarge1 != hLarge2 {
		t.Fatalf("expected middle byte change outside head/tail 64KB to keep same hash (%s != %s)", hLarge1, hLarge2)
	}

	data[len(data)-1] = 0x5B
	if err := os.WriteFile(large, data, 0o600); err != nil {
		t.Fatalf("WriteFile large tail edit: %v", err)
	}
	hLarge3, _, err := library.HashFile(large)
	if err != nil {
		t.Fatalf("HashFile large3: %v", err)
	}
	if hLarge1 == hLarge3 {
		t.Fatal("expected tail byte change to alter hash")
	}
}

func TestScannerTwoPhaseMovesDuplicatesOfflineAndInPlaceUpdate(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()
	sess := mgr.ActiveSession()

	rootADir := filepath.Join(t.TempDir(), "RootA")
	rootBDir := filepath.Join(t.TempDir(), "RootB")
	if err := os.MkdirAll(rootADir, 0o750); err != nil {
		t.Fatalf("MkdirAll RootA: %v", err)
	}
	if err := os.MkdirAll(rootBDir, 0o750); err != nil {
		t.Fatalf("MkdirAll RootB: %v", err)
	}

	rootA, err := sess.AddRoot(ctx, rootADir, "RootA")
	if err != nil {
		t.Fatalf("AddRoot A: %v", err)
	}
	rootB, err := sess.AddRoot(ctx, rootBDir, "RootB")
	if err != nil {
		t.Fatalf("AddRoot B: %v", err)
	}

	// Create PNG + RAW + JPEG + ignored AppleDouble + symlink.
	pngBytes1 := makeTestPNG(t, 120, 80, color.RGBA{R: 200, G: 50, B: 50, A: 255})
	pngBytes2 := makeTestPNG(t, 64, 48, color.RGBA{R: 30, G: 120, B: 200, A: 255})
	rawBytes := []byte("RAW-CAMERA-BYTES-ARW-001")
	jpgBytes := []byte("JPEG-SIDECAR-BYTES-001")

	fileA := filepath.Join(rootADir, "shoot", "DSC0001.PNG")
	fileARW := filepath.Join(rootADir, "shoot", "DSC0001.ARW")
	fileJPG := filepath.Join(rootADir, "shoot", "DSC0001.JPG")
	fileB := filepath.Join(rootBDir, "keep.png")
	writeFileWithParents(t, fileA, pngBytes1)
	writeFileWithParents(t, fileARW, rawBytes)
	writeFileWithParents(t, fileJPG, jpgBytes)
	writeFileWithParents(t, fileB, pngBytes2)
	writeFileWithParents(t, filepath.Join(rootADir, "shoot", "._DSC0001.PNG"), pngBytes1)
	writeFileWithParents(t, filepath.Join(rootADir, ".DS_Store"), []byte("junk"))
	if err := os.Symlink(fileB, filepath.Join(rootADir, "link.png")); err != nil {
		t.Fatalf("Symlink: %v", err)
	}

	rep, err := sess.Scan(ctx, nil, library.ScanOptions{})
	if err != nil {
		t.Fatalf("Scan 1: %v", err)
	}
	if rep.OnlineRoots != 2 || rep.NewAssets != 4 {
		t.Fatalf("expected 2 online roots and 4 new assets, got %+v", rep)
	}

	// Verify RAW + JPEG are indexed as separate 1:1 assets and PNG dimensions were probed.
	assetA, err := sess.Store.Queries().GetAssetByRootRelPath(ctx, sqlcgen.GetAssetByRootRelPathParams{
		RootID:  rootA.ID,
		RelPath: "shoot/DSC0001.PNG",
	})
	if err != nil {
		t.Fatalf("GetAssetByRootRelPath PNG: %v", err)
	}
	if assetA.Width != 120 || assetA.Height != 80 {
		t.Fatalf("expected 120x80 PNG dimensions, got %dx%d", assetA.Width, assetA.Height)
	}

	// Attach curation metadata and an EXIF override to assetA + assetB.
	const overrideCaptured int64 = 1700000000000000000
	if _, err := sess.Store.DB().ExecContext(ctx,
		`UPDATE assets SET title = ?, rating = 5, pick_status = 'pick', captured_at = ? WHERE id = ?`,
		"Hero Shot", overrideCaptured, assetA.ID,
	); err != nil {
		t.Fatalf("update curation assetA: %v", err)
	}
	if _, err := sess.Store.DB().ExecContext(ctx,
		`INSERT INTO asset_exif_overrides (asset_id, captured_at, cleared_fields, updated_at) VALUES (?, ?, '', ?)`,
		assetA.ID, overrideCaptured, time.Now().UnixNano(),
	); err != nil {
		t.Fatalf("insert exif override: %v", err)
	}
	assetB, err := sess.Store.Queries().GetAssetByRootRelPath(ctx, sqlcgen.GetAssetByRootRelPathParams{
		RootID:  rootB.ID,
		RelPath: "keep.png",
	})
	if err != nil {
		t.Fatalf("GetAssetByRootRelPath keep.png: %v", err)
	}
	if _, err := sess.Store.DB().ExecContext(ctx,
		`UPDATE assets SET title = ?, rating = 4 WHERE id = ?`,
		"B Keeper", assetB.ID,
	); err != nil {
		t.Fatalf("update curation assetB: %v", err)
	}

	// Move fileB from RootB to RootA (cross-root move!) AND copy fileA to a duplicate path while fileA stays online.
	movedToA := filepath.Join(rootADir, "moved_from_b.png")
	if err := os.Rename(fileB, movedToA); err != nil {
		t.Fatalf("Rename cross-root: %v", err)
	}
	dupOfA := filepath.Join(rootBDir, "dup_a.png")
	writeFileWithParents(t, dupOfA, pngBytes1)

	// Run Scan 2 across both roots: Step 3 marks keep.png missing BEFORE Step 4 checks RootA's moved_from_b.png,
	// regardless of root order; dup_a.png matches an online row so it gets a NEW uuid.
	rep2, err := sess.Scan(ctx, nil, library.ScanOptions{})
	if err != nil {
		t.Fatalf("Scan 2: %v", err)
	}
	if rep2.Relinked != 1 || rep2.NewAssets != 1 || rep2.Missing != 1 {
		t.Fatalf("expected 1 relinked, 1 new, 1 missing in sweep, got %+v", rep2)
	}

	relinkedB, err := sess.Store.Queries().GetAssetByUUID(ctx, assetB.Uuid)
	if err != nil {
		t.Fatalf("GetAssetByUUID assetB: %v", err)
	}
	if relinkedB.RootID != rootA.ID || relinkedB.RelPath != "moved_from_b.png" || relinkedB.Status != "online" || relinkedB.Title != "B Keeper" || relinkedB.Rating != 4 || relinkedB.Rev != 1 {
		t.Fatalf("unexpected relinked assetB state: %+v", relinkedB)
	}

	dupAsset, err := sess.Store.Queries().GetAssetByRootRelPath(ctx, sqlcgen.GetAssetByRootRelPathParams{
		RootID:  rootB.ID,
		RelPath: "dup_a.png",
	})
	if err != nil {
		t.Fatalf("GetAssetByRootRelPath dup_a: %v", err)
	}
	if dupAsset.Uuid == assetA.Uuid {
		t.Fatal("duplicate of online asset must get a new uuid, not steal online uuid")
	}

	// Simulate unplugging RootB: scanning when RootB is missing marks RootB offline and keeps dup_a.png online!
	if err := os.RemoveAll(rootBDir); err != nil {
		t.Fatalf("RemoveAll rootBDir: %v", err)
	}
	rep3, err := sess.Scan(ctx, nil, library.ScanOptions{})
	if err != nil {
		t.Fatalf("Scan 3 (offline rootB): %v", err)
	}
	if rep3.OfflineRoots != 1 || rep3.Missing != 0 {
		t.Fatalf("expected 1 offline root and 0 missing assets, got %+v", rep3)
	}
	dupStillOnline, err := sess.Store.Queries().GetAssetByID(ctx, dupAsset.ID)
	if err != nil || dupStillOnline.Status != "online" {
		t.Fatalf("expected offline root asset to remain intact, got %+v err=%v", dupStillOnline, err)
	}

	// In-place re-export of fileA: rev increments, dimensions update, uuid/curation/captured_at override stay intact.
	reexportedPNG := makeTestPNG(t, 240, 160, color.RGBA{R: 10, G: 20, B: 30, A: 255})
	writeFileWithParents(t, fileA, reexportedPNG)
	rep4, err := sess.Scan(ctx, nil, library.ScanOptions{RootIDs: []int64{rootA.ID}})
	if err != nil {
		t.Fatalf("Scan 4 (in-place edit): %v", err)
	}
	if rep4.Updated != 1 || len(rep4.UpdatedUUIDs) != 1 || rep4.UpdatedUUIDs[0] != assetA.Uuid {
		t.Fatalf("expected 1 updated asset %s, got %+v", assetA.Uuid, rep4)
	}
	updatedA, err := sess.Store.Queries().GetAssetByID(ctx, assetA.ID)
	if err != nil {
		t.Fatalf("GetAssetByID updatedA: %v", err)
	}
	if updatedA.Uuid != assetA.Uuid || updatedA.Rev != 2 || updatedA.Width != 240 || updatedA.Height != 160 || updatedA.Title != "Hero Shot" || updatedA.Rating != 5 || updatedA.CapturedAt != (sql.NullInt64{Int64: overrideCaptured, Valid: true}) {
		t.Fatalf("unexpected updated assetA state: %+v", updatedA)
	}

	// Move + re-export fileARW between scans -> becomes missing -> RebindMissingAsset recovers uuid & rev+1.
	if err := os.Remove(fileARW); err != nil {
		t.Fatalf("Remove fileARW: %v", err)
	}
	rep5, err := sess.Scan(ctx, nil, library.ScanOptions{RootIDs: []int64{rootA.ID}})
	if err != nil {
		t.Fatalf("Scan 5 (missing ARW): %v", err)
	}
	if rep5.Missing != 1 {
		t.Fatalf("expected 1 missing asset, got %+v", rep5)
	}
	arwRow, err := sess.Store.Queries().GetAssetByRootRelPath(ctx, sqlcgen.GetAssetByRootRelPathParams{
		RootID:  rootA.ID,
		RelPath: "shoot/DSC0001.ARW",
	})
	if err != nil || arwRow.Status != "missing" {
		t.Fatalf("expected missing ARW row, got %+v err=%v", arwRow, err)
	}

	reboundPath := filepath.Join(rootADir, "recovered", "DSC0001_v2.ARW")
	writeFileWithParents(t, reboundPath, []byte("RE-EXPORTED-ARW-DIFFERENT-HASH"))
	if err := sess.RebindMissingAsset(ctx, nil, arwRow.ID, rootA.ID, "recovered/DSC0001_v2.ARW"); err != nil {
		t.Fatalf("RebindMissingAsset: %v", err)
	}
	reboundRow, err := sess.Store.Queries().GetAssetByID(ctx, arwRow.ID)
	if err != nil {
		t.Fatalf("GetAssetByID rebound: %v", err)
	}
	if reboundRow.Uuid != arwRow.Uuid || reboundRow.Status != "online" || reboundRow.Rev != 2 || reboundRow.RelPath != "recovered/DSC0001_v2.ARW" {
		t.Fatalf("unexpected rebound row: %+v", reboundRow)
	}
}

func TestResolveCapturedAtOrder(t *testing.T) {
	const mtime int64 = 100
	exifTS := sql.NullInt64{Int64: 200, Valid: true}
	override := &sqlcgen.AssetExifOverride{
		CapturedAt:    sql.NullInt64{Int64: 300, Valid: true},
		ClearedFields: "exposure_bias,lens_model",
	}

	if got := library.ResolveCapturedAt(mtime, exifTS, override); got != (sql.NullInt64{Int64: 300, Valid: true}) {
		t.Fatalf("expected override 300, got %+v", got)
	}
	override.ClearedFields = "captured_at,lens_model"
	if got := library.ResolveCapturedAt(mtime, exifTS, override); got.Valid {
		t.Fatalf("expected NULL when cleared_fields contains captured_at, got %+v", got)
	}
	if got := library.ResolveCapturedAt(mtime, exifTS, nil); got != exifTS {
		t.Fatalf("expected exif 200, got %+v", got)
	}
	if got := library.ResolveCapturedAt(mtime, sql.NullInt64{}, nil); got != (sql.NullInt64{Int64: mtime, Valid: true}) {
		t.Fatalf("expected mtime fallback 100, got %+v", got)
	}
}

func TestScanBatchIncrementalCountsMatchSnapshot(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()
	sess := mgr.ActiveSession()

	rootADir := filepath.Join(t.TempDir(), "RootA")
	rootBDir := filepath.Join(t.TempDir(), "RootB")
	if err := os.MkdirAll(rootADir, 0o750); err != nil {
		t.Fatalf("MkdirAll RootA: %v", err)
	}
	if err := os.MkdirAll(rootBDir, 0o750); err != nil {
		t.Fatalf("MkdirAll RootB: %v", err)
	}
	rootA, err := sess.AddRoot(ctx, rootADir, "RootA")
	if err != nil {
		t.Fatalf("AddRoot A: %v", err)
	}
	rootB, err := sess.AddRoot(ctx, rootBDir, "RootB")
	if err != nil {
		t.Fatalf("AddRoot B: %v", err)
	}

	assertLatestBatchMatchesSnapshot := func(label string, batches []library.ScanBatch) {
		t.Helper()
		if len(batches) == 0 {
			t.Fatalf("%s: expected at least 1 ScanBatch", label)
		}
		last := batches[len(batches)-1]
		snap, err := sess.CatalogSnapshot(ctx)
		if err != nil {
			t.Fatalf("%s: CatalogSnapshot: %v", label, err)
		}
		if last.TotalOnline != snap.TotalOnline || last.TotalMissing != snap.TotalMissing {
			t.Fatalf("%s: totals mismatch batch=(%d online, %d missing) snap=(%d online, %d missing)",
				label, last.TotalOnline, last.TotalMissing, snap.TotalOnline, snap.TotalMissing)
		}
		if len(last.Roots) != len(snap.Roots) {
			t.Fatalf("%s: root count mismatch batch=%d snap=%d", label, len(last.Roots), len(snap.Roots))
		}
		byRoot := make(map[int64]sqlcgen.ListRootsWithCountsRow, len(snap.Roots))
		for _, r := range snap.Roots {
			byRoot[r.ID] = r
		}
		for _, br := range last.Roots {
			sr, ok := byRoot[br.RootID]
			if !ok || br.OnlineCount != sr.OnlineCount || br.MissingCount != sr.MissingCount {
				t.Fatalf("%s: root %d count mismatch batch=%+v snap=%+v", label, br.RootID, br, sr)
			}
		}
	}

	runScan := func(label string, rootIDs ...int64) []library.ScanBatch {
		var batches []library.ScanBatch
		if _, err := sess.Scan(ctx, nil, library.ScanOptions{
			RootIDs:   rootIDs,
			BatchSize: 1,
			OnBatch: func(b library.ScanBatch) {
				batches = append(batches, b)
			},
		}); err != nil {
			t.Fatalf("%s: Scan: %v", label, err)
		}
		return batches
	}

	pngOne := makeTestPNG(t, 96, 64, color.RGBA{R: 120, G: 30, B: 200, A: 255})
	pngTwo := makeTestPNG(t, 80, 60, color.RGBA{R: 20, G: 180, B: 90, A: 255})
	fileA1 := filepath.Join(rootADir, "one.png")
	fileA2 := filepath.Join(rootADir, "two.png")
	writeFileWithParents(t, fileA1, pngOne)
	writeFileWithParents(t, fileA2, pngTwo)

	// Step 1: initial inserts.
	assertLatestBatchMatchesSnapshot("inserts", runScan("inserts", rootA.ID, rootB.ID))

	// Step 2: mtime touch on fileA1 -> actionTouch.
	future := time.Now().Add(2 * time.Second)
	if err := os.Chtimes(fileA1, future, future); err != nil {
		t.Fatalf("Chtimes fileA1: %v", err)
	}
	assertLatestBatchMatchesSnapshot("touch", runScan("touch", rootA.ID))

	// Step 3: in-place content rewrite on fileA2 -> actionUpdateContent.
	pngTwoUpdated := makeTestPNG(t, 110, 70, color.RGBA{R: 210, G: 120, B: 40, A: 255})
	writeFileWithParents(t, fileA2, pngTwoUpdated)
	assertLatestBatchMatchesSnapshot("update", runScan("update", rootA.ID))

	// Step 4: delete fileA1 in RootA -> becomes missing; then move identical bytes to RootB -> cross-root relink.
	if err := os.Remove(fileA1); err != nil {
		t.Fatalf("Remove fileA1: %v", err)
	}
	if _, err := sess.Scan(ctx, nil, library.ScanOptions{RootIDs: []int64{rootA.ID}}); err != nil {
		t.Fatalf("Scan mark missing: %v", err)
	}
	snapMissing, err := sess.CatalogSnapshot(ctx)
	if err != nil {
		t.Fatalf("CatalogSnapshot after delete: %v", err)
	}
	if snapMissing.TotalOnline != 1 || snapMissing.TotalMissing != 1 {
		t.Fatalf("expected 1 online + 1 missing before relink, got %+v", snapMissing)
	}

	writeFileWithParents(t, filepath.Join(rootBDir, "moved_one.png"), pngOne)
	relinkBatches := runScan("cross-root-relink", rootA.ID, rootB.ID)
	assertLatestBatchMatchesSnapshot("cross-root-relink", relinkBatches)
	finalSnap, err := sess.CatalogSnapshot(ctx)
	if err != nil {
		t.Fatalf("CatalogSnapshot final: %v", err)
	}
	if finalSnap.TotalOnline != 2 || finalSnap.TotalMissing != 0 {
		t.Fatalf("expected 2 online + 0 missing after relink, got %+v", finalSnap)
	}
}

func TestScanCommitErrorDoesNotDeadlockWorkers(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	mgr, err := library.NewManager(ctx, filepath.Join(t.TempDir(), "app"))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if err := mgr.Close(ctx); err != nil {
			t.Errorf("Manager.Close: %v", err)
		}
	}()

	sess := mgr.ActiveSession()
	rootDir := filepath.Join(t.TempDir(), "AbortRoot")
	pngData := makeTestPNG(t, 64, 48, color.RGBA{R: 120, G: 80, B: 40, A: 255})
	for i := range 12 {
		writeFileWithParents(t, filepath.Join(rootDir, "img_"+string(rune('a'+i))+".png"), pngData)
	}

	root, err := sess.AddRoot(ctx, rootDir, "AbortRoot")
	if err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	if _, err := sess.Store.DB().ExecContext(ctx, `
		CREATE TRIGGER fail_asset_insert
		BEFORE INSERT ON assets
		BEGIN
			SELECT RAISE(ABORT, 'forced commit error');
		END;
	`); err != nil {
		t.Fatalf("create trigger: %v", err)
	}

	_, err = sess.Scan(ctx, nil, library.ScanOptions{
		RootIDs:   []int64{root.ID},
		Workers:   2,
		BatchSize: 1,
	})
	if err == nil || !strings.Contains(err.Error(), "forced commit error") {
		t.Fatalf("expected forced commit error without deadlock, got %v", err)
	}
}

func writeFileWithParents(t *testing.T, path string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		t.Fatalf("MkdirAll %s: %v", path, err)
	}
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatalf("WriteFile %s: %v", path, err)
	}
}

func makeTestPNG(t *testing.T, w, h int, c color.RGBA) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.SetRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}
