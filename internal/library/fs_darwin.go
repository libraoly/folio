//go:build darwin

package library

import (
	"bytes"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/unix"
)

const timeMachineExcludeAttr = "com.apple.metadata:com_apple_backup_excludeItem"

// Binary plist encoding of the single string "com.apple.backupd", matching
// macOS CSBackupSetItemExcluded / tmutil addexclusion metadata.
var timeMachineExcludePlist = []byte{
	0x62, 0x70, 0x6c, 0x69, 0x73, 0x74, 0x30, 0x30,
	0x5f, 0x10, 0x11, 0x63, 0x6f, 0x6d, 0x2e, 0x61,
	0x70, 0x70, 0x6c, 0x65, 0x2e, 0x62, 0x61, 0x63,
	0x6b, 0x75, 0x70, 0x64, 0x08, 0x00, 0x00, 0x00,
	0x00, 0x00, 0x00, 0x01, 0x01, 0x00, 0x00, 0x00,
	0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00,
	0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
	0x00, 0x00, 0x00, 0x00, 0x1c,
}

// ExcludeFromBackup applies a non-root macOS Time Machine exclusion xattr on dir.
func ExcludeFromBackup(dir string) error {
	var existing [64]byte
	if n, err := unix.Getxattr(dir, timeMachineExcludeAttr, existing[:]); err == nil && bytes.Equal(existing[:n], timeMachineExcludePlist) {
		return nil
	}
	if err := unix.Setxattr(dir, timeMachineExcludeAttr, timeMachineExcludePlist, 0); err != nil {
		return fmt.Errorf("set Time Machine exclusion on %s: %w", dir, err)
	}
	return nil
}

// CheckLocalFS inspects path for non-local filesystems or cloud-synced directories.
func CheckLocalFS(path string) []string {
	var warnings []string

	target := nearestExistingDir(path)
	if target != "" {
		var st unix.Statfs_t
		if err := unix.Statfs(target, &st); err == nil {
			fsType := strings.ToLower(unix.ByteSliceToString(st.Fstypename[:]))
			switch fsType {
			case "smbfs", "nfs", "afpfs", "webdav", "fusefs", "macfuse", "osxfuse", "cifs":
				warnings = append(warnings, fmt.Sprintf("path %s resides on non-local filesystem (%s); SQLite WAL reliability may degrade", path, fsType))
			}
		}
	}

	warnings = append(warnings, checkCloudSyncedPath(path)...)
	return warnings
}

func checkCloudSyncedPath(path string) []string {
	slashed := filepath.ToSlash(filepath.Clean(path))
	markers := []string{
		"/Library/Mobile Documents",
		"/Library/CloudStorage",
	}
	for _, marker := range markers {
		if strings.Contains(slashed, marker+"/") || strings.HasSuffix(slashed, marker) {
			return []string{fmt.Sprintf("path %s resides inside cloud-synced storage (%s); SQLite WAL databases should remain on local disk", path, strings.TrimPrefix(marker, "/"))}
		}
	}
	return nil
}

func nearestExistingDir(path string) string {
	cur := filepath.Clean(path)
	for {
		info, err := os.Stat(cur)
		if err == nil {
			if info.IsDir() {
				return cur
			}
			return filepath.Dir(cur)
		}
		parent := filepath.Dir(cur)
		if parent == cur {
			return ""
		}
		cur = parent
	}
}
