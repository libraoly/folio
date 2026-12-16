package desktop

import "path/filepath"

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
func (s *RootService) AddRootDialog() (*AppStateDTO, error) {
	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, err
	}

	chosen, err := s.rt.PickDirectory("Add Photo Folder")
	if err != nil {
		return nil, err
	}
	if chosen == "" {
		return nil, nil
	}

	root, err := sess.AddRoot(s.rt.OpContext(), chosen, filepath.Base(filepath.Clean(chosen)))
	if err != nil {
		return nil, err
	}

	if err := sess.EnqueueScan([]int64{root.ID}); err != nil {
		return nil, err
	}
	state, err := s.rt.AppState()
	if err != nil {
		return nil, err
	}
	return &state, nil
}

// RelocateRootDialog prompts for a new directory path for rootID and starts rescanning it.
// Returns nil without error when the user cancels the directory picker.
func (s *RootService) RelocateRootDialog(rootID int64) (*AppStateDTO, error) {
	sess, err := s.rt.ActiveSession()
	if err != nil {
		return nil, err
	}

	chosen, err := s.rt.PickDirectory("Relocate Photo Folder")
	if err != nil {
		return nil, err
	}
	if chosen == "" {
		return nil, nil
	}

	if _, err := sess.RelocateRoot(s.rt.OpContext(), rootID, chosen); err != nil {
		return nil, err
	}

	if err := sess.EnqueueScan([]int64{rootID}); err != nil {
		return nil, err
	}
	state, err := s.rt.AppState()
	if err != nil {
		return nil, err
	}
	return &state, nil
}

// RemoveRoot cancels any active scanning and thumbnail generation covering rootID
// and deletes rootID and its catalog entries from SQLite without touching files on disk.
func (s *RootService) RemoveRoot(rootID int64) (AppStateDTO, error) {
	sess, err := s.rt.ActiveSession()
	if err != nil {
		return AppStateDTO{}, err
	}
	if err := sess.RemoveRoot(s.rt.OpContext(), rootID); err != nil {
		return AppStateDTO{}, err
	}
	return s.rt.AppState()
}

// TriggerScan starts an asynchronous catalog scan for rootIDs (or all roots when empty).
func (s *RootService) TriggerScan(rootIDs []int64) error {
	sess, err := s.rt.ActiveSession()
	if err != nil {
		return err
	}
	return sess.EnqueueScan(rootIDs)
}

// PrewarmRootThumbs queues low-priority background thumbnail generation for all
// online photos in rootID.
func (s *RootService) PrewarmRootThumbs(rootID int64) error {
	sess, err := s.rt.ActiveSession()
	if err != nil {
		return err
	}
	return sess.PrewarmRootThumbs(s.rt.OpContext(), rootID)
}

// CancelPrewarm cancels pending low-priority background thumbnail generation.
func (s *RootService) CancelPrewarm() error {
	sess, err := s.rt.ActiveSession()
	if err != nil {
		return err
	}
	sess.CancelPrewarm()
	return nil
}
