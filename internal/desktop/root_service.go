package desktop

import (
	"context"
	"path/filepath"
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
		return nil, err
	}

	chosen, err := s.rt.PickDirectory(ctx, "Add Photo Folder")
	if err != nil {
		return nil, err
	}
	if chosen == "" {
		return nil, nil
	}

	root, err := sess.AddRoot(ctx, chosen, filepath.Base(filepath.Clean(chosen)))
	if err != nil {
		return nil, err
	}

	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		return nil, err
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return nil, err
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
		return nil, err
	}

	chosen, err := s.rt.PickDirectory(ctx, "Relocate Photo Folder")
	if err != nil {
		return nil, err
	}
	if chosen == "" {
		return nil, nil
	}

	if _, err := sess.RelocateRoot(ctx, rootID, chosen); err != nil {
		return nil, err
	}

	if err := sess.EnqueueScan([]int64{rootID}); err != nil {
		return nil, err
	}
	state, err := s.rt.AppState(ctx)
	if err != nil {
		return nil, err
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
		return AppStateDTO{}, err
	}
	if err := sess.RemoveRoot(ctx, rootID); err != nil {
		return AppStateDTO{}, err
	}
	return s.rt.AppState(ctx)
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
		return err
	}
	return sess.EnqueueScan(rootIDs)
}

// PrewarmRootThumbs queues low-priority background thumbnail generation for all
// online photos in rootID.
func (s *RootService) PrewarmRootThumbs(ctx context.Context, rootID int64) error {
	ctx, cancel := s.rt.CallContext(ctx)
	defer cancel()

	sess, err := s.rt.ActiveSession()
	if err != nil {
		return err
	}
	return sess.PrewarmRootThumbs(ctx, rootID)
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
		return err
	}
	sess.CancelPrewarm()
	return nil
}
