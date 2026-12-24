package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

const defaultRawCatalogURL = "https://raw.pixls.us/json/getrepository.php?set=all"

var (
	reHref   = regexp.MustCompile(`href=['"]([^'"]+)['"]`)
	reSHA256 = regexp.MustCompile(`sha256 Checksum['"]>([0-9a-fA-F]{64})<`)
	reSizeMB = regexp.MustCompile(`\(([0-9]+(?:\.[0-9]+)?)MB\)`)
)

var rawTargetExtensions = []string{".cr3", ".raf", ".arw", ".nef", ".dng", ".cr2"}

type rawCatalogPayload struct {
	Data [][]any `json:"data"`
}

// RawEntry represents one parsed CC0 entry from the raw.pixls.us catalog.
type RawEntry struct {
	Make    string
	Model   string
	Variant string
	Ext     string
	URL     string
	SHA256  string
	SizeMB  float64
}

type rawSelectOptions struct {
	MaxSizeMB float64
}

func crawlRawAndPairs(
	ctx context.Context,
	fetcher *Fetcher,
	catalogURL string,
	outDir string,
	maxRawMB float64,
	state *RunState,
) ([]SampleItem, error) {
	if catalogURL == "" {
		catalogURL = defaultRawCatalogURL
	}
	dir := filepath.Join(outDir, "02-raw-and-pairs")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return nil, err
	}

	var payload rawCatalogPayload
	if err := fetcher.FetchJSON(ctx, catalogURL, &payload); err != nil {
		return nil, fmt.Errorf("fetch raw.pixls.us catalog: %w", err)
	}

	entries := parseRawCatalog(payload.Data)
	selected := selectRawCandidates(entries, rawSelectOptions{MaxSizeMB: maxRawMB})

	var items []SampleItem
	downloadedByExt := make(map[string]string)

	for _, ext := range rawTargetExtensions {
		entry, ok := selected[ext]
		if !ok {
			items = append(items, SampleItem{
				Category: "raw",
				Path:     filepath.ToSlash(filepath.Join("02-raw-and-pairs", "missing"+ext)),
				Source:   catalogURL,
				Status:   "failed",
				Error:    fmt.Sprintf("no CC0 %s candidate found in catalog", ext),
			})
			continue
		}

		filename := buildRawFilename(entry)
		dest := filepath.Join(dir, filename)
		rel := filepath.ToSlash(filepath.Join("02-raw-and-pairs", filename))
		specH := specHash("raw", entry.URL, entry.SHA256)

		res, err := fetcher.Download(ctx, DownloadSpec{
			URL:            entry.URL,
			DestPath:       dest,
			RelPath:        rel,
			SpecHash:       specH,
			Magic:          MagicRAW,
			ExpectedSHA256: entry.SHA256,
		})
		if err != nil {
			items = append(items, SampleItem{
				Category: "raw",
				Path:     rel,
				Source:   entry.URL,
				SpecHash: specH,
				Status:   "failed",
				Error:    err.Error(),
			})
			continue
		}

		downloadedByExt[ext] = dest
		it := SampleItem{
			Category:  "raw",
			Path:      rel,
			Title:     fmt.Sprintf("%s %s (%s)", entry.Make, entry.Model, strings.ToUpper(strings.TrimPrefix(ext, "."))),
			Author:    "raw.pixls.us (CC0)",
			Source:    entry.URL,
			CreditURL: "https://raw.pixls.us/",
			Purpose:   fmt.Sprintf("Verify real %s camera RAW decode, thumbnail & EXIF extraction", strings.ToUpper(strings.TrimPrefix(ext, "."))),
			SpecHash:  specH,
			Status:    res.Status,
			Size:      res.Size,
			SHA256:    res.SHA256,
		}
		if res.Prev != nil {
			mergePreservedProbed(&it, *res.Prev)
		}
		items = append(items, it)
	}

	pairItems := buildRawJPEGPairs(ctx, dir, downloadedByExt, state)
	items = append(items, pairItems...)
	return items, nil
}

func parseRawCatalog(rows [][]any) []RawEntry {
	entries := make([]RawEntry, 0, len(rows))
	for _, row := range rows {
		if len(row) < 8 {
			continue
		}
		makeStr := anyToString(row[0])
		modelStr := anyToString(row[1])
		variantStr := anyToString(row[2])
		licenseHTML := anyToString(row[5])
		fileHTML := anyToString(row[7])

		// Keep only explicit CC0 public-domain samples.
		lowerLic := strings.ToLower(licenseHTML)
		if !strings.Contains(lowerLic, "creativecommons.org/publicdomain/zero") && !strings.Contains(lowerLic, "creative commons 0") {
			continue
		}

		hrefMatch := reHref.FindStringSubmatch(fileHTML)
		if len(hrefMatch) < 2 {
			continue
		}
		rawURL := encodeURLSpaces(hrefMatch[1])
		ext := strings.ToLower(filepath.Ext(rawURL))
		if !isTargetRawExt(ext) {
			continue
		}

		var shaHex string
		if m := reSHA256.FindStringSubmatch(fileHTML); len(m) >= 2 {
			shaHex = strings.ToLower(m[1])
		}

		sizeMB := 0.0
		if m := reSizeMB.FindStringSubmatch(fileHTML); len(m) >= 2 {
			if parsed, err := strconv.ParseFloat(m[1], 64); err == nil {
				sizeMB = parsed
			}
		}

		entries = append(entries, RawEntry{
			Make:    strings.TrimSpace(makeStr),
			Model:   strings.TrimSpace(modelStr),
			Variant: strings.TrimSpace(variantStr),
			Ext:     ext,
			URL:     rawURL,
			SHA256:  shaHex,
			SizeMB:  sizeMB,
		})
	}
	return entries
}

func selectRawCandidates(entries []RawEntry, opts rawSelectOptions) map[string]RawEntry {
	byExt := make(map[string][]RawEntry)
	for _, e := range entries {
		byExt[e.Ext] = append(byExt[e.Ext], e)
	}

	out := make(map[string]RawEntry)
	for _, ext := range rawTargetExtensions {
		pool := byExt[ext]
		if len(pool) == 0 {
			continue
		}
		if picked, ok := pickBestRaw(ext, pool, opts.MaxSizeMB); ok {
			out[ext] = picked
		}
	}
	return out
}

func pickBestRaw(ext string, pool []RawEntry, maxSizeMB float64) (RawEntry, bool) {
	sortBySuitability := func(candidates []RawEntry) {
		sort.SliceStable(candidates, func(i, j int) bool {
			a, b := candidates[i], candidates[j]
			aPref := isPreferredCamera(ext, a)
			bPref := isPreferredCamera(ext, b)
			if aPref != bPref {
				return aPref
			}
			aSz := effectiveSize(a.SizeMB)
			bSz := effectiveSize(b.SizeMB)
			if aSz != bSz {
				return aSz < bSz
			}
			return a.URL < b.URL
		})
	}

	var withinCap []RawEntry
	for _, e := range pool {
		if maxSizeMB <= 0 || (e.SizeMB > 0 && e.SizeMB <= maxSizeMB) {
			withinCap = append(withinCap, e)
		}
	}

	if len(withinCap) > 0 {
		sortBySuitability(withinCap)
		// If a preferred model fits within the cap, pick it even if larger than a scanner sample.
		for _, c := range withinCap {
			if isPreferredCamera(ext, c) {
				return c, true
			}
		}
		return withinCap[0], true
	}

	// Fallback if all files exceed maxSizeMB: pick smallest overall.
	copied := append([]RawEntry(nil), pool...)
	sortBySuitability(copied)
	return copied[0], true
}

func isPreferredCamera(ext string, e RawEntry) bool {
	label := strings.ToUpper(e.Make + " " + e.Model + " " + e.Variant)
	if strings.Contains(label, "COOLSCAN") || strings.Contains(label, "CHDK") {
		return false
	}

	switch ext {
	case ".cr3":
		return containsAny(label, "EOS R5", "EOS R6", "EOS R7", "EOS R8", "EOS R", "EOS RP", "EOS M")
	case ".raf":
		return containsAny(label, "X-T", "X-H", "X-PRO", "X100", "X-S", "X-E", "GFX")
	case ".arw":
		return containsAny(label, "ILCE-7", "ILCE-6", "ILCE-9", "ILCE-1")
	case ".nef":
		return containsAny(label, "Z 6", "Z 7", "Z 8", "Z 9", "Z 5", "Z6", "Z7", "Z8", "Z9", "Z5", "D850", "D780", "D750", "D500", "D610")
	case ".dng":
		return containsAny(label, "LEICA", "APPLE", "RICOH", "PENTAX", "SIGMA", "HASSELBLAD", "GOOGLE", "ADOBE")
	case ".cr2":
		return containsAny(label, "EOS 5D", "EOS 6D", "EOS 7D", "EOS 80D", "EOS 90D", "EOS 70D")
	default:
		return false
	}
}

func buildRawJPEGPairs(
	ctx context.Context,
	dir string,
	downloadedByExt map[string]string,
	state *RunState,
) []SampleItem {
	priority := []string{".arw", ".cr3", ".nef", ".raf", ".dng", ".cr2"}
	var sources []string
	for _, ext := range priority {
		if p, ok := downloadedByExt[ext]; ok {
			sources = append(sources, p)
		}
		if len(sources) == 2 {
			break
		}
	}
	if len(sources) == 0 {
		return nil
	}

	var items []SampleItem
	for idx, srcRaw := range sources {
		ext := strings.ToUpper(filepath.Ext(srcRaw))
		base := fmt.Sprintf("PAIR_%02d_%s", idx+1, strings.TrimPrefix(ext, "."))
		pairRawPath := filepath.Join(dir, base+ext)
		pairJPGPath := filepath.Join(dir, base+".JPG")
		relRaw := filepath.ToSlash(filepath.Join("02-raw-and-pairs", base+ext))
		relJPG := filepath.ToSlash(filepath.Join("02-raw-and-pairs", base+".JPG"))
		_, srcSHA, _ := statAndSHA256(srcRaw)

		rawItem := copySampleFile("raw", relRaw, srcRaw, pairRawPath, specHash("pair-raw", filepath.Base(srcRaw), srcSHA), state)
		rawItem.Title = fmt.Sprintf("RAW+JPG Pair #%d (%s)", idx+1, strings.TrimPrefix(ext, "."))
		rawItem.Purpose = "Verify same-basename RAW + JPEG 1:1 independent indexing"
		items = append(items, rawItem)

		jpgItem := createPairJPEG(ctx, "raw", relJPG, pairRawPath, pairJPGPath, specHash("pair-jpg", synthRecipeVersion, filepath.Base(srcRaw), srcSHA), state)
		jpgItem.Title = fmt.Sprintf("RAW+JPG Pair #%d (JPEG)", idx+1)
		jpgItem.Purpose = "Verify same-basename RAW + JPEG 1:1 independent indexing"
		items = append(items, jpgItem)
	}
	return items
}

func createPairJPEG(
	ctx context.Context,
	category string,
	relPath string,
	srcRaw string,
	dstJPG string,
	specH string,
	state *RunState,
) SampleItem {
	if skipped, ok := state.ShouldSkipSynth(relPath, dstJPG, specH, false); ok {
		skipped.Category = category
		skipped.Source = filepath.Base(srcRaw)
		return skipped
	}

	existedBefore := FileExistsOnDisk(dstJPG)

	if HasSips() {
		if err := ConvertWithSips(ctx, srcRaw, dstJPG, "jpeg"); err == nil {
			if info, sha, sumErr := statAndSHA256(dstJPG); sumErr == nil {
				return SampleItem{
					Category: category,
					Path:     relPath,
					Source:   "sips:" + filepath.Base(srcRaw),
					SpecHash: specH,
					Status:   ActionStatus(existedBefore, "created"),
					Size:     info,
					SHA256:   sha,
				}
			}
		}
	}

	// Non-macOS fallback: synthesize a matching labeled JPEG pair so 1:1 pairing still tests cleanly.
	pairLabel := LabelSpec{
		Badge: "RAW+JPG PAIR",
		Title: filepath.Base(srcRaw),
		Lines: []string{"1600x1066 | 1:1 INDEX PAIR", "MATCHING BASENAME JPEG"},
	}
	jpegBytes, err := encodeSolidGradientJPEG(1600, 1066, 0x22, 0x44, 0x66, ExifData{
		Make:             "Folio Pair",
		Model:            filepath.Base(srcRaw),
		DateTimeOriginal: "2026:11:08 14:30:05",
		Orientation:      1,
	}, nil, &pairLabel)
	if err != nil {
		return SampleItem{
			Category: category,
			Path:     relPath,
			Source:   filepath.Base(srcRaw),
			SpecHash: specH,
			Status:   "failed",
			Error:    err.Error(),
		}
	}
	size, sha, err := writeBytesIdempotent(dstJPG, jpegBytes, true)
	if err != nil {
		return SampleItem{
			Category: category,
			Path:     relPath,
			Source:   filepath.Base(srcRaw),
			SpecHash: specH,
			Status:   "failed",
			Error:    err.Error(),
		}
	}
	return SampleItem{
		Category: category,
		Path:     relPath,
		Source:   "synth:" + filepath.Base(srcRaw),
		SpecHash: specH,
		Status:   ActionStatus(existedBefore, "created"),
		Size:     size,
		SHA256:   sha,
	}
}

func copySampleFile(category, relPath, srcPath, dstPath, specH string, state *RunState) SampleItem {
	if skipped, ok := state.ShouldSkipSynth(relPath, dstPath, specH, false); ok {
		skipped.Category = category
		skipped.Source = filepath.Base(srcPath)
		return skipped
	}

	existedBefore := FileExistsOnDisk(dstPath)

	src, err := os.Open(srcPath) // #nosec G304 -- local generated sample path.
	if err != nil {
		return SampleItem{Category: category, Path: relPath, Source: filepath.Base(srcPath), SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	defer func() {
		_ = src.Close()
	}()

	tmp, err := os.CreateTemp(filepath.Dir(dstPath), ".tmp-copy-*")
	if err != nil {
		return SampleItem{Category: category, Path: relPath, Source: filepath.Base(srcPath), SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()

	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(tmp, h), src)
	if err != nil {
		_ = tmp.Close()
		return SampleItem{Category: category, Path: relPath, Source: filepath.Base(srcPath), SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		return SampleItem{Category: category, Path: relPath, Source: filepath.Base(srcPath), SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return SampleItem{Category: category, Path: relPath, Source: filepath.Base(srcPath), SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	if err := tmp.Close(); err != nil {
		return SampleItem{Category: category, Path: relPath, Source: filepath.Base(srcPath), SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	if err := os.Rename(tmpName, dstPath); err != nil {
		return SampleItem{Category: category, Path: relPath, Source: filepath.Base(srcPath), SpecHash: specH, Status: "failed", Error: err.Error()}
	}
	cleanup = false

	return SampleItem{
		Category: category,
		Path:     relPath,
		Source:   filepath.Base(srcPath),
		SpecHash: specH,
		Status:   ActionStatus(existedBefore, "created"),
		Size:     n,
		SHA256:   hex.EncodeToString(h.Sum(nil)),
	}
}

func buildRawFilename(e RawEntry) string {
	extNoDot := strings.TrimPrefix(e.Ext, ".")
	parts := []string{
		"raw",
		extNoDot,
		sanitizeASCII(e.Make),
		sanitizeASCII(e.Model),
	}
	var nonEmpty []string
	for _, p := range parts {
		if p != "" {
			nonEmpty = append(nonEmpty, p)
		}
	}
	return strings.Join(nonEmpty, "_") + strings.ToUpper(e.Ext)
}

func sanitizeASCII(s string) string {
	var b strings.Builder
	prevUnderscore := false
	for _, r := range s {
		switch {
		case unicode.IsLetter(r) && r <= unicode.MaxASCII:
			b.WriteRune(unicode.ToLower(r))
			prevUnderscore = false
		case unicode.IsDigit(r) && r <= unicode.MaxASCII:
			b.WriteRune(r)
			prevUnderscore = false
		default:
			if !prevUnderscore && b.Len() > 0 {
				b.WriteByte('_')
				prevUnderscore = true
			}
		}
	}
	return strings.Trim(b.String(), "_")
}

func encodeURLSpaces(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return strings.ReplaceAll(raw, " ", "%20")
	}
	return u.String()
}

func isTargetRawExt(ext string) bool {
	for _, target := range rawTargetExtensions {
		if ext == target {
			return true
		}
	}
	return false
}

func effectiveSize(mb float64) float64 {
	if mb <= 0 {
		return 1e9
	}
	return mb
}

func containsAny(s string, subs ...string) bool {
	for _, sub := range subs {
		if strings.Contains(s, sub) {
			return true
		}
	}
	return false
}

func anyToString(v any) string {
	if v == nil {
		return ""
	}
	if s, ok := v.(string); ok {
		return s
	}
	return fmt.Sprint(v)
}

func statAndSHA256(path string) (int64, string, error) {
	info, err := os.Stat(path)
	if err != nil {
		return 0, "", err
	}
	if info.IsDir() {
		return 0, "", errors.New("path is directory")
	}
	f, err := os.Open(path) // #nosec G304 -- local sample path.
	if err != nil {
		return 0, "", err
	}
	defer func() {
		_ = f.Close()
	}()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return 0, "", err
	}
	return info.Size(), hex.EncodeToString(h.Sum(nil)), nil
}
