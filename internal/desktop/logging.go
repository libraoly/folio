package desktop

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"
)

const (
	logsDirName        = "logs"
	logFileName        = "folio.log"
	rotatedLogFileName = "folio.1.log"
	maxLogFileBytes    = 5 << 20 // 5 MiB
)

func openAppLogger(appDir string) (logger *slog.Logger, logDir string, closeFn func()) {
	fallback := func() (*slog.Logger, string, func()) {
		return slog.New(slog.NewTextHandler(os.Stderr, nil)), "", func() {}
	}
	if appDir == "" {
		return fallback()
	}

	dir := filepath.Join(filepath.Clean(appDir), logsDirName)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return fallback()
	}

	logPath := filepath.Join(dir, logFileName)
	if info, err := os.Stat(logPath); err == nil && !info.IsDir() && info.Size() > maxLogFileBytes {
		backupPath := filepath.Join(dir, rotatedLogFileName)
		// Best-effort rotation; proceed to append if previous backup cannot be replaced.
		_ = os.Remove(backupPath)
		_ = os.Rename(logPath, backupPath)
	}

	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600) // #nosec G304 -- logPath is anchored under validated appDir/logs.
	if err != nil {
		return fallback()
	}

	writer := io.MultiWriter(os.Stderr, f)
	return slog.New(slog.NewTextHandler(writer, nil)), dir, func() {
		// Best-effort flush/close during application shutdown.
		_ = f.Close()
	}
}
