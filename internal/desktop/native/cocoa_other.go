//go:build !darwin

package native

import (
	"os"
	"strings"
)

// RegisterAccentColorDefault is a no-op on non-macOS platforms.
func RegisterAccentColorDefault() {}

// IsSystemDarkMode defaults to dark mode on non-macOS platforms before the WebView mounts.
func IsSystemDarkMode() bool { return true }

// SystemPreferredLanguage reads the OS locale environment variables on non-macOS platforms.
func SystemPreferredLanguage() string {
	for _, key := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		raw := strings.TrimSpace(os.Getenv(key))
		if raw == "" || raw == "C" || raw == "POSIX" {
			continue
		}
		if base, _, ok := strings.Cut(raw, "."); ok {
			raw = base
		}
		if base, _, ok := strings.Cut(raw, "@"); ok {
			raw = base
		}
		return strings.TrimSpace(raw)
	}
	return ""
}
