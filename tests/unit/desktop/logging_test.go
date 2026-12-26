package desktop_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"folio/internal/desktop"
)

func TestOpenAppLoggerCreatesAndRotates(t *testing.T) {
	appDir := t.TempDir()
	logsDir := filepath.Join(appDir, desktop.LogsDirName)
	logPath := filepath.Join(logsDir, desktop.LogFileName)

	// First open creates logs/folio.log and writes entries.
	logger, dir, closeFn := desktop.OpenAppLogger(appDir)
	if dir != logsDir {
		t.Fatalf("logDir = %q, want %q", dir, logsDir)
	}
	logger.Info("first boot")
	closeFn()

	raw, err := os.ReadFile(logPath) // #nosec G304 -- logPath is under t.TempDir().
	if err != nil {
		t.Fatalf("ReadFile folio.log: %v", err)
	}
	if !strings.Contains(string(raw), "first boot") {
		t.Fatalf("expected log line in folio.log, got %q", string(raw))
	}

	// Oversized folio.log (> 5 MiB) rotates to folio.1.log on next startup.
	oversized := make([]byte, desktop.MaxLogFileBytes+128)
	for i := range oversized {
		oversized[i] = 'a'
	}
	if err := os.WriteFile(logPath, oversized, 0o600); err != nil {
		t.Fatalf("WriteFile oversized: %v", err)
	}

	logger2, _, closeFn2 := desktop.OpenAppLogger(appDir)
	logger2.Info("after rotate")
	closeFn2()

	backupInfo, err := os.Stat(filepath.Join(logsDir, desktop.RotatedLogFileName))
	if err != nil {
		t.Fatalf("expected rotated folio.1.log: %v", err)
	}
	if backupInfo.Size() != int64(len(oversized)) {
		t.Fatalf("rotated size = %d, want %d", backupInfo.Size(), len(oversized))
	}

	rotatedFresh, err := os.ReadFile(logPath) // #nosec G304 -- logPath is under t.TempDir().
	if err != nil {
		t.Fatalf("ReadFile fresh folio.log: %v", err)
	}
	if !strings.Contains(string(rotatedFresh), "after rotate") {
		t.Fatalf("expected fresh entry after rotation, got %q", string(rotatedFresh))
	}
}

func TestOpenAppLoggerRotatesMidProcess(t *testing.T) {
	appDir := t.TempDir()
	logsDir := filepath.Join(appDir, desktop.LogsDirName)
	logPath := filepath.Join(logsDir, desktop.LogFileName)
	backupPath := filepath.Join(logsDir, desktop.RotatedLogFileName)

	w, _, closeFn := desktop.OpenAppLoggerWithWriter(appDir)
	defer closeFn()

	chunk := make([]byte, (desktop.MaxLogFileBytes/2)+1024)
	for i := range chunk {
		chunk[i] = 'x'
	}
	if _, err := w.Write(chunk); err != nil {
		t.Fatalf("first Write: %v", err)
	}
	if _, err := w.Write(chunk); err != nil {
		t.Fatalf("second Write (triggers runtime rotation): %v", err)
	}

	backupInfo, err := os.Stat(backupPath)
	if err != nil {
		t.Fatalf("expected runtime rotated backup folio.1.log: %v", err)
	}
	if backupInfo.Size() != int64(len(chunk)) {
		t.Fatalf("backup size = %d, want %d", backupInfo.Size(), len(chunk))
	}
	curInfo, err := os.Stat(logPath)
	if err != nil {
		t.Fatalf("expected active folio.log: %v", err)
	}
	if curInfo.Size() != int64(len(chunk)) {
		t.Fatalf("active log size = %d, want %d", curInfo.Size(), len(chunk))
	}
}
