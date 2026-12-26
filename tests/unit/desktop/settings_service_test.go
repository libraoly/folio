package desktop_test

import (
	"context"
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

func TestSettingsServiceAndAppState(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	appDir := filepath.Join(t.TempDir(), "folio-app")
	mgr, err := library.NewManager(ctx, appDir, library.WithMediaBackend(media.NewBackend()), library.WithAutoPrewarmBudget(0))
	if err != nil {
		t.Fatalf("NewManager: %v", err)
	}
	defer func() {
		if closeErr := mgr.Close(ctx); closeErr != nil {
			t.Errorf("Manager.Close: %v", closeErr)
		}
	}()

	logger, logDir, closeLog := desktop.OpenAppLogger(appDir)
	defer closeLog()

	rt := desktop.NewRuntime(mgr, logger)
	rt.SetDiagnostics(library.AppDirSourceEnv, logDir, nil)
	picker := &testkit.StubDirectoryPicker{}
	rt.SetPicker(picker)

	libSvc := desktop.NewLibraryService(rt)
	settingsSvc := desktop.NewSettingsService(rt)

	snap, err := settingsSvc.GetSettings(ctx)
	if err != nil {
		t.Fatalf("GetSettings: %v", err)
	}
	if snap.Global.Appearance != "system" {
		t.Fatalf("expected default appearance 'system', got %q", snap.Global.Appearance)
	}
	if snap.AppData.AppDirSource != string(library.AppDirSourceEnv) || snap.AppData.LogDir != logDir {
		t.Fatalf("unexpected AppData: %+v", snap.AppData)
	}
	if snap.Library.SchemaVersion < 3 || snap.Library.FormatVersion != 1 {
		t.Fatalf("unexpected Library versions: %+v", snap.Library)
	}
	if snap.About.Version == "" || len(snap.About.SupportedExportFormats) < 3 {
		t.Fatalf("unexpected About info: %+v", snap.About)
	}

	// Update appearance and verify AppState reflects it.
	gs, err := settingsSvc.UpdateAppearance(ctx, "light")
	if err != nil || gs.Appearance != "light" {
		t.Fatalf("UpdateAppearance: gs=%+v err=%v", gs, err)
	}
	appState, err := libSvc.GetAppState(ctx)
	if err != nil || appState.Appearance != "light" || !appState.ActiveLibrary.Exists {
		t.Fatalf("GetAppState: state=%+v err=%v", appState, err)
	}

	// Update watermark identity and export presets.
	gs, err = settingsSvc.UpdateWatermarkIdentity(ctx, desktop.WatermarkIdentityDTO{
		Text:     "© Folio Studio",
		Font:     "italic",
		LogoPath: "/tmp/logo.png",
	})
	if err != nil || gs.WatermarkIdentity.Text != "© Folio Studio" || gs.WatermarkIdentity.Font != "italic" {
		t.Fatalf("UpdateWatermarkIdentity: gs=%+v err=%v", gs, err)
	}

	gs, err = settingsSvc.SaveExportPreset(ctx, desktop.ExportPresetDTO{
		Name:         "Gallery JPEG",
		Format:       "jpeg",
		Quality:      92,
		ScalePercent: 80,
		Frame: desktop.FrameOptionsDTO{
			Template: "gallery",
			Tone:     "paper",
			Fields:   desktop.FrameFieldsDTO{Camera: true, Lens: true, Settings: true, Date: true},
		},
	})
	if err != nil || len(gs.ExportPresets) != 1 {
		t.Fatalf("SaveExportPreset: gs=%+v err=%v", gs, err)
	}
	presetID := gs.ExportPresets[0].ID

	gs, err = settingsSvc.DeleteExportPreset(ctx, presetID)
	if err != nil || len(gs.ExportPresets) != 0 {
		t.Fatalf("DeleteExportPreset: gs=%+v err=%v", gs, err)
	}

	// Update library name, cache cap, and default export directory.
	customExportDir := t.TempDir()
	newName := "Portraits 2026"
	unlimited := library.ThumbCapUnlimited
	libSettings, err := settingsSvc.UpdateLibrarySettings(ctx, desktop.UpdateLibrarySettingsRequestDTO{
		Name:             &newName,
		ThumbCapBytes:    &unlimited,
		DefaultExportDir: &customExportDir,
	})
	if err != nil {
		t.Fatalf("UpdateLibrarySettings: %v", err)
	}
	if libSettings.Name != "Portraits 2026" || libSettings.ThumbCapBytes != library.ThumbCapUnlimited {
		t.Fatalf("unexpected libSettings: %+v", libSettings)
	}
	appState, err = libSvc.GetAppState(ctx)
	if err != nil || appState.DefaultExportDir != filepath.Clean(customExportDir) || appState.ActiveLibrary.Name != "Portraits 2026" {
		t.Fatalf("unexpected AppState after UpdateLibrarySettings: %+v err=%v", appState, err)
	}

	stats, err := settingsSvc.GetStorageStats(ctx)
	if err != nil || stats.CapBytes != library.ThumbCapUnlimited || stats.UsedBytes != 0 {
		t.Fatalf("unexpected StorageStats: %+v err=%v", stats, err)
	}

	// Create second library and remove first from registry.
	firstDir := appState.ActiveLibrary.Dir
	secondDir := filepath.Join(t.TempDir(), "second-lib")
	if _, err := mgr.CreateLibrary(ctx, secondDir, "Second Lib"); err != nil {
		t.Fatalf("CreateLibrary: %v", err)
	}
	if _, err := settingsSvc.RemoveRegisteredLibrary(ctx, secondDir); err == nil || !strings.Contains(err.Error(), "Cannot remove active library") {
		t.Fatalf("expected error removing active library, got %v", err)
	}
	nextState, err := settingsSvc.RemoveRegisteredLibrary(ctx, firstDir)
	if err != nil || len(nextState.Libraries) != 1 || nextState.Libraries[0].Name != "Second Lib" {
		t.Fatalf("unexpected state after RemoveRegisteredLibrary: %+v err=%v", nextState, err)
	}

	// PickDefaultExportDir delegates to DirectoryPicker.
	picker.Chosen = customExportDir
	picked, err := settingsSvc.PickDefaultExportDir(ctx)
	if err != nil || picked != customExportDir {
		t.Fatalf("PickDefaultExportDir = (%q, %v)", picked, err)
	}

	// Test MainWindowOptionsForTheme(false) light background.
	lightOpts := desktop.MainWindowOptionsForTheme(false)
	if lightOpts.BackgroundColour.Red != 245 || lightOpts.BackgroundColour.Green != 245 || lightOpts.BackgroundColour.Blue != 245 {
		t.Fatalf("expected light RGB(245,245,245), got %+v", lightOpts.BackgroundColour)
	}

	// Verify file exists for non-empty logDir.
	if _, err := os.Stat(filepath.Join(logDir, desktop.LogFileName)); err != nil {
		t.Fatalf("expected log file: %v", err)
	}

	// UpdateLanguage validates input, persists choice, and stays safe without an active Wails app.
	gs, err = settingsSvc.UpdateLanguage(ctx, "zh-CN")
	if err != nil || gs.Language != "zh-CN" {
		t.Fatalf("UpdateLanguage(zh-CN): gs=%+v err=%v", gs, err)
	}
	appState, err = libSvc.GetAppState(ctx)
	if err != nil || appState.Language != "zh-CN" {
		t.Fatalf("AppState.Language = %q err=%v, want zh-CN", appState.Language, err)
	}
	if _, err := settingsSvc.UpdateLanguage(ctx, "es-ES"); err == nil || !strings.Contains(err.Error(), "界面语言无效") {
		t.Fatalf("expected localized zh-CN error for invalid language, got %v", err)
	}
	gs, err = settingsSvc.UpdateLanguage(ctx, "en")
	if err != nil || gs.Language != "en" {
		t.Fatalf("UpdateLanguage(en): gs=%+v err=%v", gs, err)
	}
	if _, err := settingsSvc.UpdateLanguage(ctx, "es-ES"); err == nil || !strings.Contains(err.Error(), "Invalid language") {
		t.Fatalf("expected localized en error for invalid language, got %v", err)
	}
}
