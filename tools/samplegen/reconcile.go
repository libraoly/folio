package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// ExistsPolicy controls how samplegen handles assets that already exist on disk.
type ExistsPolicy string

const (
	PolicySync      ExistsPolicy = "sync"
	PolicySkip      ExistsPolicy = "skip"
	PolicyOverwrite ExistsPolicy = "overwrite"

	synthRecipeVersion = "v2"
)

func parseExistsPolicy(raw string) (ExistsPolicy, error) {
	switch ExistsPolicy(strings.ToLower(strings.TrimSpace(raw))) {
	case PolicySync:
		return PolicySync, nil
	case PolicySkip:
		return PolicySkip, nil
	case PolicyOverwrite:
		return PolicyOverwrite, nil
	default:
		return "", fmt.Errorf("unknown -on-exists policy %q (valid: sync, skip, overwrite)", raw)
	}
}

func specHash(parts ...string) string {
	h := sha256.New()
	for i, p := range parts {
		if i > 0 {
			_, _ = h.Write([]byte{0})
		}
		_, _ = h.Write([]byte(p))
	}
	sum := h.Sum(nil)
	return hex.EncodeToString(sum[:8])
}

// RunState tracks the prior manifest and reconciliation policy for an execution.
type RunState struct {
	OutDir       string
	Policy       ExistsPolicy
	Prune        bool
	PrevManifest Manifest
	PrevByPath   map[string]SampleItem
}

// LoadRunState reads any previous _assets-not-indexed/manifest.json into RunState.
func LoadRunState(outDir string, policy ExistsPolicy, prune bool) *RunState {
	st := &RunState{
		OutDir:     filepath.Clean(outDir),
		Policy:     policy,
		Prune:      prune,
		PrevByPath: make(map[string]SampleItem),
	}
	manifestPath := filepath.Join(outDir, "_assets-not-indexed", "manifest.json")
	data, err := os.ReadFile(manifestPath) // #nosec G304 -- fixed manifest path inside outDir.
	if err != nil {
		return st
	}
	var prev Manifest
	if err := json.Unmarshal(data, &prev); err != nil {
		return st
	}
	st.PrevManifest = prev
	for _, it := range prev.Items {
		if it.Path == "" || it.Status == "failed" || it.Status == "pruned" {
			continue
		}
		st.PrevByPath[it.Path] = it
	}
	return st
}

// ShouldSkipSynth decides whether a local synthesized file can be skipped under Policy.
func (s *RunState) ShouldSkipSynth(relPath, absPath, wantSpecHash string, allowZeroSize bool) (SampleItem, bool) {
	if s == nil || s.Policy == PolicyOverwrite {
		return SampleItem{}, false
	}
	info, err := os.Lstat(absPath)
	if err != nil || info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return SampleItem{}, false
	}
	if !allowZeroSize && info.Size() == 0 {
		return SampleItem{}, false
	}
	sz, sha, err := statAndSHA256(absPath)
	if err != nil {
		return SampleItem{}, false
	}

	prev, hasPrev := s.PrevByPath[relPath]
	if s.Policy == PolicySkip {
		return carryItemMetadata(prev, relPath, wantSpecHash, sz, sha), true
	}

	// PolicySync: skip only when recipe fingerprint and on-disk SHA-256 both match.
	if !hasPrev || prev.SpecHash == "" || prev.SpecHash != wantSpecHash {
		return SampleItem{}, false
	}
	if prev.SHA256 != "" && !strings.EqualFold(prev.SHA256, sha) {
		return SampleItem{}, false
	}
	return carryItemMetadata(prev, relPath, wantSpecHash, sz, sha), true
}

// ShouldSkipDownload decides whether a downloaded file can be skipped under Policy.
func (s *RunState) ShouldSkipDownload(
	relPath, absPath, srcURL string,
	magic MagicKind,
	expectedSHA256, wantSpecHash string,
) (SampleItem, bool) {
	if s == nil || s.Policy == PolicyOverwrite {
		return SampleItem{}, false
	}
	res, ok := verifyExistingFile(absPath, magic, expectedSHA256)
	if !ok {
		return SampleItem{}, false
	}

	prev, hasPrev := s.PrevByPath[relPath]
	if s.Policy == PolicySkip {
		specH := prev.SpecHash
		if specH == "" {
			specH = wantSpecHash
		}
		return carryItemMetadata(prev, relPath, specH, res.Size, res.SHA256), true
	}

	// PolicySync: accept exact recipe/SHA match, legacy v1 manifest match with same URL,
	// or strong expectedSHA256 content match when no prior manifest exists.
	if hasPrev {
		if prev.SpecHash != "" {
			if prev.SpecHash == wantSpecHash && (prev.SHA256 == "" || strings.EqualFold(prev.SHA256, res.SHA256)) {
				return carryItemMetadata(prev, relPath, wantSpecHash, res.Size, res.SHA256), true
			}
			return SampleItem{}, false
		}
		if prev.Source == srcURL {
			return carryItemMetadata(prev, relPath, wantSpecHash, res.Size, res.SHA256), true
		}
		return SampleItem{}, false
	}

	if expectedSHA256 != "" {
		return carryItemMetadata(SampleItem{}, relPath, wantSpecHash, res.Size, res.SHA256), true
	}
	return SampleItem{}, false
}

// ActionStatus returns "updated" if target already existed before replacement, otherwise defaultStatus.
func ActionStatus(existedBefore bool, defaultStatus string) string {
	if existedBefore {
		return "updated"
	}
	return defaultStatus
}

// FileExistsOnDisk reports whether path exists via Lstat (including symlinks and zero-byte files).
func FileExistsOnDisk(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}

// MergeAndPrune merges newly generated items with preserved items from untouched categories
// and prunes obsolete samplegen-managed files for cleanly completed categories.
func (s *RunState) MergeAndPrune(
	newItems []SampleItem,
	prunableCategories map[string]bool,
) ([]SampleItem, []SampleItem) {
	currentPaths := make(map[string]bool, len(newItems))
	for _, it := range newItems {
		if it.Path != "" {
			currentPaths[it.Path] = true
		}
	}

	merged := make([]SampleItem, 0, len(newItems)+len(s.PrevManifest.Items))
	merged = append(merged, newItems...)
	var pruned []SampleItem

	if s == nil {
		return merged, nil
	}

	for _, prev := range s.PrevManifest.Items {
		if prev.Path == "" || prev.Status == "failed" || prev.Status == "pruned" {
			continue
		}
		if currentPaths[prev.Path] {
			continue
		}
		abs := filepath.Join(s.OutDir, filepath.FromSlash(prev.Path))
		if prunableCategories[prev.Category] {
			if s.Prune && s.Policy != PolicySkip {
				if isSafePruneTarget(s.OutDir, abs, prev.Path) {
					if _, lstatErr := os.Lstat(abs); lstatErr == nil {
						if rmErr := os.Remove(abs); rmErr == nil {
							pruned = append(pruned, SampleItem{
								Category: prev.Category,
								Path:     prev.Path,
								Title:    prev.Title,
								Source:   prev.Source,
								Status:   "pruned",
							})
						} else {
							// Keep in manifest if removal failed (e.g., non-empty dir).
							prev.Status = "skipped"
							merged = append(merged, prev)
						}
					}
				}
				continue
			}
			// Prune disabled or PolicySkip: retain entry if still present on disk.
			if FileExistsOnDisk(abs) {
				prev.Status = "skipped"
				merged = append(merged, prev)
			}
			continue
		}

		// Category was not cleanly re-evaluated in this run (e.g. -only, -offline, or had errors):
		// preserve prior managed entries that still exist on disk.
		if FileExistsOnDisk(abs) {
			prev.Status = "skipped"
			merged = append(merged, prev)
		}
	}

	return merged, pruned
}

func carryItemMetadata(prev SampleItem, relPath, wantSpecHash string, size int64, sha string) SampleItem {
	out := prev
	out.Path = relPath
	out.Status = "skipped"
	out.Size = size
	out.SHA256 = sha
	out.SpecHash = wantSpecHash
	out.Error = ""
	return out
}

func mergePreservedProbed(dst *SampleItem, prev SampleItem) {
	if dst == nil {
		return
	}
	if dst.Width == 0 && prev.Width > 0 {
		dst.Width = prev.Width
	}
	if dst.Height == 0 && prev.Height > 0 {
		dst.Height = prev.Height
	}
	if dst.ColorSpace == "" && prev.ColorSpace != "" {
		dst.ColorSpace = prev.ColorSpace
	}
	if dst.BitDepth == 0 && prev.BitDepth > 0 {
		dst.BitDepth = prev.BitDepth
	}
	if !dst.HasAlpha && prev.HasAlpha {
		dst.HasAlpha = prev.HasAlpha
	}
	if dst.Camera == "" && prev.Camera != "" {
		dst.Camera = prev.Camera
	}
}

func isSafePruneTarget(outDir, absPath, relPath string) bool {
	if strings.HasPrefix(filepath.ToSlash(relPath), "_assets-not-indexed/") {
		base := filepath.Base(relPath)
		switch base {
		case "manifest.json", "catalog.html", "USAGE.md", ".samplegen.lock":
			return false
		}
	}
	cleanRoot := filepath.Clean(outDir)
	cleanTarget := filepath.Clean(absPath)
	rel, err := filepath.Rel(cleanRoot, cleanTarget)
	if err != nil {
		return false
	}
	return rel != "." && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

type dirLockPayload struct {
	PID       int    `json:"pid"`
	CreatedAt string `json:"created_at"`
}

// AcquireDirLock creates an exclusive lock file under _assets-not-indexed/.samplegen.lock
// and recovers stale locks left behind by crashed processes.
func AcquireDirLock(outDir string) (func(), error) {
	lockDir := filepath.Join(outDir, "_assets-not-indexed")
	if err := os.MkdirAll(lockDir, 0o750); err != nil {
		return nil, fmt.Errorf("create lock dir: %w", err)
	}
	lockPath := filepath.Join(lockDir, ".samplegen.lock")

	for attempt := 0; attempt < 2; attempt++ {
		f, err := os.OpenFile(lockPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600) // #nosec G304 -- controlled lock path inside outDir.
		if err == nil {
			payload, _ := json.Marshal(dirLockPayload{
				PID:       os.Getpid(),
				CreatedAt: time.Now().UTC().Format(time.RFC3339),
			})
			_, wErr := f.Write(append(payload, '\n'))
			cErr := f.Close()
			if wErr != nil || cErr != nil {
				_ = os.Remove(lockPath)
				return nil, fmt.Errorf("write lock file: %v %v", wErr, cErr)
			}
			return func() {
				_ = os.Remove(lockPath)
			}, nil
		}
		if !errors.Is(err, os.ErrExist) {
			return nil, fmt.Errorf("acquire lock %s: %w", lockPath, err)
		}

		// Inspect existing lock to see if the owning process is still alive.
		raw, readErr := os.ReadFile(lockPath) // #nosec G304 -- controlled lock path inside outDir.
		if readErr == nil {
			var info dirLockPayload
			if json.Unmarshal(raw, &info) == nil && checkLockAlive(info) {
				return nil, fmt.Errorf("another samplegen process (pid %d) is already running on %s", info.PID, outDir)
			}
		}
		_ = os.Remove(lockPath)
	}

	return nil, fmt.Errorf("failed to acquire lock %s after stale cleanup", lockPath)
}
