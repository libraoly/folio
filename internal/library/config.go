package library

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

const (
	currentConfigVersion        = 1
	currentLibraryFormatVersion = 1
)

// Config stores global application library registration and active selection.
type Config struct {
	Version       int            `json:"version"`
	ActiveLibrary string         `json:"active_library"`
	Libraries     []LibraryEntry `json:"libraries"`
}

// LibraryEntry describes a known library in ~/.folio/config.json.
type LibraryEntry struct {
	UUID       string `json:"uuid"`
	Name       string `json:"name"`
	Dir        string `json:"dir"`
	LastOpened int64  `json:"last_opened"`
}

// LibraryMeta is stored inside <libraryDir>/library.json.
type LibraryMeta struct {
	UUID          string `json:"uuid"`
	Name          string `json:"name"`
	FormatVersion int    `json:"format_version"`
	CreatedAt     int64  `json:"created_at"`
}

// ResolveAppDir returns the global Folio directory (--data-dir > FOLIO_DATA_DIR > ~/.folio).
func ResolveAppDir(flagDir string) (string, error) {
	dir := strings.TrimSpace(flagDir)
	if dir == "" {
		dir = strings.TrimSpace(os.Getenv("FOLIO_DATA_DIR"))
	}
	if dir == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return "", fmt.Errorf("resolve user home dir: %w", err)
		}
		dir = filepath.Join(home, ".folio")
	}
	abs, err := filepath.Abs(dir)
	if err != nil {
		return "", fmt.Errorf("resolve app dir: %w", err)
	}
	return filepath.Clean(abs), nil
}

func readJSONFile[T any](path string) (T, bool, error) {
	var zero T
	data, err := os.ReadFile(path) // #nosec G304 -- config/meta paths are resolved inside validated app/library dirs.
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return zero, false, nil
		}
		return zero, false, err
	}
	var out T
	if err := json.Unmarshal(data, &out); err != nil {
		return zero, true, fmt.Errorf("decode %s: %w", filepath.Base(path), err)
	}
	return out, true, nil
}

func writeJSONAtomic(path string, value any) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return fmt.Errorf("create json dir: %w", err)
	}

	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal %s: %w", filepath.Base(path), err)
	}
	data = append(data, '\n')

	tmp, err := os.CreateTemp(dir, ".tmp-*.json")
	if err != nil {
		return fmt.Errorf("create temp file: %w", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write temp file: %w", err)
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("chmod temp file: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("sync temp file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp file: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("rename %s: %w", filepath.Base(path), err)
	}
	cleanup = false
	return nil
}
