package library

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"folio/internal/store/sqlcgen"
)

// ErrOverlappingRoot indicates that a root path is identical to, an ancestor of,
// or a descendant of an existing root in the same library.
var ErrOverlappingRoot = errors.New("root path overlaps with an existing root")

// AddRoot registers a watched photo folder after validating it exists and does
// not overlap any existing root in the library.
func (s *Session) AddRoot(ctx context.Context, absPath string, label string) (sqlcgen.Root, error) {
	s.rootOpMu.Lock()
	defer s.rootOpMu.Unlock()

	if err := s.AcquireJob(); err != nil {
		return sqlcgen.Root{}, err
	}
	defer s.ReleaseJob()

	canonPath, err := canonicalExistingDir(absPath)
	if err != nil {
		return sqlcgen.Root{}, err
	}

	trimmedLabel := strings.TrimSpace(label)
	if trimmedLabel == "" {
		trimmedLabel = filepath.Base(canonPath)
	}

	var created sqlcgen.Root
	err = s.Store.WithWriteTx(ctx, func(ctx context.Context, q *sqlcgen.Queries) error {
		existing, err := q.ListRoots(ctx)
		if err != nil {
			return fmt.Errorf("list roots: %w", err)
		}
		for _, r := range existing {
			if pathsOverlap(r.AbsPath, canonPath) {
				return fmt.Errorf("%w: %s conflicts with %s", ErrOverlappingRoot, canonPath, r.AbsPath)
			}
		}

		created, err = q.CreateRoot(ctx, sqlcgen.CreateRootParams{
			AbsPath:   canonPath,
			Label:     trimmedLabel,
			CreatedAt: time.Now().UnixNano(),
		})
		if err != nil {
			return fmt.Errorf("create root: %w", err)
		}
		return nil
	})
	return created, err
}

// RelocateRoot updates a root's abs_path (for example when an external drive
// remounts) while preserving all assets and curation metadata. Any active scan
// work covering rootID is excluded and in-flight media decodes for the old path
// are invalidated before updating the root path.
func (s *Session) RelocateRoot(ctx context.Context, rootID int64, newAbsPath string) (sqlcgen.Root, error) {
	s.rootOpMu.Lock()
	defer s.rootOpMu.Unlock()

	if err := s.AcquireJob(); err != nil {
		return sqlcgen.Root{}, err
	}
	defer s.ReleaseJob()

	canonPath, err := canonicalExistingDir(newAbsPath)
	if err != nil {
		return sqlcgen.Root{}, err
	}

	if _, err := s.Store.Queries().GetRoot(ctx, rootID); err != nil {
		return sqlcgen.Root{}, fmt.Errorf("get root %d: %w", rootID, err)
	}
	existing, err := s.Store.Queries().ListRoots(ctx)
	if err != nil {
		return sqlcgen.Root{}, fmt.Errorf("list roots: %w", err)
	}
	for _, r := range existing {
		if r.ID == rootID {
			continue
		}
		if pathsOverlap(r.AbsPath, canonPath) {
			return sqlcgen.Root{}, fmt.Errorf("%w: %s conflicts with %s", ErrOverlappingRoot, canonPath, r.AbsPath)
		}
	}

	s.scans.excludeRoot(rootID)
	s.media.invalidateRoot(rootID)

	var updated sqlcgen.Root
	s.scanCommitMu.Lock()
	err = s.Store.WithWriteTx(ctx, func(ctx context.Context, q *sqlcgen.Queries) error {
		if _, err := q.GetRoot(ctx, rootID); err != nil {
			return fmt.Errorf("get root %d: %w", rootID, err)
		}

		existing, err := q.ListRoots(ctx)
		if err != nil {
			return fmt.Errorf("list roots: %w", err)
		}
		for _, r := range existing {
			if r.ID == rootID {
				continue
			}
			if pathsOverlap(r.AbsPath, canonPath) {
				return fmt.Errorf("%w: %s conflicts with %s", ErrOverlappingRoot, canonPath, r.AbsPath)
			}
		}

		updated, err = q.UpdateRootPath(ctx, sqlcgen.UpdateRootPathParams{
			AbsPath: canonPath,
			ID:      rootID,
		})
		if err != nil {
			return fmt.Errorf("update root path: %w", err)
		}
		return nil
	})
	s.scanCommitMu.Unlock()
	if err != nil {
		return sqlcgen.Root{}, err
	}
	return updated, nil
}

// RemoveRoot dynamically excludes rootID from active scans, invalidates its
// MediaScheduler generation, deletes the root and its catalog entries from
// SQLite, and schedules asynchronous thumbnail cleanup after any in-flight
// decode drains. Original files on disk remain untouched.
func (s *Session) RemoveRoot(ctx context.Context, rootID int64) error {
	s.rootOpMu.Lock()
	defer s.rootOpMu.Unlock()

	if err := s.AcquireJob(); err != nil {
		return err
	}
	defer s.ReleaseJob()

	s.scans.excludeRoot(rootID)
	waitDrained := s.media.invalidateRoot(rootID)

	var uuids []string
	var remainingRoots []sqlcgen.Root
	s.scanCommitMu.Lock()
	err := s.Store.WithWriteTx(ctx, func(ctx context.Context, q *sqlcgen.Queries) error {
		if _, getErr := q.GetRoot(ctx, rootID); getErr != nil {
			return fmt.Errorf("get root %d: %w", rootID, getErr)
		}
		var listErr error
		uuids, listErr = q.ListAssetUUIDsByRoot(ctx, rootID)
		if listErr != nil {
			return fmt.Errorf("list asset uuids for root %d: %w", rootID, listErr)
		}
		if delErr := q.DeleteRoot(ctx, rootID); delErr != nil {
			return delErr
		}
		var remErr error
		remainingRoots, remErr = q.ListRoots(ctx)
		if remErr != nil {
			return fmt.Errorf("list remaining roots: %w", remErr)
		}
		return nil
	})
	s.scanCommitMu.Unlock()
	if err != nil {
		return err
	}

	if len(remainingRoots) == 0 {
		s.scans.clearAllPending()
	}
	s.media.scheduleOrphanCleanup(waitDrained, uuids)
	s.media.refreshThumbhashProgress(true, true)
	return nil
}

// ListRoots returns all registered roots for this library.
func (s *Session) ListRoots(ctx context.Context) ([]sqlcgen.Root, error) {
	return s.Store.Queries().ListRoots(ctx)
}

func canonicalExistingDir(path string) (string, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", fmt.Errorf("resolve root path: %w", err)
	}
	clean := filepath.Clean(abs)
	info, err := os.Stat(clean)
	if err != nil {
		return "", fmt.Errorf("stat root dir: %w", err)
	}
	if !info.IsDir() {
		return "", fmt.Errorf("root path is not a directory: %s", clean)
	}
	resolved, err := filepath.EvalSymlinks(clean)
	if err != nil {
		return "", fmt.Errorf("resolve symlinks: %w", err)
	}
	return filepath.Clean(resolved), nil
}

func pathsOverlap(a, b string) bool {
	ca := filepath.Clean(a)
	cb := filepath.Clean(b)
	return isAncestorOrEqual(ca, cb) || isAncestorOrEqual(cb, ca)
}

func isAncestorOrEqual(base, target string) bool {
	rel, err := filepath.Rel(base, target)
	if err != nil {
		return false
	}
	if rel == "." {
		return true
	}
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}
