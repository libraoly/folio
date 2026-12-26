package desktop

import (
	"context"

	"folio/internal/export"
	"folio/internal/library"
	"folio/internal/media"
)

// ExportService exposes multi-format photo export operations to the UI.
type ExportService struct {
	rt *Runtime
}

// NewExportService constructs an ExportService bound to rt.
func NewExportService(rt *Runtime) *ExportService {
	return &ExportService{rt: rt}
}

// PickExportDirectory prompts the user to select an export destination folder.
// Returns an empty string without error when canceled.
func (s *ExportService) PickExportDirectory(ctx context.Context) (string, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	chosen, err := s.rt.PickDirectory(ctx, s.rt.pickerTitle("chooseExportFolder"))
	if err != nil {
		return "", s.rt.UserError("pick export folder", err)
	}
	return chosen, nil
}

// PickWatermarkLogo prompts the user to pick a PNG logo file and registers it
// for live watermark preview and export. Returns nil without error when canceled.
func (s *ExportService) PickWatermarkLogo(ctx context.Context) (*WatermarkLogoDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	chosen, err := s.rt.PickFile(ctx, s.rt.pickerTitle("chooseWatermarkLogo"))
	if err != nil {
		return nil, s.rt.UserError("pick watermark logo", err)
	}
	if chosen == "" {
		return nil, nil
	}
	return s.InspectWatermarkLogo(ctx, chosen)
}

// InspectWatermarkLogo validates path as a PNG watermark logo, caches it for
// live preview rendering, and returns its metadata and preview thumbnail.
func (s *ExportService) InspectWatermarkLogo(ctx context.Context, path string) (*WatermarkLogoDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	var backend media.Backend
	if sess, err := s.rt.ActiveSession(); err == nil {
		backend = sess.Backend()
	}
	dto, err := s.rt.ExportPreview().RegisterLogo(ctx, backend, path)
	if err != nil {
		return nil, s.rt.UserError("inspect watermark logo", err)
	}
	return dto, nil
}

// GetExportCollectionPreview returns the first online asset in collectionID and whether all online items are JPEG.
func (s *ExportService) GetExportCollectionPreview(ctx context.Context, collectionID int64) (*ExportCollectionPreviewDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, s.rt.UserError("load export preview", err)
	}
	row, allJPEG, err := sess.ExportCollectionPreview(ctx, collectionID)
	if err != nil {
		return nil, s.rt.UserError("load export preview", err)
	}
	var assetPtr *AssetDTO
	if row != nil {
		dto := gridAssetToDTO(sess.Meta.UUID, *row)
		assetPtr = &dto
	}
	return &ExportCollectionPreviewDTO{
		Asset:   assetPtr,
		AllJPEG: allJPEG,
	}, nil
}

// CheckExportConflicts checks whether any destination file already exists for req.
func (s *ExportService) CheckExportConflicts(ctx context.Context, req ExportConflictCheckRequestDTO) (ExportConflictCheckResultDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return ExportConflictCheckResultDTO{}, s.rt.UserError("check export conflicts", err)
	}
	res, err := sess.CheckExportConflicts(ctx, library.ExportConflictCheckRequest{
		AssetIDs:         req.AssetIDs,
		CollectionID:     req.CollectionID,
		Format:           media.Format(req.Format),
		FilenameTemplate: req.FilenameTemplate,
		DestinationDir:   req.DestinationDir,
	})
	if err != nil {
		return ExportConflictCheckResultDTO{}, s.rt.UserError("check export conflicts", err)
	}
	return ExportConflictCheckResultDTO{
		ConflictCount: res.ConflictCount,
		SampleNames:   res.SampleNames,
	}, nil
}

// ListSystemFonts returns builtin and discovered OS system fonts for text watermarks.
func (s *ExportService) ListSystemFonts(ctx context.Context) ([]SystemFontDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	fonts := export.ListSystemFonts()
	out := make([]SystemFontDTO, 0, len(fonts))
	for _, f := range fonts {
		out = append(out, SystemFontDTO{
			ID:        f.ID,
			Family:    f.Family,
			Style:     f.Style,
			Label:     f.Label,
			CSSFamily: f.CSSFamily,
			Builtin:   f.Builtin,
		})
	}
	return out, nil
}

// GetExportExifSummary returns strictly resolved effective EXIF metadata for assetID.
func (s *ExportService) GetExportExifSummary(ctx context.Context, assetID int64) (ExportExifSummaryDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return ExportExifSummaryDTO{}, s.rt.UserError("load export preview", err)
	}
	title, exifMeta, err := sess.ResolveAssetExportExif(ctx, assetID)
	if err != nil {
		return ExportExifSummaryDTO{}, s.rt.UserError("load export preview", err)
	}
	formatted := export.FormatExifForFrame(exifMeta, title, export.FrameFields{
		Camera:   true,
		Lens:     true,
		Settings: true,
		Date:     true,
		Title:    true,
	})
	return ExportExifSummaryDTO{
		Camera:   formatted.Camera,
		Lens:     formatted.Lens,
		Settings: formatted.Settings,
		Date:     formatted.Date,
		Title:    formatted.Title,
		HasAny: formatted.Camera != "" ||
			formatted.Lens != "" ||
			formatted.Settings != "" ||
			formatted.Date != "" ||
			formatted.Title != "",
	}, nil
}

// StartExport validates options and schedules a background export job on the active library.
func (s *ExportService) StartExport(ctx context.Context, req StartExportRequestDTO) (ExportProgressDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return ExportProgressDTO{}, s.rt.UserError("start export", err)
	}

	progress, err := sess.StartExport(ctx, library.ExportRequest{
		AssetIDs:     req.AssetIDs,
		CollectionID: req.CollectionID,
		Label:        req.Label,
		Options: export.Options{
			Format:           media.Format(req.Format),
			Quality:          req.Quality,
			ScalePercent:     req.ScalePercent,
			FilenameTemplate: req.FilenameTemplate,
			CollisionPolicy:  export.CollisionPolicy(req.CollisionPolicy),
			DestinationDir:   req.DestinationDir,
			Watermark: export.WatermarkOptions{
				Mode:          export.WatermarkMode(req.Watermark.Mode),
				Text:          req.Watermark.Text,
				Font:          export.WatermarkFont(req.Watermark.Font),
				Color:         export.WatermarkColor(req.Watermark.Color),
				Shadow:        req.Watermark.Shadow,
				LogoPath:      req.Watermark.LogoPath,
				SizePercent:   req.Watermark.SizePercent,
				Anchor:        export.WatermarkAnchor(req.Watermark.Anchor),
				MarginPercent: req.Watermark.MarginPercent,
				Opacity:       req.Watermark.Opacity,
			},
			Frame: export.FrameOptions{
				Template: export.FrameTemplate(req.Frame.Template),
				Tone:     export.FrameTone(req.Frame.Tone),
				Fields: export.FrameFields{
					Camera:   req.Frame.Fields.Camera,
					Lens:     req.Frame.Fields.Lens,
					Settings: req.Frame.Fields.Settings,
					Date:     req.Frame.Fields.Date,
					Title:    req.Frame.Fields.Title,
				},
			},
		},
	})
	if err != nil {
		return ExportProgressDTO{}, s.rt.UserError("start export", err)
	}
	return toExportProgressDTO(progress), nil
}

// CancelExport cancels the active export job and clears any queued export jobs.
func (s *ExportService) CancelExport(ctx context.Context) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return err
	}

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return s.rt.UserError("cancel export", err)
	}
	sess.CancelExport()
	return nil
}

// OpenExportFolder opens destinationDir in the operating system's file manager.
func (s *ExportService) OpenExportFolder(ctx context.Context, dir string) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return err
	}

	if err := s.rt.OpenDirectory(dir); err != nil {
		return s.rt.UserError("open export folder", err)
	}
	return nil
}
