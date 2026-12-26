//go:build darwin

package library_test

import (
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"folio/internal/library"
)

func TestExcludeFromBackupDarwin(t *testing.T) {
	dir := t.TempDir()
	if err := library.ExcludeFromBackup(dir); err != nil {
		t.Fatalf("ExcludeFromBackup: %v", err)
	}

	out, err := exec.Command("tmutil", "isexcluded", dir).CombinedOutput() // #nosec G204 -- test calls fixed tmutil subcommand on t.TempDir().
	if err != nil {
		t.Fatalf("tmutil isexcluded: %v (%s)", err, string(out))
	}
	if !strings.Contains(string(out), "[Excluded]") {
		t.Fatalf("expected [Excluded] from tmutil isexcluded, got %q", string(out))
	}
}

func TestCheckLocalFSDarwin(t *testing.T) {
	localDir := t.TempDir()
	if warnings := library.CheckLocalFS(localDir); len(warnings) != 0 {
		t.Fatalf("expected zero warnings for local temp dir, got %v", warnings)
	}

	cloudPath := filepath.Join("/Users", "example", "Library", "Mobile Documents", "com~apple~CloudDocs", "Folio")
	warnings := library.CheckLocalFS(cloudPath)
	if len(warnings) == 0 {
		t.Fatalf("expected cloud-synced storage warning for %s", cloudPath)
	}
}
