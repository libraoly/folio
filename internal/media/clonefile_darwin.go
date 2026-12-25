//go:build darwin

package media

import "golang.org/x/sys/unix"

const supportsClonefile = true

func cloneFileNative(srcPath, dstPath string) error {
	return unix.Clonefile(srcPath, dstPath, 0)
}
