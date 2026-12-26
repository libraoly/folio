package export

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"

	"golang.org/x/image/font/sfnt"
)

type discoveredFontEntry struct {
	meta      SystemFont
	path      string
	faceIndex int
	rank      int
	dirOrder  int
}

const (
	maxInMemoryFontBytes = 8 << 20
	maxCachedSysFonts    = 16
)

var (
	defaultDestOnce sync.Once
	defaultDestDir  string

	sysFontsOnce   sync.Once
	sysFontsList   []SystemFont
	sysFontsByID   map[string]discoveredFontEntry
	sysFontCacheMu sync.Mutex
	sysColCache    = make(map[string]*sfnt.Collection)
	sysColOrder    []string
	sysFaceCache   = make(map[string]*sfnt.Font)
	sysFaceOrder   []string
)

// DefaultDestinationDir returns the user's Downloads directory when available,
// falling back to the home directory or empty string if neither exists.
func DefaultDestinationDir() string {
	defaultDestOnce.Do(func() {
		home, err := os.UserHomeDir()
		if err != nil || strings.TrimSpace(home) == "" {
			return
		}
		downloads := filepath.Join(home, "Downloads")
		if info, statErr := os.Stat(downloads); statErr == nil && info.IsDir() {
			defaultDestDir = downloads
			return
		}
		if info, statErr := os.Stat(home); statErr == nil && info.IsDir() {
			defaultDestDir = home
		}
	})
	return defaultDestDir
}

func builtinSystemFonts() []SystemFont {
	return []SystemFont{
		{ID: string(WatermarkFontSans), Family: "Default Sans", Style: "Medium", Label: "Default Sans", Builtin: true},
		{ID: string(WatermarkFontMono), Family: "Default Mono", Style: "Regular", Label: "Default Mono", Builtin: true},
		{ID: string(WatermarkFontItalic), Family: "Default Italic", Style: "Italic", Label: "Default Italic", Builtin: true},
	}
}

func systemFontDirs() []string {
	home, _ := os.UserHomeDir()
	switch runtime.GOOS {
	case "darwin":
		var dirs []string
		if home != "" {
			dirs = append(dirs, filepath.Join(home, "Library", "Fonts"))
		}
		dirs = append(dirs,
			"/Library/Fonts",
			"/System/Library/Fonts",
			"/System/Library/Fonts/Supplemental",
		)
		return dirs
	case "windows":
		var dirs []string
		if localAppData := os.Getenv("LOCALAPPDATA"); localAppData != "" {
			dirs = append(dirs, filepath.Join(localAppData, "Microsoft", "Windows", "Fonts"))
		}
		winDir := os.Getenv("WINDIR")
		if winDir == "" {
			winDir = `C:\Windows`
		}
		dirs = append(dirs, filepath.Join(winDir, "Fonts"))
		return dirs
	default:
		var dirs []string
		if home != "" {
			dirs = append(dirs,
				filepath.Join(home, ".local", "share", "fonts"),
				filepath.Join(home, ".fonts"),
			)
		}
		dirs = append(dirs,
			"/usr/local/share/fonts",
			"/usr/share/fonts",
		)
		return dirs
	}
}

func scanSystemFonts() ([]SystemFont, map[string]discoveredFontEntry) {
	builtins := builtinSystemFonts()
	byFamily := make(map[string]discoveredFontEntry, 128)
	var buf sfnt.Buffer

	for dirOrder, root := range systemFontDirs() {
		info, err := os.Stat(root)
		if err != nil || !info.IsDir() {
			continue
		}
		_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				//nolint:nilerr // Skip unreadable system font entries without aborting the font scan.
				return nil
			}
			if d.Type()&fs.ModeSymlink != 0 {
				if d.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if d.IsDir() {
				rel, relErr := filepath.Rel(root, path)
				if relErr == nil && rel != "." && strings.Count(rel, string(filepath.Separator)) >= 3 {
					return filepath.SkipDir
				}
				return nil
			}
			if !isSupportedFontExt(path) {
				return nil
			}
			scanFontFile(path, dirOrder, &buf, byFamily)
			return nil
		})
	}

	entries := make([]discoveredFontEntry, 0, len(byFamily))
	for _, entry := range byFamily {
		entries = append(entries, entry)
	}
	sort.Slice(entries, func(i, j int) bool {
		li := strings.ToLower(entries[i].meta.Family)
		lj := strings.ToLower(entries[j].meta.Family)
		if li != lj {
			return li < lj
		}
		return entries[i].meta.Family < entries[j].meta.Family
	})

	byID := make(map[string]discoveredFontEntry, len(entries))
	list := make([]SystemFont, 0, len(builtins)+len(entries))
	list = append(list, builtins...)
	for _, entry := range entries {
		byID[entry.meta.ID] = entry
		list = append(list, entry.meta)
	}
	return list, byID
}

func ensureSystemFontsScanned() {
	sysFontsOnce.Do(func() {
		sysFontsList, sysFontsByID = scanSystemFonts()
	})
}

func isSupportedFontExt(path string) bool {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".ttf", ".otf", ".ttc", ".otc":
		return true
	default:
		return false
	}
}

func scanFontFile(path string, dirOrder int, buf *sfnt.Buffer, byFamily map[string]discoveredFontEntry) {
	col, release, err := parseFontCollectionFile(path)
	if err != nil {
		return
	}
	defer release()

	numFaces := col.NumFonts()
	for idx := range numFaces {
		face, faceErr := col.Font(idx)
		if faceErr != nil || face == nil {
			continue
		}
		family := readFontName(face, buf, sfnt.NameIDTypographicFamily, sfnt.NameIDFamily)
		if family == "" || strings.HasPrefix(family, ".") || strings.HasPrefix(family, "#") {
			continue
		}
		style := readFontName(face, buf, sfnt.NameIDTypographicSubfamily, sfnt.NameIDSubfamily)
		rank := rankFontStyle(style)
		familyKey := strings.ToLower(family)

		if existing, exists := byFamily[familyKey]; exists {
			if rank < existing.rank || (rank == existing.rank && dirOrder >= existing.dirOrder) {
				continue
			}
		}
		if !hasRenderableVectorGlyph(face, buf) {
			continue
		}

		id := makeSystemFontID(path, idx)
		byFamily[familyKey] = discoveredFontEntry{
			meta: SystemFont{
				ID:        id,
				Family:    family,
				Style:     style,
				Label:     family,
				CSSFamily: family,
				Builtin:   false,
			},
			path:      path,
			faceIndex: idx,
			rank:      rank,
			dirOrder:  dirOrder,
		}
	}
}

func readFontName(face *sfnt.Font, buf *sfnt.Buffer, primary, fallback sfnt.NameID) string {
	if s, err := face.Name(buf, primary); err == nil {
		if trimmed := strings.TrimSpace(s); trimmed != "" {
			return trimmed
		}
	}
	if s, err := face.Name(buf, fallback); err == nil {
		return strings.TrimSpace(s)
	}
	return ""
}

func hasRenderableVectorGlyph(face *sfnt.Font, buf *sfnt.Buffer) bool {
	for _, ch := range []rune{'A', 'a', '0', '中', 'あ', '가'} {
		idx, err := face.GlyphIndex(buf, ch)
		if err != nil || idx == 0 {
			continue
		}
		segs, loadErr := face.LoadGlyph(buf, idx, 16*64, nil)
		if loadErr == nil && len(segs) > 0 {
			return true
		}
	}
	return false
}

func rankFontStyle(style string) int {
	s := strings.ToLower(strings.TrimSpace(style))
	switch s {
	case "", "regular", "normal", "roman", "plain":
		return 100
	case "medium":
		return 90
	case "book", "text":
		return 85
	case "light", "semibold", "demibold", "semi bold", "demi bold":
		return 70
	case "bold":
		return 60
	case "italic", "oblique":
		return 40
	}
	for _, demote := range []string{"condensed", "narrow", "thin", "ultralight", "extra light", "black", "heavy", "compressed"} {
		if strings.Contains(s, demote) {
			return 20
		}
	}
	return 50
}

func makeSystemFontID(path string, faceIndex int) string {
	sum := sha256.Sum256([]byte(path + "#" + strconv.Itoa(faceIndex)))
	return "sys:" + hex.EncodeToString(sum[:8])
}

// ListSystemFonts returns builtin watermark fonts followed by discovered OS system fonts.
func ListSystemFonts() []SystemFont {
	ensureSystemFontsScanned()
	return slices.Clone(sysFontsList)
}

// ScanSystemFonts performs an uncached OS system font discovery pass.
func ScanSystemFonts() []SystemFont {
	list, _ := scanSystemFonts()
	return list
}

// IsWellFormedWatermarkFontID reports whether id matches a builtin font or
// a syntactically valid system font ID ("sys:<16 hex chars>") without scanning OS font dirs.
func IsWellFormedWatermarkFontID(id WatermarkFont) bool {
	trimmed := strings.TrimSpace(string(id))
	switch strings.ToLower(trimmed) {
	case "", string(WatermarkFontSans), string(WatermarkFontMono), string(WatermarkFontItalic):
		return true
	}
	hexPart, ok := strings.CutPrefix(trimmed, "sys:")
	if !ok || len(hexPart) != 16 {
		return false
	}
	for i := range len(hexPart) {
		c := hexPart[i]
		isHex := (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')
		if !isHex {
			return false
		}
	}
	return true
}

// IsValidWatermarkFont reports whether id identifies a builtin or discovered system font.
func IsValidWatermarkFont(id WatermarkFont) bool {
	trimmed := strings.TrimSpace(string(id))
	switch strings.ToLower(trimmed) {
	case "", string(WatermarkFontSans), string(WatermarkFontMono), string(WatermarkFontItalic):
		return true
	}
	ensureSystemFontsScanned()
	_, ok := sysFontsByID[trimmed]
	return ok
}

// ResolveWatermarkFont resolves a builtin or discovered system font ID into a parsed *sfnt.Font.
func ResolveWatermarkFont(id WatermarkFont) (*sfnt.Font, bool) {
	trimmed := strings.TrimSpace(string(id))
	fonts := loadEmbeddedFonts()
	switch strings.ToLower(trimmed) {
	case "", string(WatermarkFontSans):
		return fonts.medium, true
	case string(WatermarkFontMono):
		return fonts.mono, true
	case string(WatermarkFontItalic):
		return fonts.italic, true
	}

	ensureSystemFontsScanned()
	entry, ok := sysFontsByID[trimmed]
	if !ok {
		return nil, false
	}

	sysFontCacheMu.Lock()
	defer sysFontCacheMu.Unlock()

	if cached, hit := sysFaceCache[trimmed]; hit && cached != nil {
		return cached, true
	}

	col := sysColCache[entry.path]
	if col == nil {
		info, statErr := os.Stat(entry.path)
		if statErr != nil {
			return nil, false
		}
		var parsedCol *sfnt.Collection
		if info.Size() > 0 && info.Size() <= maxInMemoryFontBytes {
			data, readErr := os.ReadFile(entry.path) // #nosec G304 -- path from scanned system font allowlist.
			if readErr != nil {
				return nil, false
			}
			var parseErr error
			parsedCol, parseErr = sfnt.ParseCollectionReaderAt(bytes.NewReader(data))
			if parseErr != nil {
				return nil, false
			}
		} else {
			f, err := os.Open(entry.path) // #nosec G304 -- path from scanned system font allowlist.
			if err != nil {
				return nil, false
			}
			var parseErr error
			parsedCol, parseErr = sfnt.ParseCollectionReaderAt(f)
			if parseErr != nil {
				_ = f.Close()
				return nil, false
			}
		}
		col = parsedCol
		if len(sysColOrder) >= maxCachedSysFonts {
			evict := sysColOrder[0]
			sysColOrder = sysColOrder[1:]
			delete(sysColCache, evict)
		}
		sysColOrder = append(sysColOrder, entry.path)
		sysColCache[entry.path] = col
	}

	face, err := col.Font(entry.faceIndex)
	if err != nil || face == nil {
		return nil, false
	}
	if len(sysFaceOrder) >= maxCachedSysFonts {
		evict := sysFaceOrder[0]
		sysFaceOrder = sysFaceOrder[1:]
		delete(sysFaceCache, evict)
	}
	sysFaceOrder = append(sysFaceOrder, trimmed)
	sysFaceCache[trimmed] = face
	return face, true
}
