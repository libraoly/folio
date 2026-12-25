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

	chosen, err := s.rt.PickDirectory(ctx, "Choose Export Folder")
	if err != nil {
		return "", s.rt.userError("pick export folder", err)
	}
	return chosen, nil
}

// StartExport validates options and schedules a background export job on the active library.
func (s *ExportService) StartExport(ctx context.Context, req StartExportRequestDTO) (ExportProgressDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return ExportProgressDTO{}, s.rt.userError("start export", err)
	}

	progress, err := sess.StartExport(ctx, library.ExportRequest{
		AssetIDs:     req.AssetIDs,
		CollectionID: req.CollectionID,
		Label:        req.Label,
		Options: export.Options{
			Format:           media.Format(req.Format),
			Quality:          req.Quality,
			MaxEdge:          req.MaxEdge,
			FilenameTemplate: req.FilenameTemplate,
			CollisionPolicy:  export.CollisionPolicy(req.CollisionPolicy),
			DestinationDir:   req.DestinationDir,
		},
	})
	if err != nil {
		return ExportProgressDTO{}, s.rt.userError("start export", err)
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
		return s.rt.userError("cancel export", err)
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
		return s.rt.userError("open export folder", err)
	}
	return nil
}
