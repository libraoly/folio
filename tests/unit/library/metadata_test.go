package library_test

import (
	"context"
	"database/sql"
	"image/color"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"folio/internal/library"
	"folio/internal/media"
	"folio/internal/store"
)

func TestMetadataTriageTextFTSAndExifOverrides(t *testing.T) {
	ctx := context.Background()
	appDir := filepath.Join(t.TempDir(), "app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(media.NewBackend()), library.WithAutoPrewarmBudget(0))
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
	imgPath := filepath.Join(rootDir, "kyoto.png")
	pngBytes := makeTestPNG(t, 100, 80, color.RGBA{R: 120, G: 90, B: 60, A: 255})
	if err := os.WriteFile(imgPath, pngBytes, 0o600); err != nil {
		t.Fatalf("WriteFile: %v", err)
	}
	if _, err := sess.AddRoot(ctx, rootDir, "Photos"); err != nil {
		t.Fatalf("AddRoot: %v", err)
	}

	exifTime := time.Date(2025, 10, 12, 8, 30, 0, 0, time.UTC).UnixNano()
	prober := &stubExifProber{
		res: library.ProbeResult{
			Width:       100,
			Height:      80,
			Orientation: 1,
			Exif: library.ExifSnapshot{
				Make:            sql.NullString{String: "Leica", Valid: true},
				Model:           sql.NullString{String: "M11", Valid: true},
				LensModel:       sql.NullString{String: "Summilux 35", Valid: true},
				FocalLengthMM:   sql.NullFloat64{Float64: 35, Valid: true},
				FocalLength35MM: sql.NullInt64{Int64: 35, Valid: true},
				Aperture:        sql.NullFloat64{Float64: 1.4, Valid: true},
				ShutterSpeed:    sql.NullString{String: "1/500", Valid: true},
				ISO:             sql.NullInt64{Int64: 64, Valid: true},
				ExposureBias:    sql.NullFloat64{Float64: -0.3, Valid: true},
				CapturedAt:      sql.NullInt64{Int64: exifTime, Valid: true},
				ColorSpace:      sql.NullString{String: "Display P3", Valid: true},
			},
		},
	}
	if _, err := sess.Scan(ctx, prober, library.ScanOptions{}); err != nil {
		t.Fatalf("Scan: %v", err)
	}

	assets, err := sess.QueryAssets(ctx, store.AssetFilter{})
	if err != nil || len(assets) != 1 {
		t.Fatalf("QueryAssets: len=%d err=%v", len(assets), err)
	}
	assetID := assets[0].ID

	// 1. Validation rejects out-of-range rating and unknown pick status.
	badRating := int64(6)
	if _, err := sess.UpdateAssetMetadata(ctx, assetID, library.AssetMetadataPatch{Rating: &badRating}); err == nil {
		t.Fatal("expected error for rating=6")
	}
	badPick := "starred"
	if _, err := sess.UpdateAssetMetadata(ctx, assetID, library.AssetMetadataPatch{PickStatus: &badPick}); err == nil {
		t.Fatal("expected error for invalid pick status")
	}

	// 2. Triage updates rating & pick_status cleanly.
	rating := int64(4)
	pick := "pick"
	d1, err := sess.UpdateAssetMetadata(ctx, assetID, library.AssetMetadataPatch{Rating: &rating, PickStatus: &pick})
	if err != nil {
		t.Fatalf("UpdateAssetMetadata triage: %v", err)
	}
	if d1.Asset.Rating != 4 || d1.Asset.PickStatus != "pick" {
		t.Fatalf("unexpected triage result: rating=%d pick=%q", d1.Asset.Rating, d1.Asset.PickStatus)
	}

	// 3. Text metadata updates sync with FTS5 external content table.
	title := "Arashiyama Morning"
	caption := "Bamboo grove mist"
	alt := "Sunlight through tall bamboo"
	d2, err := sess.UpdateAssetMetadata(ctx, assetID, library.AssetMetadataPatch{
		Title:   &title,
		Caption: &caption,
		Alt:     &alt,
	})
	if err != nil {
		t.Fatalf("UpdateAssetMetadata text: %v", err)
	}
	if d2.Asset.Title != title || d2.Asset.Caption != caption || d2.Asset.Alt != alt {
		t.Fatalf("unexpected text metadata: %+v", d2.Asset)
	}
	var ftsID int64
	if err := sess.ReadStore.DB().QueryRowContext(ctx, `SELECT rowid FROM fts_assets WHERE fts_assets MATCH '"Arashiyama"'`).Scan(&ftsID); err != nil {
		t.Fatalf("FTS5 lookup after metadata update: %v", err)
	}
	if ftsID != assetID {
		t.Fatalf("FTS5 matched rowid %d, want %d", ftsID, assetID)
	}

	// 4. EXIF override: set lens_model, aperture, and captured_at -> syncs assets.captured_at.
	newLens := "Noctilux 50"
	d3, err := sess.UpdateAssetExifOverride(ctx, assetID, library.ExifOverridePatch{
		Field:       library.ExifFieldLensModel,
		StringValue: &newLens,
	})
	if err != nil {
		t.Fatalf("UpdateAssetExifOverride lens_model: %v", err)
	}
	if d3.Override == nil || !d3.Override.LensModel.Valid || d3.Override.LensModel.String != newLens {
		t.Fatalf("expected lens_model override %q, got %+v", newLens, d3.Override)
	}

	newCaptured := time.Date(2024, 1, 2, 12, 0, 0, 0, time.UTC).UnixNano()
	d4, err := sess.UpdateAssetExifOverride(ctx, assetID, library.ExifOverridePatch{
		Field:        library.ExifFieldCapturedAt,
		CapturedAtNS: &newCaptured,
	})
	if err != nil {
		t.Fatalf("UpdateAssetExifOverride captured_at: %v", err)
	}
	if !d4.Asset.CapturedAt.Valid || d4.Asset.CapturedAt.Int64 != newCaptured {
		t.Fatalf("expected assets.captured_at=%d, got %+v", newCaptured, d4.Asset.CapturedAt)
	}

	// 5. Hide captured_at and exposure_bias -> cleared_fields sorted & assets.captured_at becomes NULL.
	d5, err := sess.UpdateAssetExifOverride(ctx, assetID, library.ExifOverridePatch{
		Field:  library.ExifFieldExposureBias,
		Hidden: true,
	})
	if err != nil {
		t.Fatalf("hide exposure_bias: %v", err)
	}
	d6, err := sess.UpdateAssetExifOverride(ctx, assetID, library.ExifOverridePatch{
		Field:  library.ExifFieldCapturedAt,
		Hidden: true,
	})
	if err != nil {
		t.Fatalf("hide captured_at: %v", err)
	}
	if !slices.Equal(d6.ClearedFields, []string{"captured_at", "exposure_bias"}) {
		t.Fatalf("unexpected ClearedFields: %v (d5=%v)", d6.ClearedFields, d5.ClearedFields)
	}
	if d6.Asset.CapturedAt.Valid {
		t.Fatalf("expected NULL assets.captured_at when hidden, got %+v", d6.Asset.CapturedAt)
	}

	// 6. In-place file update rescan preserves overrides and cleared_fields while refreshing asset_exif.
	if err := os.WriteFile(imgPath, append(pngBytes, 0x00), 0o600); err != nil {
		t.Fatalf("modify file: %v", err)
	}
	nowTime := time.Now().Add(2 * time.Second)
	if err := os.Chtimes(imgPath, nowTime, nowTime); err != nil {
		t.Fatalf("Chtimes: %v", err)
	}
	prober.res.Exif.ISO = sql.NullInt64{Int64: 125, Valid: true}
	if _, err := sess.Scan(ctx, prober, library.ScanOptions{}); err != nil {
		t.Fatalf("rescan after content edit: %v", err)
	}
	dAfterScan, err := sess.GetAssetDetail(ctx, assetID)
	if err != nil {
		t.Fatalf("GetAssetDetail after rescan: %v", err)
	}
	if dAfterScan.Exif == nil || dAfterScan.Exif.Iso.Int64 != 125 {
		t.Fatalf("expected refreshed asset_exif ISO=125, got %+v", dAfterScan.Exif)
	}
	if dAfterScan.Override == nil || dAfterScan.Override.LensModel.String != newLens {
		t.Fatalf("expected lens_model override preserved after rescan, got %+v", dAfterScan.Override)
	}
	if dAfterScan.Asset.CapturedAt.Valid {
		t.Fatalf("expected hidden captured_at to remain NULL after rescan, got %+v", dAfterScan.Asset.CapturedAt)
	}

	// 7. Restore all overrides -> empty override row is deleted and assets.captured_at returns to exifTime.
	for _, field := range []string{library.ExifFieldLensModel, library.ExifFieldExposureBias, library.ExifFieldCapturedAt} {
		if _, err := sess.UpdateAssetExifOverride(ctx, assetID, library.ExifOverridePatch{
			Field:   field,
			Restore: true,
		}); err != nil {
			t.Fatalf("restore %s: %v", field, err)
		}
	}
	dRestored, err := sess.GetAssetDetail(ctx, assetID)
	if err != nil {
		t.Fatalf("GetAssetDetail restored: %v", err)
	}
	if dRestored.Override != nil || len(dRestored.ClearedFields) != 0 {
		t.Fatalf("expected empty override deleted, got override=%+v cleared=%v", dRestored.Override, dRestored.ClearedFields)
	}
	if !dRestored.Asset.CapturedAt.Valid || dRestored.Asset.CapturedAt.Int64 != exifTime {
		t.Fatalf("expected restored assets.captured_at=%d, got %+v", exifTime, dRestored.Asset.CapturedAt)
	}
}

type stubExifProber struct {
	res library.ProbeResult
}

func (p *stubExifProber) Probe(_ context.Context, _ string, _ string) (library.ProbeResult, error) {
	return p.res, nil
}
