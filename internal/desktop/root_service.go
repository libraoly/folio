package desktop

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"folio/internal/library"
)

// RootService exposes watched folder management, scanning, and thumbnail prewarming to the UI.
type RootService struct {
	rt *Runtime
}

// NewRootService constructs a RootService bound to rt.
func NewRootService(rt *Runtime) *RootService {
	return &RootService{rt: rt}
}

// AddRootDialog prompts for a folder, registers it as a library root, and starts scanning it.
// Returns nil without error when the user cancels the directory picker.
func (s *RootService) AddRootDialog(ctx context.Context) (*AppStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, s.rt.UserError("add folder", err)
	}

	chosen, err := s.rt.PickDirectory(ctx, s.rt.pickerTitle("addPhotoFolder"))
	if err != nil {
		return nil, s.rt.UserError("add folder", err)
	}
	if chosen == "" {
		return nil, nil
	}

	root, err := sess.AddRoot(ctx, chosen, filepath.Base(filepath.Clean(chosen)))
	if err != nil {
		return nil, s.rt.UserError("add folder", err)
	}

	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		return nil, s.rt.UserError("add folder", err)
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return nil, s.rt.UserError("add folder", err)
	}
	return &state, nil
}

// AddRootsFromPaths registers one or more dropped folders (or parent folders of dropped
// files) as library roots, skips overlapping folders, and enqueues scans for new roots.
func (s *RootService) AddRootsFromPaths(ctx context.Context, paths []string) (*AppStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, s.rt.UserError("add folder", err)
	}

	candidates := make([]string, 0, len(paths))
	seen := make(map[string]struct{}, len(paths))
	var firstErr error
	for _, raw := range paths {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		clean := filepath.Clean(trimmed)
		info, statErr := os.Stat(clean)
		if statErr != nil {
			if firstErr == nil {
				firstErr = statErr
			}
			continue
		}
		dir := clean
		if !info.IsDir() {
			dir = filepath.Dir(clean)
		}
		if _, exists := seen[dir]; exists {
			continue
		}
		seen[dir] = struct{}{}
		candidates = append(candidates, dir)
	}

	if len(candidates) == 0 {
		if firstErr != nil {
			return nil, s.rt.UserError("add folder", firstErr)
		}
		return nil, nil
	}

	addedIDs := make([]int64, 0, len(candidates))
	for _, dir := range candidates {
		root, addErr := sess.AddRoot(ctx, dir, filepath.Base(dir))
		if addErr != nil {
			if firstErr == nil || (errors.Is(firstErr, library.ErrOverlappingRoot) && !errors.Is(addErr, library.ErrOverlappingRoot)) {
				firstErr = addErr
			}
			continue
		}
		addedIDs = append(addedIDs, root.ID)
	}

	if len(addedIDs) == 0 {
		if firstErr != nil {
			return nil, s.rt.UserError("add folder", firstErr)
		}
		return nil, nil
	}

	if err := sess.EnqueueScan(addedIDs); err != nil {
		return nil, s.rt.UserError("add folder", err)
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return nil, s.rt.UserError("add folder", err)
	}
	return &state, nil
}

// RelocateRootDialog prompts for a new directory path for rootID and starts rescanning it.
// Returns nil without error when the user cancels the directory picker.
func (s *RootService) RelocateRootDialog(ctx context.Context, rootID int64) (*AppStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, s.rt.UserError("relocate folder", err)
	}

	chosen, err := s.rt.PickDirectory(ctx, s.rt.pickerTitle("relocatePhotoFolder"))
	if err != nil {
		return nil, s.rt.UserError("relocate folder", err)
	}
	if chosen == "" {
		return nil, nil
	}

	if _, err := sess.RelocateRoot(ctx, rootID, chosen); err != nil {
		return nil, s.rt.UserError("relocate folder", err)
	}

	if err := sess.EnqueueScan([]int64{rootID}); err != nil {
		return nil, s.rt.UserError("relocate folder", err)
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return nil, s.rt.UserError("relocate folder", err)
	}
	return &state, nil
}

// RemoveRoot cancels any active scanning and thumbnail generation covering rootID
// and deletes rootID and its catalog entries from SQLite without touching files on disk.
func (s *RootService) RemoveRoot(ctx context.Context, rootID int64) (AppStateDTO, error) {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return AppStateDTO{}, s.rt.UserError("remove folder", err)
	}
	if err := sess.RemoveRoot(ctx, rootID); err != nil {
		return AppStateDTO{}, s.rt.UserError("remove folder", err)
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return AppStateDTO{}, s.rt.UserError("remove folder", err)
	}
	return state, nil
}

// TriggerScan starts an asynchronous catalog scan for rootIDs (or all roots when empty).
func (s *RootService) TriggerScan(ctx context.Context, rootIDs []int64) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return err
	}

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return s.rt.UserError("trigger scan", err)
	}
	if err := sess.EnqueueScan(rootIDs); err != nil {
		return s.rt.UserError("trigger scan", err)
	}
	return nil
}

// PrewarmRootThumbs queues low-priority background thumbnail generation for all
// online photos in rootID.
func (s *RootService) PrewarmRootThumbs(ctx context.Context, rootID int64) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return s.rt.UserError("prewarm thumbs", err)
	}
	if err := sess.PrewarmRootThumbs(ctx, rootID); err != nil {
		return s.rt.UserError("prewarm thumbs", err)
	}
	return nil
}

// CancelPrewarm cancels pending low-priority background thumbnail generation.
func (s *RootService) CancelPrewarm(ctx context.Context) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()
	if err := ctx.Err(); err != nil {
		return err
	}

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return s.rt.UserError("cancel prewarm", err)
	}
	sess.CancelPrewarm()
	return nil
}
