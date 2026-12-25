//go:build !darwin

package native

// RegisterAccentColorDefault is a no-op on non-macOS platforms.
func RegisterAccentColorDefault() {}

// IsSystemDarkMode defaults to dark mode on non-macOS platforms before the WebView mounts.
func IsSystemDarkMode() bool { return true }
