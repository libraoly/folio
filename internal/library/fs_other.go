//go:build !darwin

package library

import (
	"fmt"
	"path/filepath"
	"strings"
)

// ExcludeFromBackup is a no-op outside macOS.
func ExcludeFromBackup(_ string) error {
	return nil
}

// CheckLocalFS performs portable path advisories outside macOS.
func CheckLocalFS(path string) []string {
	return checkCloudSyncedPath(path)
}

func checkCloudSyncedPath(path string) []string {
	slashed := filepath.ToSlash(filepath.Clean(path))
	markers := []string{
		"/OneDrive",
		"/Dropbox",
		"/iCloudDrive",
	}
	for _, marker := range markers {
		if strings.Contains(slashed, marker+"/") || strings.HasSuffix(slashed, marker) {
			return []string{fmt.Sprintf("path %s appears to be inside cloud-synced storage; SQLite WAL databases should remain on local disk", path)}
		}
	}
	return nil
}
