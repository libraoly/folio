package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
)

// ImageInfo holds basic technical metadata probed from an image file on disk.
type ImageInfo struct {
	Width      int
	Height     int
	ColorSpace string
	BitDepth   int
	HasAlpha   bool
	Make       string
	Model      string
}

// ErrToolUnavailable is returned when a macOS-specific utility is not present on the host.
var ErrToolUnavailable = errors.New("platform tool unavailable")

// HasSips reports whether Apple's built-in sips CLI is available.
func HasSips() bool {
	if runtime.GOOS != "darwin" {
		return false
	}
	_, err := exec.LookPath("sips")
	return err == nil
}

// HasHdiutil reports whether Apple's built-in hdiutil CLI is available.
func HasHdiutil() bool {
	if runtime.GOOS != "darwin" {
		return false
	}
	_, err := exec.LookPath("hdiutil")
	return err == nil
}

// SystemICCPath returns the path to a macOS ColorSync ICC profile if it exists.
func SystemICCPath(filename string) (string, bool) {
	if runtime.GOOS != "darwin" {
		return "", false
	}
	p := filepath.Join("/System/Library/ColorSync/Profiles", filename)
	info, err := os.Stat(p)
	if err != nil || info.IsDir() {
		return "", false
	}
	return p, true
}

// ReadSystemICC reads an ICC profile from macOS ColorSync Profiles.
func ReadSystemICC(filename string) ([]byte, error) {
	p, ok := SystemICCPath(filename)
	if !ok {
		return nil, fmt.Errorf("%w: ColorSync profile %s", ErrToolUnavailable, filename)
	}
	data, err := os.ReadFile(p) // #nosec G304 -- fixed system ColorSync directory.
	if err != nil {
		return nil, fmt.Errorf("read ColorSync profile %s: %w", p, err)
	}
	return data, nil
}

// ConvertWithSips converts src to dst using `sips -s format <format> <src> --out <dst>`.
func ConvertWithSips(ctx context.Context, src, dst, format string) error {
	bin, err := exec.LookPath("sips")
	if err != nil || runtime.GOOS != "darwin" {
		return fmt.Errorf("%w: sips", ErrToolUnavailable)
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o750); err != nil {
		return err
	}
	tmp := dst + ".tmp" + filepath.Ext(dst)
	_ = os.Remove(tmp)

	cmd := exec.CommandContext(ctx, bin, "-s", "format", format, src, "--out", tmp) // #nosec G204 -- resolved system sips path.
	if out, err := cmd.CombinedOutput(); err != nil {
		_ = os.Remove(tmp)
		return fmt.Errorf("sips convert %s to %s: %w (%s)", src, format, err, strings.TrimSpace(string(out)))
	}
	if err := os.Rename(tmp, dst); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

// ConvertProfileWithSips color-matches src to iccPath using `sips -m <iccPath> <src> --out <dst>`.
func ConvertProfileWithSips(ctx context.Context, src, dst, iccPath string) error {
	bin, err := exec.LookPath("sips")
	if err != nil || runtime.GOOS != "darwin" {
		return fmt.Errorf("%w: sips", ErrToolUnavailable)
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o750); err != nil {
		return err
	}
	tmp := dst + ".tmp" + filepath.Ext(dst)
	_ = os.Remove(tmp)

	cmd := exec.CommandContext(ctx, bin, "-m", iccPath, src, "--out", tmp) // #nosec G204 -- resolved system sips path.
	if out, err := cmd.CombinedOutput(); err != nil {
		_ = os.Remove(tmp)
		return fmt.Errorf("sips profile match %s: %w (%s)", iccPath, err, strings.TrimSpace(string(out)))
	}
	if err := os.Rename(tmp, dst); err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return nil
}

// CreateExternalVolumeDMG builds a read-write APFS .dmg disk image containing sampleFiles
// so users can mount/eject it via hdiutil to test Folio's offline root & relocate flows.
func CreateExternalVolumeDMG(ctx context.Context, dmgPath string, sampleFiles []string) error {
	bin, err := exec.LookPath("hdiutil")
	if err != nil || runtime.GOOS != "darwin" {
		return fmt.Errorf("%w: hdiutil", ErrToolUnavailable)
	}
	if err := os.MkdirAll(filepath.Dir(dmgPath), 0o750); err != nil {
		return err
	}

	stageDir, err := os.MkdirTemp("", "folio-dmg-stage-*")
	if err != nil {
		return fmt.Errorf("create dmg staging dir: %w", err)
	}
	defer func() {
		_ = os.RemoveAll(stageDir)
	}()

	for _, src := range sampleFiles {
		data, err := os.ReadFile(src) // #nosec G304 -- generated local sample file.
		if err != nil {
			return fmt.Errorf("read dmg seed %s: %w", src, err)
		}
		dst := filepath.Join(stageDir, filepath.Base(src))
		if err := os.WriteFile(dst, data, 0o600); err != nil {
			return fmt.Errorf("stage dmg file %s: %w", dst, err)
		}
	}

	tmpDmg := dmgPath + ".tmp.dmg"
	_ = os.Remove(tmpDmg)
	cmd := exec.CommandContext( // #nosec G204 -- resolved system hdiutil path.
		ctx,
		bin,
		"create",
		"-fs", "APFS",
		"-volname", "FolioExternalTest",
		"-srcfolder", stageDir,
		"-format", "UDRW",
		"-ov",
		tmpDmg,
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		_ = os.Remove(tmpDmg)
		return fmt.Errorf("hdiutil create: %w (%s)", err, strings.TrimSpace(string(out)))
	}
	if err := os.Rename(tmpDmg, dmgPath); err != nil {
		_ = os.Remove(tmpDmg)
		return err
	}
	return nil
}

// ProbeImagesWithSips batch-queries technical image properties using macOS sips.
func ProbeImagesWithSips(ctx context.Context, paths []string) map[string]ImageInfo {
	out := make(map[string]ImageInfo)
	if !HasSips() || len(paths) == 0 {
		return out
	}
	bin, err := exec.LookPath("sips")
	if err != nil {
		return out
	}

	const batchSize = 40
	for start := 0; start < len(paths); start += batchSize {
		end := min(len(paths), start+batchSize)
		batch := paths[start:end]

		args := make([]string, 0, 16+len(batch))
		args = append(args,
			"-g", "pixelWidth",
			"-g", "pixelHeight",
			"-g", "space",
			"-g", "profile",
			"-g", "bitsPerSample",
			"-g", "hasAlpha",
			"-g", "make",
			"-g", "model",
		)
		args = append(args, batch...)

		cmd := exec.CommandContext(ctx, bin, args...) // #nosec G204 -- resolved system sips path.
		rawOut, _ := cmd.CombinedOutput()
		parseSipsBatchOutput(string(rawOut), out)
	}
	return out
}

func parseSipsBatchOutput(output string, dst map[string]ImageInfo) {
	var curPath string
	var curSpace string
	var curProfile string
	var curInfo ImageInfo

	flush := func() {
		if curPath == "" {
			return
		}
		if curProfile != "" && curProfile != "<nil>" {
			curInfo.ColorSpace = curProfile
		} else if curSpace != "" && curSpace != "<nil>" {
			curInfo.ColorSpace = curSpace
		}
		dst[filepath.Clean(curPath)] = curInfo
		if resolved, err := filepath.EvalSymlinks(curPath); err == nil {
			dst[filepath.Clean(resolved)] = curInfo
		}
	}

	for _, rawLine := range strings.Split(output, "\n") {
		line := strings.TrimRight(rawLine, "\r")
		if line == "" {
			continue
		}
		if !strings.HasPrefix(line, " ") && !strings.HasPrefix(line, "\t") {
			if strings.HasPrefix(line, "Error") || strings.HasPrefix(line, "Warning") {
				continue
			}
			flush()
			curPath = strings.TrimSpace(line)
			curSpace = ""
			curProfile = ""
			curInfo = ImageInfo{}
			continue
		}
		trimmed := strings.TrimSpace(line)
		key, val, ok := strings.Cut(trimmed, ":")
		if !ok {
			continue
		}
		val = strings.TrimSpace(val)
		if val == "<nil>" {
			val = ""
		}
		switch strings.TrimSpace(key) {
		case "pixelWidth":
			if n, err := strconv.Atoi(val); err == nil {
				curInfo.Width = n
			}
		case "pixelHeight":
			if n, err := strconv.Atoi(val); err == nil {
				curInfo.Height = n
			}
		case "space":
			curSpace = val
		case "profile":
			curProfile = val
		case "bitsPerSample":
			if n, err := strconv.Atoi(val); err == nil {
				curInfo.BitDepth = n
			}
		case "hasAlpha":
			curInfo.HasAlpha = strings.EqualFold(val, "yes")
		case "make":
			curInfo.Make = val
		case "model":
			curInfo.Model = val
		}
	}
	flush()
}
