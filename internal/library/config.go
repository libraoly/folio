package library

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"folio/internal/export"
	"folio/internal/media"
)

const (
	currentConfigVersion        = 1
	currentLibraryFormatVersion = 1

	// ThumbCapUnlimited disables automatic LRU cache eviction when stored in LibraryMeta.ThumbCapBytes.
	ThumbCapUnlimited int64 = -1
	// MinThumbCapBytes is the smallest explicit thumbnail cache cap selectable in settings (256 MiB).
	MinThumbCapBytes int64 = 256 << 20
	// MaxThumbCapBytes is the largest explicit thumbnail cache cap selectable in settings (64 GiB).
	MaxThumbCapBytes int64 = 64 << 30

	maxLibraryNameRunes   = 120
	maxPresetNameRunes    = 80
	maxWatermarkTextRunes = 200
)

var (
	ErrInvalidAppearance         = errors.New("invalid appearance preference")
	ErrInvalidLanguage           = errors.New("invalid language preference")
	ErrInvalidLibraryName        = errors.New("library name must be between 1 and 120 characters")
	ErrInvalidThumbCap           = errors.New("invalid thumbnail cache limit")
	ErrInvalidExportPreset       = errors.New("invalid export preset")
	ErrPresetNotFound            = errors.New("export preset not found")
	ErrCannotRemoveActiveLibrary = errors.New("cannot remove the active library")
	ErrLibraryNotRegistered      = errors.New("library is not registered")
	ErrInvalidWatermarkIdentity  = errors.New("invalid watermark identity")
)

// AppDirSource describes where the global Folio data directory path came from.
type AppDirSource string

const (
	AppDirSourceDefault AppDirSource = "default"
	AppDirSourceEnv     AppDirSource = "env"
	AppDirSourceFlag    AppDirSource = "flag"
)

// AppearancePreference controls the desktop appearance mode.
type AppearancePreference string

const (
	AppearanceSystem AppearancePreference = "system"
	AppearanceLight  AppearancePreference = "light"
	AppearanceDark   AppearancePreference = "dark"
)

// NormalizeAppearance parses and normalizes an appearance preference string.
func NormalizeAppearance(raw string) (AppearancePreference, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case string(AppearanceSystem):
		return AppearanceSystem, true
	case string(AppearanceLight):
		return AppearanceLight, true
	case string(AppearanceDark):
		return AppearanceDark, true
	default:
		return "", false
	}
}

// LanguagePreference controls the desktop UI and native dialog language.
type LanguagePreference string

const (
	LanguageSystem LanguagePreference = "system"
	LanguageEN     LanguagePreference = "en"
	LanguageZhCN   LanguagePreference = "zh-CN"
)

// NormalizeLanguage parses and normalizes a language preference string.
func NormalizeLanguage(raw string) (LanguagePreference, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case string(LanguageSystem):
		return LanguageSystem, true
	case string(LanguageEN):
		return LanguageEN, true
	case "zh-cn":
		return LanguageZhCN, true
	default:
		return "", false
	}
}

// WatermarkIdentity holds the global default signature text, font, and PNG logo path.
type WatermarkIdentity struct {
	Text     string `json:"text,omitempty"`
	Font     string `json:"font,omitempty"`
	LogoPath string `json:"logo_path,omitempty"`
}

// ExportPreset defines a reusable named export configuration stored globally in config.json.
type ExportPreset struct {
	ID               string                  `json:"id"`
	Name             string                  `json:"name"`
	Format           media.Format            `json:"format"`
	Quality          int                     `json:"quality"`
	ScalePercent     int                     `json:"scale_percent"`
	FilenameTemplate string                  `json:"filename_template,omitempty"`
	CollisionPolicy  string                  `json:"collision_policy,omitempty"`
	Watermark        export.WatermarkOptions `json:"watermark"`
	Frame            export.FrameOptions     `json:"frame"`
}

// GlobalSettings stores application-wide preferences inside ~/.folio/config.json.
type GlobalSettings struct {
	Appearance        AppearancePreference `json:"appearance"`
	Language          LanguagePreference   `json:"language"`
	WatermarkIdentity WatermarkIdentity    `json:"watermark_identity"`
	ExportPresets     []ExportPreset       `json:"export_presets,omitempty"`
}

// DefaultGlobalSettings returns the default application-wide preferences.
func DefaultGlobalSettings() GlobalSettings {
	return GlobalSettings{
		Appearance: AppearanceSystem,
		Language:   LanguageSystem,
	}
}

// WindowState stores desktop window dimensions and position in ~/.folio/config.json.
type WindowState struct {
	Width     int  `json:"width"`
	Height    int  `json:"height"`
	X         int  `json:"x,omitempty"`
	Y         int  `json:"y,omitempty"`
	HasPos    bool `json:"has_pos,omitempty"`
	Maximized bool `json:"maximized,omitempty"`
}

// StartupHints holds lightweight preferences read from config.json before
// acquiring the single-instance lock or opening library databases.
type StartupHints struct {
	Appearance AppearancePreference
	Language   LanguagePreference
	Window     *WindowState
}

// Config stores global application library registration, active selection, and global settings.
type Config struct {
	Version       int            `json:"version"`
	ActiveLibrary string         `json:"active_library"`
	Libraries     []LibraryEntry `json:"libraries"`
	Settings      GlobalSettings `json:"settings"`
	Window        *WindowState   `json:"window,omitempty"`
}

// ReadStartupHints reads appearance, language, and window geometry hints from
// appDir/config.json without creating directories, migrating SQLite, or scanning fonts.
func ReadStartupHints(appDir string) StartupHints {
	hints := StartupHints{
		Appearance: AppearanceSystem,
		Language:   LanguageSystem,
	}
	if strings.TrimSpace(appDir) == "" {
		return hints
	}
	cfg, found, err := readJSONFile[Config](filepath.Join(filepath.Clean(appDir), configFileName))
	if err != nil || !found {
		return hints
	}
	if app, ok := NormalizeAppearance(string(cfg.Settings.Appearance)); ok {
		hints.Appearance = app
	}
	if lang, ok := NormalizeLanguage(string(cfg.Settings.Language)); ok {
		hints.Language = lang
	}
	if cfg.Window != nil {
		w := *cfg.Window
		hints.Window = &w
	}
	return hints
}

// LibraryEntry describes a known library in ~/.folio/config.json.
type LibraryEntry struct {
	UUID       string `json:"uuid"`
	Name       string `json:"name"`
	Dir        string `json:"dir"`
	LastOpened int64  `json:"last_opened"`
}

// LibraryMeta is stored inside <libraryDir>/library.json alongside per-library settings.
type LibraryMeta struct {
	UUID             string `json:"uuid"`
	Name             string `json:"name"`
	FormatVersion    int    `json:"format_version"`
	CreatedAt        int64  `json:"created_at"`
	ThumbCapBytes    int64  `json:"thumb_cap_bytes,omitempty"`
	DefaultExportDir string `json:"default_export_dir,omitempty"`
}

// LibrarySettingsPatch describes partial updates to active library settings in library.json.
type LibrarySettingsPatch struct {
	Name             *string
	ThumbCapBytes    *int64
	DefaultExportDir *string
}

// EffectiveThumbCapBytes resolves the active cache cap from LibraryMeta,
// interpreting legacy zero values as DefaultThumbCapBytes.
func (m LibraryMeta) EffectiveThumbCapBytes() int64 {
	if m.ThumbCapBytes == 0 {
		return DefaultThumbCapBytes
	}
	return m.ThumbCapBytes
}

// ResolveAppDirWithSource returns the global Folio directory and its override source
// (--data-dir > FOLIO_DATA_DIR > ~/.folio).
func ResolveAppDirWithSource(flagDir string) (string, AppDirSource, error) {
	dir := strings.TrimSpace(flagDir)
	source := AppDirSourceFlag
	if dir == "" {
		dir = strings.TrimSpace(os.Getenv("FOLIO_DATA_DIR"))
		source = AppDirSourceEnv
	}
	if dir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", "", fmt.Errorf("resolve user home dir: %w", err)
		}
		dir = filepath.Join(home, ".folio")
		source = AppDirSourceDefault
	}
	abs, err := filepath.Abs(dir)
	if err != nil {
		return "", "", fmt.Errorf("resolve app dir: %w", err)
	}
	return filepath.Clean(abs), source, nil
}

// ResolveAppDir returns the global Folio directory (--data-dir > FOLIO_DATA_DIR > ~/.folio).
func ResolveAppDir(flagDir string) (string, error) {
	dir, _, err := ResolveAppDirWithSource(flagDir)
	return dir, err
}

// ValidateWatermarkIdentity normalizes and validates global watermark identity fields.
func ValidateWatermarkIdentity(id WatermarkIdentity) (WatermarkIdentity, error) {
	return validateWatermarkIdentity(id, true)
}

func validateWatermarkIdentity(id WatermarkIdentity, verifySystemFont bool) (WatermarkIdentity, error) {
	text := strings.ReplaceAll(id.Text, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n")
	if utf8.RuneCountInString(text) > maxWatermarkTextRunes {
		return WatermarkIdentity{}, fmt.Errorf("%w: signature text exceeds %d characters", ErrInvalidWatermarkIdentity, maxWatermarkTextRunes)
	}

	rawFont := strings.TrimSpace(id.Font)
	lowerFont := strings.ToLower(rawFont)
	var font string
	switch lowerFont {
	case "", string(export.WatermarkFontSans):
		font = string(export.WatermarkFontSans)
	case string(export.WatermarkFontMono), string(export.WatermarkFontItalic):
		font = lowerFont
	default:
		valid := export.IsWellFormedWatermarkFontID(export.WatermarkFont(rawFont))
		if verifySystemFont {
			valid = export.IsValidWatermarkFont(export.WatermarkFont(rawFont))
		}
		if !valid {
			font = string(export.WatermarkFontSans)
		} else {
			font = rawFont
		}
	}

	logoPath := strings.TrimSpace(id.LogoPath)
	if logoPath != "" {
		logoPath = filepath.Clean(logoPath)
	}

	return WatermarkIdentity{
		Text:     text,
		Font:     font,
		LogoPath: logoPath,
	}, nil
}

// ValidateExportPreset normalizes and validates a global export preset.
func ValidateExportPreset(p ExportPreset) (ExportPreset, error) {
	return validateExportPreset(p, true)
}

func validateExportPreset(p ExportPreset, verifySystemFont bool) (ExportPreset, error) {
	name := strings.TrimSpace(p.Name)
	if name == "" || utf8.RuneCountInString(name) > maxPresetNameRunes {
		return ExportPreset{}, fmt.Errorf("%w: preset name must be between 1 and %d characters", ErrInvalidExportPreset, maxPresetNameRunes)
	}

	normFmt, ok := media.ParseFormat(string(p.Format))
	if !ok {
		return ExportPreset{}, fmt.Errorf("%w: unsupported format %q", ErrInvalidExportPreset, p.Format)
	}

	quality := p.Quality
	if normFmt == media.FormatPNG {
		quality = 0
	} else {
		if quality == 0 {
			quality = export.DefaultQuality(normFmt)
		}
		if quality < 1 || quality > 100 {
			return ExportPreset{}, fmt.Errorf("%w: quality must be between 1 and 100", ErrInvalidExportPreset)
		}
	}

	scale := p.ScalePercent
	if scale == 0 {
		scale = 100
	}
	if scale < 10 || scale > 100 {
		return ExportPreset{}, fmt.Errorf("%w: scale must be between 10 and 100", ErrInvalidExportPreset)
	}

	if err := export.ValidateTemplate(p.FilenameTemplate); err != nil {
		return ExportPreset{}, fmt.Errorf("%w: %w", ErrInvalidExportPreset, err)
	}
	tmpl := strings.TrimSpace(p.FilenameTemplate)

	policy := strings.ToLower(strings.TrimSpace(p.CollisionPolicy))
	switch policy {
	case "", "ask":
		policy = "ask"
	case string(export.CollisionSuffix), string(export.CollisionSkip), string(export.CollisionOverwrite):
	default:
		return ExportPreset{}, fmt.Errorf("%w: unknown collision policy %q", ErrInvalidExportPreset, p.CollisionPolicy)
	}

	var wm export.WatermarkOptions
	var frame export.FrameOptions
	var err error
	if verifySystemFont {
		wm, frame, err = export.ValidateCompositeOptions(p.Watermark, p.Frame, false)
	} else {
		wm, frame, err = export.ValidateCompositeOptionsSyntax(p.Watermark, p.Frame)
	}
	if err != nil {
		return ExportPreset{}, fmt.Errorf("%w: %w", ErrInvalidExportPreset, err)
	}

	return ExportPreset{
		ID:               strings.TrimSpace(p.ID),
		Name:             name,
		Format:           normFmt,
		Quality:          quality,
		ScalePercent:     scale,
		FilenameTemplate: tmpl,
		CollisionPolicy:  policy,
		Watermark:        wm,
		Frame:            frame,
	}, nil
}

func normalizeGlobalSettings(raw GlobalSettings) GlobalSettings {
	out := DefaultGlobalSettings()
	if app, ok := NormalizeAppearance(string(raw.Appearance)); ok {
		out.Appearance = app
	}
	if lang, ok := NormalizeLanguage(string(raw.Language)); ok {
		out.Language = lang
	}
	if id, err := validateWatermarkIdentity(raw.WatermarkIdentity, false); err == nil {
		out.WatermarkIdentity = id
	} else {
		out.WatermarkIdentity = WatermarkIdentity{Font: string(export.WatermarkFontSans)}
	}
	if len(raw.ExportPresets) > 0 {
		out.ExportPresets = make([]ExportPreset, 0, len(raw.ExportPresets))
		seen := make(map[string]struct{}, len(raw.ExportPresets))
		for _, p := range raw.ExportPresets {
			norm, err := validateExportPreset(p, false)
			if err != nil || norm.ID == "" {
				continue
			}
			if _, dup := seen[norm.ID]; dup {
				continue
			}
			seen[norm.ID] = struct{}{}
			out.ExportPresets = append(out.ExportPresets, norm)
		}
	}
	return out
}

func readJSONFile[T any](path string) (T, bool, error) {
	var zero T
	data, err := os.ReadFile(path) // #nosec G304 -- config/meta paths are resolved inside validated app/library dirs.
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return zero, false, nil
		}
		return zero, false, err
	}
	var out T
	if err := json.Unmarshal(data, &out); err != nil {
		return zero, true, fmt.Errorf("decode %s: %w", filepath.Base(path), err)
	}
	return out, true, nil
}

func writeJSONAtomic(path string, value any) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return fmt.Errorf("create json dir: %w", err)
	}

	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal %s: %w", filepath.Base(path), err)
	}
	data = append(data, '\n')

	tmp, err := os.CreateTemp(dir, ".tmp-*.json")
	if err != nil {
		return fmt.Errorf("create temp file: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write temp file: %w", err)
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("chmod temp file: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("sync temp file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp file: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("rename %s: %w", filepath.Base(path), err)
	}
	cleanup = false
	return nil
}
