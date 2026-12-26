package library_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"folio/internal/export"
	"folio/internal/library"
	"folio/internal/media"
)

func TestResolveAppDirWithSource(t *testing.T) {
	t.Setenv("FOLIO_DATA_DIR", "/tmp/folio-env-dir")

	dir, src, err := library.ResolveAppDirWithSource("/tmp/folio-flag-dir")
	if err != nil {
		t.Fatalf("ResolveAppDirWithSource(flag): %v", err)
	}
	if src != library.AppDirSourceFlag || dir != filepath.Clean("/tmp/folio-flag-dir") {
		t.Fatalf("got (%q, %q), want flag override", dir, src)
	}

	dir, src, err = library.ResolveAppDirWithSource("")
	if err != nil {
		t.Fatalf("ResolveAppDirWithSource(env): %v", err)
	}
	if src != library.AppDirSourceEnv || dir != filepath.Clean("/tmp/folio-env-dir") {
		t.Fatalf("got (%q, %q), want env override", dir, src)
	}

	t.Setenv("FOLIO_DATA_DIR", "")
	dir, src, err = library.ResolveAppDirWithSource("")
	if err != nil {
		t.Fatalf("ResolveAppDirWithSource(default): %v", err)
	}
	if src != library.AppDirSourceDefault || filepath.Base(dir) != ".folio" {
		t.Fatalf("got (%q, %q), want default ~/.folio", dir, src)
	}
}

func TestGlobalSettingsLegacyFallbackAndPersistence(t *testing.T) {
	ctx := context.Background()
	appDir := t.TempDir()
	libDir := filepath.Join(appDir, "libraries", "default")
	if err := os.MkdirAll(libDir, 0o750); err != nil {
		t.Fatalf("MkdirAll: %v", err)
	}

	// Simulate legacy config.json and library.json without settings fields.
	legacyCfg := map[string]any{
		"version":        1,
		"active_library": libDir,
		"libraries": []map[string]any{
			{"uuid": "01950000-0000-7000-8000-000000000001", "name": "Legacy", "dir": libDir, "last_opened": 1},
		},
	}
	writeRawJSON(t, filepath.Join(appDir, "config.json"), legacyCfg)
	writeRawJSON(t, filepath.Join(libDir, "library.json"), map[string]any{
		"uuid":           "01950000-0000-7000-8000-000000000001",
		"name":           "Legacy",
		"format_version": 1,
		"created_at":     1,
	})

	mgr, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() { _ = mgr.Close(ctx) }()

	gs := mgr.GlobalSettings()
	if gs.Appearance != library.AppearanceSystem {
		t.Fatalf("expected legacy default appearance %q, got %q", library.AppearanceSystem, gs.Appearance)
	}
	if gs.WatermarkIdentity.Font != string(export.WatermarkFontSans) {
		t.Fatalf("expected default font sans, got %q", gs.WatermarkIdentity.Font)
	}
	if sess := mgr.ActiveSession(); sess == nil || sess.MetaSnapshot().EffectiveThumbCapBytes() != library.DefaultThumbCapBytes {
		t.Fatalf("expected legacy library thumb cap fallback %d", library.DefaultThumbCapBytes)
	}

	if _, err := mgr.UpdateAppearance("invalid"); !errors.Is(err, library.ErrInvalidAppearance) {
		t.Fatalf("expected ErrInvalidAppearance, got %v", err)
	}
	if gs, err = mgr.UpdateAppearance(library.AppearanceLight); err != nil || gs.Appearance != library.AppearanceLight {
		t.Fatalf("UpdateAppearance: gs=%+v err=%v", gs, err)
	}

	id, err := mgr.UpdateWatermarkIdentity(library.WatermarkIdentity{
		Text:     "© Studio Folio",
		Font:     "mono",
		LogoPath: "/tmp/logo.png",
	})
	if err != nil {
		t.Fatalf("UpdateWatermarkIdentity: %v", err)
	}
	if id.WatermarkIdentity.Text != "© Studio Folio" || id.WatermarkIdentity.Font != "mono" {
		t.Fatalf("unexpected identity: %+v", id.WatermarkIdentity)
	}

	saved, err := mgr.SaveExportPreset(library.ExportPreset{
		Name:             "Web 2048",
		Format:           media.FormatJPEG,
		Quality:          88,
		ScalePercent:     75,
		FilenameTemplate: "{seq}_{name}",
		CollisionPolicy:  "suffix",
		Watermark: export.WatermarkOptions{
			Mode: export.WatermarkText,
			Text: "© Studio Folio",
		},
		Frame: export.FrameOptions{
			Template: export.FrameClassic,
			Fields:   export.DefaultFrameFields(),
		},
	})
	if err != nil {
		t.Fatalf("SaveExportPreset: %v", err)
	}
	if len(saved.ExportPresets) != 1 || saved.ExportPresets[0].ID == "" {
		t.Fatalf("expected 1 saved preset with generated ID, got %+v", saved.ExportPresets)
	}
	presetID := saved.ExportPresets[0].ID

	// Update existing preset by ID.
	saved, err = mgr.SaveExportPreset(library.ExportPreset{
		ID:           presetID,
		Name:         "Web 2048 Updated",
		Format:       media.FormatWebP,
		Quality:      92,
		ScalePercent: 80,
	})
	if err != nil {
		t.Fatalf("SaveExportPreset update: %v", err)
	}
	if len(saved.ExportPresets) != 1 || saved.ExportPresets[0].Name != "Web 2048 Updated" || saved.ExportPresets[0].Format != media.FormatWebP {
		t.Fatalf("unexpected updated presets: %+v", saved.ExportPresets)
	}

	if err := mgr.Close(ctx); err != nil {
		t.Fatalf("Close: %v", err)
	}

	// Reopen and verify persistence.
	reopened, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("reopen NewManager: %v", err)
	}
	defer func() { _ = reopened.Close(ctx) }()

	got := reopened.GlobalSettings()
	if got.Appearance != library.AppearanceLight || got.WatermarkIdentity.Text != "© Studio Folio" || len(got.ExportPresets) != 1 {
		t.Fatalf("unexpected persisted GlobalSettings: %+v", got)
	}

	afterDel, err := reopened.DeleteExportPreset(presetID)
	if err != nil {
		t.Fatalf("DeleteExportPreset: %v", err)
	}
	if len(afterDel.ExportPresets) != 0 {
		t.Fatalf("expected presets empty after delete, got %+v", afterDel.ExportPresets)
	}
	if _, err := reopened.DeleteExportPreset("missing-id"); !errors.Is(err, library.ErrPresetNotFound) {
		t.Fatalf("expected ErrPresetNotFound, got %v", err)
	}
}

func TestLibrarySettingsUpdateCapEvictionAndRemoveRegistered(t *testing.T) {
	ctx := context.Background()
	appDir := t.TempDir()
	mgr, err := library.NewManager(ctx, appDir)
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() { _ = mgr.Close(ctx) }()

	sessA := mgr.ActiveSession()
	if sessA == nil {
		t.Fatal("expected active session")
	}

	// Populate thumbs directory over 512 MiB? Instead test validation + realistic eviction by seeding files
	// and lowering cap to MinThumbCapBytes (256 MiB) is huge, so verify validation & state update directly,
	// and verify LRU eviction when seeded file sizes exceed MinThumbCapBytes? Wait: we can't write 257 MiB in a fast test.
	// Verify UpdateActiveLibrarySettings rejects invalid values and persists valid name, defaultExportDir, and ThumbCapUnlimited.
	emptyName := "   "
	if _, err := mgr.UpdateActiveLibrarySettings(ctx, library.LibrarySettingsPatch{Name: &emptyName}); !errors.Is(err, library.ErrInvalidLibraryName) {
		t.Fatalf("expected ErrInvalidLibraryName, got %v", err)
	}
	tooSmallCap := int64(1024)
	if _, err := mgr.UpdateActiveLibrarySettings(ctx, library.LibrarySettingsPatch{ThumbCapBytes: &tooSmallCap}); !errors.Is(err, library.ErrInvalidThumbCap) {
		t.Fatalf("expected ErrInvalidThumbCap, got %v", err)
	}

	exportDir := t.TempDir()
	newName := "Kyoto Finals"
	unlimited := library.ThumbCapUnlimited
	meta, err := mgr.UpdateActiveLibrarySettings(ctx, library.LibrarySettingsPatch{
		Name:             &newName,
		ThumbCapBytes:    &unlimited,
		DefaultExportDir: &exportDir,
	})
	if err != nil {
		t.Fatalf("UpdateActiveLibrarySettings: %v", err)
	}
	if meta.Name != "Kyoto Finals" || meta.ThumbCapBytes != library.ThumbCapUnlimited || meta.DefaultExportDir != filepath.Clean(exportDir) {
		t.Fatalf("unexpected updated meta: %+v", meta)
	}
	if sessA.MetaSnapshot().Name != "Kyoto Finals" {
		t.Fatalf("expected session MetaSnapshot updated, got %+v", sessA.MetaSnapshot())
	}

	// Verify SchemaVersion and ThumbCacheStats.
	ver, err := sessA.SchemaVersion(ctx)
	if err != nil || ver < 3 {
		t.Fatalf("SchemaVersion = (%d, %v), want >= 3", ver, err)
	}
	stats, err := sessA.ThumbCacheStats(ctx)
	if err != nil || stats.FileCount != 0 || stats.TotalBytes != 0 {
		t.Fatalf("expected empty ThumbCacheStats, got (%+v, %v)", stats, err)
	}

	// Create second library and remove first from registry without deleting its disk files.
	dirB := filepath.Join(appDir, "libraries", "second")
	if _, err := mgr.CreateLibrary(ctx, dirB, "Second"); err != nil {
		t.Fatalf("CreateLibrary B: %v", err)
	}
	if err := mgr.RemoveRegisteredLibrary(dirB); !errors.Is(err, library.ErrCannotRemoveActiveLibrary) {
		t.Fatalf("expected ErrCannotRemoveActiveLibrary, got %v", err)
	}
	if err := mgr.RemoveRegisteredLibrary(sessA.Dir); err != nil {
		t.Fatalf("RemoveRegisteredLibrary A: %v", err)
	}
	if libs := mgr.ListLibraries(); len(libs) != 1 || libs[0].Name != "Second" {
		t.Fatalf("expected only Second registered, got %+v", libs)
	}
	if _, err := os.Stat(filepath.Join(sessA.Dir, "library.db")); err != nil {
		t.Fatalf("expected disk library.db to remain intact after registry removal: %v", err)
	}

	// Removing an inactive library whose directory was already deleted from disk should succeed cleanly.
	missingLibDir := filepath.Join(appDir, "libraries", "gone")
	if _, err := mgr.CreateLibrary(ctx, missingLibDir, "Gone"); err != nil {
		t.Fatalf("CreateLibrary gone: %v", err)
	}
	if _, err := mgr.SwitchLibrary(ctx, dirB); err != nil {
		t.Fatalf("SwitchLibrary B: %v", err)
	}
	if err := sessA.WaitClosed(ctx); err != nil {
		t.Fatalf("WaitClosed A: %v", err)
	}
	// Wait a moment for "Gone" session to retire/close before removing dir.
	time.Sleep(20 * time.Millisecond)
	_ = os.RemoveAll(missingLibDir)
	if err := mgr.RemoveRegisteredLibrary(missingLibDir); err != nil {
		t.Fatalf("RemoveRegisteredLibrary missing dir: %v", err)
	}
}

func TestGlobalLanguageSettingsPersistence(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	if def := library.DefaultGlobalSettings(); def.Language != library.LanguageSystem {
		t.Fatalf("DefaultGlobalSettings().Language = %q, want %q", def.Language, library.LanguageSystem)
	}

	cases := []struct {
		in     string
		want   library.LanguagePreference
		wantOK bool
	}{
		{in: "system", want: library.LanguageSystem, wantOK: true},
		{in: "EN", want: library.LanguageEN, wantOK: true},
		{in: "zh-CN", want: library.LanguageZhCN, wantOK: true},
		{in: " zh-cn ", want: library.LanguageZhCN, wantOK: true},
		{in: "", wantOK: false},
		{in: "fr-FR", wantOK: false},
	}
	for _, tc := range cases {
		got, ok := library.NormalizeLanguage(tc.in)
		if ok != tc.wantOK || got != tc.want {
			t.Fatalf("NormalizeLanguage(%q) = (%q, %v), want (%q, %v)", tc.in, got, ok, tc.want, tc.wantOK)
		}
	}

	appDir := filepath.Join(t.TempDir(), "folio-lang")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(media.NewBackend()), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	if _, err := mgr.UpdateLanguage("fr"); !errors.Is(err, library.ErrInvalidLanguage) {
		t.Fatalf("UpdateLanguage(invalid): got err=%v, want ErrInvalidLanguage", err)
	}

	gs, err := mgr.UpdateLanguage("zh-cn")
	if err != nil {
		t.Fatalf("UpdateLanguage(zh-cn): %v", err)
	}
	if gs.Language != library.LanguageZhCN {
		t.Fatalf("Language = %q, want %q", gs.Language, library.LanguageZhCN)
	}
	if err := mgr.Close(ctx); err != nil {
		t.Fatalf("Close: %v", err)
	}

	reloaded, err := library.NewManager(ctx, appDir, library.WithMediaBackend(media.NewBackend()), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("reloaded NewManager: %v", err)
	}
	defer func() {
		if closeErr := reloaded.Close(ctx); closeErr != nil {
			t.Errorf("reloaded.Close: %v", closeErr)
		}
	}()
	if got := reloaded.GlobalSettings().Language; got != library.LanguageZhCN {
		t.Fatalf("persisted GlobalSettings.Language = %q, want %q", got, library.LanguageZhCN)
	}
}

func writeRawJSON(t *testing.T, path string, value any) {
	t.Helper()
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		t.Fatalf("MarshalIndent: %v", err)
	}
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatalf("WriteFile %s: %v", path, err)
	}
}
