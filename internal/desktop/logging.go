package desktop

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
)

const (
	// LogsDirName is the subdirectory under appDir storing runtime log files.
	LogsDirName = "logs"
	// LogFileName is the active runtime log file name.
	LogFileName = "folio.log"
	// RotatedLogFileName is the previous rotated log file name.
	RotatedLogFileName = "folio.1.log"
	// MaxLogFileBytes is the threshold above which folio.log rotates on startup and during runtime.
	MaxLogFileBytes = 5 << 20 // 5 MiB
)

type rotatingLogFile struct {
	mu         sync.Mutex
	file       *os.File
	logPath    string
	backupPath string
	written    int64
	closed     bool
}

func (r *rotatingLogFile) Write(p []byte) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed || r.file == nil {
		return len(p), nil
	}
	if r.written+int64(len(p)) > MaxLogFileBytes {
		_ = r.file.Close()
		_ = os.Remove(r.backupPath)
		_ = os.Rename(r.logPath, r.backupPath)
		next, err := os.OpenFile(r.logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600) // #nosec G304 -- logPath is anchored under validated appDir/logs.
		if err != nil {
			r.file = nil
			r.closed = true
			return len(p), nil
		}
		r.file = next
		r.written = 0
	}
	n, err := r.file.Write(p)
	r.written += int64(n)
	return n, err
}

func (r *rotatingLogFile) Close() {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.closed {
		return
	}
	r.closed = true
	if r.file != nil {
		_ = r.file.Close()
		r.file = nil
	}
}

// SwitchableLogWriter routes log output to stderr initially and upgrades
// atomically to stderr + rotating log file once single-instance checks pass.
type SwitchableLogWriter struct {
	mu     sync.Mutex
	target io.Writer
}

// NewSwitchableLogWriter returns a thread-safe writer initially backed by os.Stderr.
func NewSwitchableLogWriter() *SwitchableLogWriter {
	return &SwitchableLogWriter{target: os.Stderr}
}

// SetTarget updates the active destination writer.
func (w *SwitchableLogWriter) SetTarget(next io.Writer) {
	if next == nil {
		next = os.Stderr
	}
	w.mu.Lock()
	w.target = next
	w.mu.Unlock()
}

// Write forwards p to the active target writer.
func (w *SwitchableLogWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	t := w.target
	w.mu.Unlock()
	if t == nil {
		return len(p), nil
	}
	return t.Write(p)
}

// OpenAppLoggerWithWriter opens the rotating desktop log file under appDir/logs
// and returns the combined writer, logDir, and close callback.
func OpenAppLoggerWithWriter(appDir string) (writer io.Writer, logDir string, closeFn func()) {
	if appDir == "" {
		return os.Stderr, "", func() {}
	}

	dir := filepath.Join(filepath.Clean(appDir), LogsDirName)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return os.Stderr, "", func() {}
	}

	logPath := filepath.Join(dir, LogFileName)
	backupPath := filepath.Join(dir, RotatedLogFileName)
	var initialSize int64
	if info, err := os.Stat(logPath); err == nil && !info.IsDir() {
		if info.Size() > MaxLogFileBytes {
			_ = os.Remove(backupPath)
			_ = os.Rename(logPath, backupPath)
		} else {
			initialSize = info.Size()
		}
	}

	f, err := os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600) // #nosec G304 -- logPath is anchored under validated appDir/logs.
	if err != nil {
		return os.Stderr, "", func() {}
	}

	rf := &rotatingLogFile{
		file:       f,
		logPath:    logPath,
		backupPath: backupPath,
		written:    initialSize,
	}
	return io.MultiWriter(os.Stderr, rf), dir, rf.Close
}

// OpenAppLogger opens the rotating desktop log file under appDir/logs and returns a stderr+file logger.
func OpenAppLogger(appDir string) (logger *slog.Logger, logDir string, closeFn func()) {
	w, dir, closeLog := OpenAppLoggerWithWriter(appDir)
	return slog.New(slog.NewTextHandler(w, nil)), dir, closeLog
}
