//go:build !unix

package export

import (
	"os"

	"golang.org/x/image/font/sfnt"
)

func parseFontCollectionFile(path string) (*sfnt.Collection, func(), error) {
	f, err := os.Open(path) // #nosec G304 -- path discovered from OS system font directories only.
	if err != nil {
		return nil, nil, err
	}
	col, parseErr := sfnt.ParseCollectionReaderAt(f)
	if parseErr != nil {
		_ = f.Close()
		return nil, nil, parseErr
	}
	return col, func() { _ = f.Close() }, nil
}
