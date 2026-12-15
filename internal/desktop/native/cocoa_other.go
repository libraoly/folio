//go:build !darwin

package native

// RegisterAccentColorDefault is a no-op on non-macOS platforms.
func RegisterAccentColorDefault() {}
