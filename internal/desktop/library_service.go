package desktop

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// LibraryService exposes multi-library lifecycle and cache management to the UI.
type LibraryService struct {
	rt *Runtime
}

// NewLibraryService constructs a LibraryService bound to rt.
func NewLibraryService(rt *Runtime) *LibraryService {
	return &LibraryService{rt: rt}
}

// ServiceStartup validates the library manager and stores the Wails lifecycle context.
func (s *LibraryService) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	if s.rt == nil || s.rt.Manager() == nil {
		return errors.New("library manager is not initialized")
	}
	s.rt.SetRunContext(ctx)
	return nil
}

// GetAppState returns the active library, registered libraries, folder roots, counts, and warnings.
func (s *LibraryService) GetAppState(ctx context.Context) (AppStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return AppStateDTO{}, s.rt.UserError("load library", err)
	}
	return state, nil
}

// SwitchLibrary switches the active UI session to the library at dir.
func (s *LibraryService) SwitchLibrary(ctx context.Context, dir string) (AppStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	prevUUID := s.rt.ActiveLibraryUUID()
	sess, err := s.rt.Manager().SwitchLibrary(ctx, dir)
	if err != nil {
		return AppStateDTO{}, s.rt.UserError("switch library", err)
	}
	if prevUUID != "" && sess != nil && sess.Meta.UUID != prevUUID {
		s.rt.ExportPreview().ClearLibrary(prevUUID)
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return AppStateDTO{}, s.rt.UserError("switch library", err)
	}
	return state, nil
}

// CreateLibrary creates a new library under ~/.folio/libraries/ or a chosen directory and activates it.
// Returns nil without error when the user cancels the directory picker.
func (s *LibraryService) CreateLibrary(ctx context.Context, name string, useCustomDir bool) (*AppStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return nil, &userFacingError{message: "Library name required\nEnter a name for the new library."}
	}

	var targetDir string
	if useCustomDir {
		chosen, err := s.rt.PickDirectory(ctx, "Choose Library Folder")
		if err != nil {
			return nil, s.rt.UserError("create library", err)
		}
		if chosen == "" {
			return nil, nil
		}
		targetDir = chosen
	} else {
		targetDir = resolveUniqueLibraryDir(filepath.Join(s.rt.Manager().AppDir(), "libraries"), trimmed)
	}

	prevUUID := s.rt.ActiveLibraryUUID()
	sess, err := s.rt.Manager().CreateLibrary(ctx, targetDir, trimmed)
	if err != nil {
		return nil, s.rt.UserError("create library", err)
	}
	if prevUUID != "" && sess != nil && sess.Meta.UUID != prevUUID {
		s.rt.ExportPreview().ClearLibrary(prevUUID)
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return nil, s.rt.UserError("create library", err)
	}
	return &state, nil
}

// OpenLibraryDialog opens a native folder picker to open an existing library directory.
// Returns nil without error when the user cancels the directory picker.
func (s *LibraryService) OpenLibraryDialog(ctx context.Context) (*AppStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	chosen, err := s.rt.PickDirectory(ctx, "Open Folio Library Folder")
	if err != nil {
		return nil, s.rt.UserError("open library", err)
	}
	if chosen == "" {
		return nil, nil
	}
	prevUUID := s.rt.ActiveLibraryUUID()
	sess, err := s.rt.Manager().SwitchLibrary(ctx, chosen)
	if err != nil {
		return nil, s.rt.UserError("open library", err)
	}
	if prevUUID != "" && sess != nil && sess.Meta.UUID != prevUUID {
		s.rt.ExportPreview().ClearLibrary(prevUUID)
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return nil, s.rt.UserError("open library", err)
	}
	return &state, nil
}

// PurgeThumbCache deletes cached thumbnails for the active library while preserving Time Machine exclusions.
func (s *LibraryService) PurgeThumbCache(ctx context.Context) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return s.rt.UserError("purge cache", err)
	}
	if err := sess.PurgeThumbCache(ctx); err != nil {
		return s.rt.UserError("purge cache", err)
	}
	return nil
}

func resolveUniqueLibraryDir(librariesDir, name string) string {
	slug := sanitizeSlug(name)
	candidate := filepath.Join(librariesDir, slug)
	if _, err := os.Stat(candidate); errors.Is(err, os.ErrNotExist) {
		return candidate
	}
	short := uuid.NewString()[:8]
	return filepath.Join(librariesDir, slug+"-"+short)
}

func sanitizeSlug(name string) string {
	var b strings.Builder
	prevDash := false
	for _, r := range strings.ToLower(strings.TrimSpace(name)) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevDash = false
		} else if !prevDash && b.Len() > 0 {
			b.WriteByte('-')
			prevDash = true
		}
	}
	slug := strings.Trim(b.String(), "-")
	if slug == "" {
		return "library"
	}
	return slug
}
