package desktop

import (
	"context"
	"errors"
	"path/filepath"
	"strings"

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
func (s *LibraryService) GetAppState() (AppStateDTO, error) {
	return s.rt.AppState()
}

// SwitchLibrary switches the active UI session to the library at dir.
func (s *LibraryService) SwitchLibrary(dir string) (AppStateDTO, error) {
	if _, err := s.rt.Manager().SwitchLibrary(s.rt.OpContext(), dir); err != nil {
		return AppStateDTO{}, err
	}
	return s.rt.AppState()
}

// CreateLibrary creates a new library under ~/.folio/libraries/ or a chosen directory and activates it.
// Returns nil without error when the user cancels the directory picker.
func (s *LibraryService) CreateLibrary(name string, useCustomDir bool) (*AppStateDTO, error) {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return nil, errors.New("library name cannot be empty")
	}

	var targetDir string
	if useCustomDir {
		chosen, err := s.rt.PickDirectory("Choose Library Folder")
		if err != nil {
			return nil, err
		}
		if chosen == "" {
			return nil, nil
		}
		targetDir = chosen
	} else {
		targetDir = resolveUniqueLibraryDir(filepath.Join(s.rt.Manager().AppDir(), "libraries"), trimmed)
	}

	if _, err := s.rt.Manager().CreateLibrary(s.rt.OpContext(), targetDir, trimmed); err != nil {
		return nil, err
	}
	state, err := s.rt.AppState()
	if err != nil {
		return nil, err
	}
	return &state, nil
}

// OpenLibraryDialog opens a native folder picker to open an existing library directory.
// Returns nil without error when the user cancels the directory picker.
func (s *LibraryService) OpenLibraryDialog() (*AppStateDTO, error) {
	chosen, err := s.rt.PickDirectory("Open Folio Library Folder")
	if err != nil {
		return nil, err
	}
	if chosen == "" {
		return nil, nil
	}
	if _, err := s.rt.Manager().SwitchLibrary(s.rt.OpContext(), chosen); err != nil {
		return nil, err
	}
	state, err := s.rt.AppState()
	if err != nil {
		return nil, err
	}
	return &state, nil
}

// PurgeThumbCache deletes cached thumbnails for the active library while preserving Time Machine exclusions.
func (s *LibraryService) PurgeThumbCache() error {
	sess, err := s.rt.ActiveSession()
	if err != nil {
		return err
	}
	return sess.PurgeThumbCache(s.rt.OpContext())
}
