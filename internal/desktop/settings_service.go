package desktop

import (
	"context"
	"errors"

	"folio/internal/desktop/native"
	"folio/internal/export"
	"folio/internal/library"
	"folio/internal/media"
)

// SettingsService exposes global settings, active library settings, storage stats,
// diagnostics, and registered library management to the desktop UI.
type SettingsService struct {
	rt *Runtime
}

// NewSettingsService constructs a SettingsService bound to rt.
func NewSettingsService(rt *Runtime) *SettingsService {
	return &SettingsService{rt: rt}
}

// GetSettings returns global settings, active library settings, data paths, and build info.
func (s *SettingsService) GetSettings(ctx context.Context) (SettingsSnapshotDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return SettingsSnapshotDTO{}, s.rt.UserError("load settings", err)
	}

	schemaVer, err := sess.SchemaVersion(ctx)
	if err != nil {
		return SettingsSnapshotDTO{}, s.rt.UserError("load settings", err)
	}

	meta := sess.MetaSnapshot()
	appDirSource, logDir := s.rt.Diagnostics()
	buildMeta := CurrentBuildMetadata()

	return SettingsSnapshotDTO{
		Global:  toGlobalSettingsDTO(s.rt.Manager().GlobalSettings()),
		Library: toLibrarySettingsDTO(meta, sess.Dir, schemaVer),
		AppData: AppDataInfoDTO{
			AppDir:       s.rt.Manager().AppDir(),
			AppDirSource: string(appDirSource),
			LogDir:       logDir,
		},
		About: AboutInfoDTO{
			Version:                buildMeta.Version,
			Commit:                 buildMeta.Commit,
			GoVersion:              buildMeta.GoVersion,
			OS:                     buildMeta.OS,
			Arch:                   buildMeta.Arch,
			MediaBackend:           buildMeta.MediaBackend,
			SupportedExportFormats: toFormatStrings(sess.SupportedExportFormats()),
		},
	}, nil
}

// GetStorageStats returns the current thumbnail cache disk usage, file count, and cap for the active library.
func (s *SettingsService) GetStorageStats(ctx context.Context) (StorageStatsDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return StorageStatsDTO{}, s.rt.UserError("load storage stats", err)
	}
	stats, err := sess.ThumbCacheStats(ctx)
	if err != nil {
		return StorageStatsDTO{}, s.rt.UserError("load storage stats", err)
	}
	meta := sess.MetaSnapshot()
	return StorageStatsDTO{
		UsedBytes: stats.TotalBytes,
		FileCount: stats.FileCount,
		CapBytes:  meta.EffectiveThumbCapBytes(),
		ThumbsDir: sess.ThumbsDir,
	}, nil
}

// UpdateAppearance validates and saves the global appearance preference ("system", "light", or "dark").
func (s *SettingsService) UpdateAppearance(ctx context.Context, appearance string) (GlobalSettingsDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return GlobalSettingsDTO{}, err
	}

	updated, err := s.rt.Manager().UpdateAppearance(library.AppearancePreference(appearance))
	if err != nil {
		return GlobalSettingsDTO{}, s.rt.UserError("update appearance", err)
	}
	s.rt.ApplyWindowAppearance(string(updated.Appearance))
	return toGlobalSettingsDTO(updated), nil
}

// UpdateLanguage validates and persists the global language preference ("system", "en", or "zh-CN").
func (s *SettingsService) UpdateLanguage(ctx context.Context, language string) (GlobalSettingsDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return GlobalSettingsDTO{}, err
	}

	updated, err := s.rt.Manager().UpdateLanguage(library.LanguagePreference(language))
	if err != nil {
		return GlobalSettingsDTO{}, s.rt.UserError("update language", err)
	}
	s.rt.RefreshApplicationMenu()
	return toGlobalSettingsDTO(updated), nil
}

// UpdateWatermarkIdentity validates and saves the global default watermark text, font, and logo path.
func (s *SettingsService) UpdateWatermarkIdentity(ctx context.Context, identity WatermarkIdentityDTO) (GlobalSettingsDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return GlobalSettingsDTO{}, err
	}

	updated, err := s.rt.Manager().UpdateWatermarkIdentity(library.WatermarkIdentity{
		Text:     identity.Text,
		Font:     identity.Font,
		LogoPath: identity.LogoPath,
	})
	if err != nil {
		return GlobalSettingsDTO{}, s.rt.UserError("update watermark identity", err)
	}
	return toGlobalSettingsDTO(updated), nil
}

// SaveExportPreset creates or updates a global named export preset.
func (s *SettingsService) SaveExportPreset(ctx context.Context, preset ExportPresetDTO) (GlobalSettingsDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return GlobalSettingsDTO{}, err
	}

	updated, err := s.rt.Manager().SaveExportPreset(fromExportPresetDTO(preset))
	if err != nil {
		return GlobalSettingsDTO{}, s.rt.UserError("save export preset", err)
	}
	return toGlobalSettingsDTO(updated), nil
}

// DeleteExportPreset removes a global export preset by ID.
func (s *SettingsService) DeleteExportPreset(ctx context.Context, presetID string) (GlobalSettingsDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return GlobalSettingsDTO{}, err
	}

	updated, err := s.rt.Manager().DeleteExportPreset(presetID)
	if err != nil {
		return GlobalSettingsDTO{}, s.rt.UserError("delete export preset", err)
	}
	return toGlobalSettingsDTO(updated), nil
}

// UpdateLibrarySettings updates the active library's name, thumbnail cache cap, and/or default export folder.
func (s *SettingsService) UpdateLibrarySettings(ctx context.Context, req UpdateLibrarySettingsRequestDTO) (LibrarySettingsDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	meta, err := s.rt.Manager().UpdateActiveLibrarySettings(ctx, library.LibrarySettingsPatch{
		Name:             req.Name,
		ThumbCapBytes:    req.ThumbCapBytes,
		DefaultExportDir: req.DefaultExportDir,
	})
	if err != nil {
		return LibrarySettingsDTO{}, s.rt.UserError("update library settings", err)
	}

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return LibrarySettingsDTO{}, s.rt.UserError("update library settings", err)
	}
	schemaVer, err := sess.SchemaVersion(ctx)
	if err != nil {
		return LibrarySettingsDTO{}, s.rt.UserError("update library settings", err)
	}
	return toLibrarySettingsDTO(meta, sess.Dir, schemaVer), nil
}

// RemoveRegisteredLibrary removes a non-active library entry from ~/.folio/config.json without touching disk files.
func (s *SettingsService) RemoveRegisteredLibrary(ctx context.Context, dir string) (AppStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	if err := s.rt.Manager().RemoveRegisteredLibrary(dir); err != nil {
		return AppStateDTO{}, s.rt.UserError("remove registered library", err)
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return AppStateDTO{}, s.rt.UserError("remove registered library", err)
	}
	return state, nil
}

// PickDefaultExportDir opens the OS directory picker to choose the active library's default export folder.
func (s *SettingsService) PickDefaultExportDir(ctx context.Context) (string, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	chosen, err := s.rt.PickDirectory(ctx, s.rt.pickerTitle("chooseDefaultExportFolder"))
	if err != nil {
		return "", s.rt.UserError("pick default export folder", err)
	}
	return chosen, nil
}

// RevealPath opens path in the OS file manager.
func (s *SettingsService) RevealPath(ctx context.Context, path string) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return err
	}

	if err := s.rt.RevealPath(path); err != nil {
		return s.rt.UserError("reveal path", err)
	}
	return nil
}

// OpenLogDirectory opens the application log directory in the OS file manager.
func (s *SettingsService) OpenLogDirectory(ctx context.Context) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return err
	}

	_, logDir := s.rt.Diagnostics()
	if logDir == "" {
		return s.rt.UserError("open log directory", errors.New("log directory unavailable"))
	}
	if err := s.rt.RevealPath(logDir); err != nil {
		return s.rt.UserError("open log directory", err)
	}
	return nil
}

// TriggerHaptic fires a native haptic detent ("alignment", "level", or "generic") when supported.
func (s *SettingsService) TriggerHaptic(ctx context.Context, pattern string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	switch pattern {
	case "alignment", "level", "generic":
		native.PerformHapticFeedback(pattern)
	}
	return nil
}

func toGlobalSettingsDTO(gs library.GlobalSettings) GlobalSettingsDTO {
	presets := make([]ExportPresetDTO, 0, len(gs.ExportPresets))
	for _, p := range gs.ExportPresets {
		presets = append(presets, toExportPresetDTO(p))
	}
	return GlobalSettingsDTO{
		Appearance: string(gs.Appearance),
		Language:   string(gs.Language),
		WatermarkIdentity: WatermarkIdentityDTO{
			Text:     gs.WatermarkIdentity.Text,
			Font:     gs.WatermarkIdentity.Font,
			LogoPath: gs.WatermarkIdentity.LogoPath,
		},
		ExportPresets: presets,
	}
}

func toLibrarySettingsDTO(meta library.LibraryMeta, dir string, schemaVer int) LibrarySettingsDTO {
	return LibrarySettingsDTO{
		UUID:             meta.UUID,
		Name:             meta.Name,
		Dir:              dir,
		FormatVersion:    meta.FormatVersion,
		SchemaVersion:    schemaVer,
		ThumbCapBytes:    meta.EffectiveThumbCapBytes(),
		DefaultExportDir: meta.DefaultExportDir,
	}
}

func toExportPresetDTO(p library.ExportPreset) ExportPresetDTO {
	return ExportPresetDTO{
		ID:               p.ID,
		Name:             p.Name,
		Format:           string(p.Format),
		Quality:          p.Quality,
		ScalePercent:     p.ScalePercent,
		FilenameTemplate: p.FilenameTemplate,
		CollisionPolicy:  p.CollisionPolicy,
		Watermark: WatermarkOptionsDTO{
			Mode:          string(p.Watermark.Mode),
			Text:          p.Watermark.Text,
			Font:          string(p.Watermark.Font),
			Color:         string(p.Watermark.Color),
			Shadow:        p.Watermark.Shadow,
			LogoPath:      p.Watermark.LogoPath,
			SizePercent:   p.Watermark.SizePercent,
			Anchor:        string(p.Watermark.Anchor),
			MarginPercent: p.Watermark.MarginPercent,
			Opacity:       p.Watermark.Opacity,
		},
		Frame: FrameOptionsDTO{
			Template: string(p.Frame.Template),
			Tone:     string(p.Frame.Tone),
			Fields: FrameFieldsDTO{
				Camera:   p.Frame.Fields.Camera,
				Lens:     p.Frame.Fields.Lens,
				Settings: p.Frame.Fields.Settings,
				Date:     p.Frame.Fields.Date,
				Title:    p.Frame.Fields.Title,
			},
		},
	}
}

func fromExportPresetDTO(dto ExportPresetDTO) library.ExportPreset {
	return library.ExportPreset{
		ID:               dto.ID,
		Name:             dto.Name,
		Format:           media.Format(dto.Format),
		Quality:          dto.Quality,
		ScalePercent:     dto.ScalePercent,
		FilenameTemplate: dto.FilenameTemplate,
		CollisionPolicy:  dto.CollisionPolicy,
		Watermark: export.WatermarkOptions{
			Mode:          export.WatermarkMode(dto.Watermark.Mode),
			Text:          dto.Watermark.Text,
			Font:          export.WatermarkFont(dto.Watermark.Font),
			Color:         export.WatermarkColor(dto.Watermark.Color),
			Shadow:        dto.Watermark.Shadow,
			LogoPath:      dto.Watermark.LogoPath,
			SizePercent:   dto.Watermark.SizePercent,
			Anchor:        export.WatermarkAnchor(dto.Watermark.Anchor),
			MarginPercent: dto.Watermark.MarginPercent,
			Opacity:       dto.Watermark.Opacity,
		},
		Frame: export.FrameOptions{
			Template: export.FrameTemplate(dto.Frame.Template),
			Tone:     export.FrameTone(dto.Frame.Tone),
			Fields: export.FrameFields{
				Camera:   dto.Frame.Fields.Camera,
				Lens:     dto.Frame.Fields.Lens,
				Settings: dto.Frame.Fields.Settings,
				Date:     dto.Frame.Fields.Date,
				Title:    dto.Frame.Fields.Title,
			},
		},
	}
}
