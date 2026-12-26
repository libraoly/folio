package desktop

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"
)

const (
	// LogsDirName is the subdirectory under appDir storing runtime log files.
	LogsDirName = "logs"
	// LogFileName is the active runtime log file name.
	LogFileName = "folio.log"
	// RotatedLogFileName is the previous rotated log file name.
	RotatedLogFileName = "folio.1.log"
	// MaxLogFileBytes is the threshold above which folio.log rotates on startup.
	MaxLogFileBytes = 5 << 20 // 5 MiB
)

// OpenAppLogger opens the rotating desktop log file under appDir/logs and returns a stderr+file logger.
func OpenAppLogger(appDir string) (logger *slog.Logger, logDir string, closeFn func()) {
	fallback := func() (*slog.Logger, string, func()) {
		return slog.New(slog.NewTextHandler(os.Stderr, nil)), "", func() {}
	}
	if appDir == "" {
		return fallback()
	}

	dir := filepath.Join(filepath.Clean(appDir), LogsDirName)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return fallback()
	}

	logPath := filepath.Join(dir, LogFileName)
	if info, err := os.Stat(logPath); err == nil && !info.IsDir() && info.Size() > MaxLogFileBytes {
		backupPath := filepath.Join(dir, RotatedLogFileName)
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
