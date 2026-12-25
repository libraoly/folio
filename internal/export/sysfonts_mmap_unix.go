//go:build unix

package export

import (
	"os"

	"golang.org/x/image/font/sfnt"
	"golang.org/x/sys/unix"
)

func parseFontCollectionFile(path string) (*sfnt.Collection, func(), error) {
	f, err := os.Open(path) // #nosec G304 -- path discovered from OS system font directories only.
	if err != nil {
		return nil, nil, err
	}
	info, statErr := f.Stat()
	if statErr == nil && info.Size() > 0 && info.Size() <= 256<<20 {
		mapped, mmapErr := unix.Mmap(int(f.Fd()), 0, int(info.Size()), unix.PROT_READ, unix.MAP_SHARED)
		if mmapErr == nil {
			_ = f.Close()
			col, parseErr := sfnt.ParseCollection(mapped)
			if parseErr != nil {
				_ = unix.Munmap(mapped)
				return nil, nil, parseErr
			}
			return col, func() { _ = unix.Munmap(mapped) }, nil
		}
	}

	col, parseErr := sfnt.ParseCollectionReaderAt(f)
	if parseErr != nil {
		_ = f.Close()
		return nil, nil, parseErr
	}
	return col, func() { _ = f.Close() }, nil
}
