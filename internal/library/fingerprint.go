package library

import (
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/cespare/xxhash/v2"
)

const hashChunkBytes = 64 * 1024

type fileHasher struct {
	buf    [hashChunkBytes]byte
	digest *xxhash.Digest
	sumBuf [8]byte
	hexBuf [16]byte
}

var fileHasherPool = sync.Pool{
	New: func() any {
		return newFileHasher()
	},
}

func newFileHasher() *fileHasher {
	return &fileHasher{
		digest: xxhash.New(),
	}
}

func (fh *fileHasher) HashFile(path string) (string, int64, error) {
	f, err := os.Open(path) // #nosec G304 -- scanner hashes discovered files inside registered roots.
	if err != nil {
		return "", 0, fmt.Errorf("open file for hash: %w", err)
	}
	defer func() {
		_ = f.Close()
	}()

	info, err := f.Stat()
	if err != nil {
		return "", 0, fmt.Errorf("stat file for hash: %w", err)
	}
	size := info.Size()

	fh.digest.Reset()
	switch {
	case size > 0 && size <= hashChunkBytes:
		n, readErr := io.ReadFull(f, fh.buf[:size])
		if n > 0 {
			if _, wErr := fh.digest.Write(fh.buf[:n]); wErr != nil {
				return "", 0, fmt.Errorf("write chunk to hash: %w", wErr)
			}
		}
		if readErr != nil && !errors.Is(readErr, io.EOF) && !errors.Is(readErr, io.ErrUnexpectedEOF) {
			return "", 0, fmt.Errorf("read file for hash: %w", readErr)
		}
	case size <= 2*hashChunkBytes:
		for {
			n, readErr := f.Read(fh.buf[:])
			if n > 0 {
				if _, wErr := fh.digest.Write(fh.buf[:n]); wErr != nil {
					return "", 0, fmt.Errorf("write chunk to hash: %w", wErr)
				}
			}
			if errors.Is(readErr, io.EOF) {
				break
			}
			if readErr != nil {
				return "", 0, fmt.Errorf("read file for hash: %w", readErr)
			}
		}
	default:
		if err := readFullAt(f, fh.buf[:], 0); err != nil {
			return "", 0, fmt.Errorf("read head chunk: %w", err)
		}
		if _, err := fh.digest.Write(fh.buf[:]); err != nil {
			return "", 0, fmt.Errorf("write head chunk to hash: %w", err)
		}
		if err := readFullAt(f, fh.buf[:], size-hashChunkBytes); err != nil {
			return "", 0, fmt.Errorf("read tail chunk: %w", err)
		}
		if _, err := fh.digest.Write(fh.buf[:]); err != nil {
			return "", 0, fmt.Errorf("write tail chunk to hash: %w", err)
		}
	}

	binary.LittleEndian.PutUint64(fh.sumBuf[:], uint64(size)) // #nosec G115 -- file sizes from Stat are non-negative.
	if _, err := fh.digest.Write(fh.sumBuf[:]); err != nil {
		return "", 0, fmt.Errorf("write size to hash: %w", err)
	}

	binary.BigEndian.PutUint64(fh.sumBuf[:], fh.digest.Sum64())
	hex.Encode(fh.hexBuf[:], fh.sumBuf[:])
	return string(fh.hexBuf[:]), size, nil
}

func readFullAt(r io.ReaderAt, buf []byte, off int64) error {
	read := 0
	for read < len(buf) {
		n, err := r.ReadAt(buf[read:], off+int64(read))
		read += n
		if err != nil {
			if errors.Is(err, io.EOF) && read == len(buf) {
				return nil
			}
			return err
		}
	}
	return nil
}

// HashFile computes the canonical xxHash64 identity fingerprint over head 64KB,
// tail 64KB, and 8-byte little-endian file size (or full file + size if <= 128KB).
func HashFile(path string) (string, int64, error) {
	fh := fileHasherPool.Get().(*fileHasher)
	defer fileHasherPool.Put(fh)
	return fh.HashFile(path)
}

// ShouldIgnore applies the canonical ignore list for files, directories, and symlinks.
func ShouldIgnore(name string, mode fs.FileMode) bool {
	if mode&fs.ModeSymlink != 0 {
		return true
	}
	if strings.HasPrefix(name, "._") {
		return true
	}
	switch name {
	case ".DS_Store", ".Trashes", ".Spotlight-V100", ".fseventsd", "@eaDir", "Thumbs.db", ".git":
		return true
	default:
		return false
	}
}

func asciiLowerEq(s, lower string) bool {
	if len(s) != len(lower) {
		return false
	}
	for i := range len(s) {
		c := s[i]
		if c >= 'A' && c <= 'Z' {
			c += 'a' - 'A'
		}
		if c != lower[i] {
			return false
		}
	}
	return true
}

// ClassifyFormat maps a filename extension to its canonical Folio format tag and MIME type.
func ClassifyFormat(filename string) (format, mime string, ok bool) {
	ext := filepath.Ext(filename)
	switch len(ext) {
	case 4:
		switch {
		case asciiLowerEq(ext, ".jpg"):
			return "jpeg", "image/jpeg", true
		case asciiLowerEq(ext, ".png"):
			return "png", "image/png", true
		case asciiLowerEq(ext, ".tif"):
			return "tiff", "image/tiff", true
		case asciiLowerEq(ext, ".cr3"), asciiLowerEq(ext, ".raf"), asciiLowerEq(ext, ".arw"), asciiLowerEq(ext, ".nef"), asciiLowerEq(ext, ".dng"), asciiLowerEq(ext, ".cr2"):
			return "raw", "image/x-raw", true
		}
	case 5:
		switch {
		case asciiLowerEq(ext, ".jpeg"):
			return "jpeg", "image/jpeg", true
		case asciiLowerEq(ext, ".heic"), asciiLowerEq(ext, ".heif"):
			return "heic", "image/heic", true
		case asciiLowerEq(ext, ".webp"):
			return "webp", "image/webp", true
		case asciiLowerEq(ext, ".tiff"):
			return "tiff", "image/tiff", true
		}
	}
	return "", "", false
}
