package export

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"folio/internal/media"
)

const (
	defaultFilenameTemplate = "{name}"
	maxTemplateRunes        = 200
	maxStemRunes            = 200
	emptyTokenMarker        = "\x00"
)

var validTemplateTokens = map[string]struct{}{
	"name":       {},
	"seq":        {},
	"seq2":       {},
	"seq3":       {},
	"seq4":       {},
	"date":       {},
	"year":       {},
	"month":      {},
	"day":        {},
	"title":      {},
	"collection": {},
	"format":     {},
}

var windowsReservedNames = map[string]struct{}{
	"CON": {}, "PRN": {}, "AUX": {}, "NUL": {},
	"COM1": {}, "COM2": {}, "COM3": {}, "COM4": {}, "COM5": {}, "COM6": {}, "COM7": {}, "COM8": {}, "COM9": {},
	"LPT1": {}, "LPT2": {}, "LPT3": {}, "LPT4": {}, "LPT5": {}, "LPT6": {}, "LPT7": {}, "LPT8": {}, "LPT9": {},
}

// ValidateTemplate checks that tmpl has balanced braces, known token names, and
// a safe length. An empty template is accepted and falls back to "{name}".
func ValidateTemplate(tmpl string) error {
	trimmed := strings.TrimSpace(tmpl)
	if trimmed == "" {
		return nil
	}
	if utf8.RuneCountInString(trimmed) > maxTemplateRunes {
		return fmt.Errorf("%w: template exceeds %d characters", ErrInvalidTemplate, maxTemplateRunes)
	}
	for i := 0; i < len(trimmed); {
		switch trimmed[i] {
		case '{':
			end := strings.IndexByte(trimmed[i+1:], '}')
			if end < 0 {
				return fmt.Errorf("%w: unclosed '{'", ErrInvalidTemplate)
			}
			tokenRaw := trimmed[i+1 : i+1+end]
			if strings.ContainsRune(tokenRaw, '{') {
				return fmt.Errorf("%w: nested '{'", ErrInvalidTemplate)
			}
			token := strings.ToLower(strings.TrimSpace(tokenRaw))
			if _, ok := validTemplateTokens[token]; !ok {
				return fmt.Errorf("%w: unknown token {%s}", ErrInvalidTemplate, tokenRaw)
			}
			i += end + 2
		case '}':
			return fmt.Errorf("%w: unmatched '}'", ErrInvalidTemplate)
		default:
			i++
		}
	}
	return nil
}

// RenderFilename evaluates tmpl against item and format, sanitizing illegal
// characters and appending the canonical format extension.
func RenderFilename(tmpl string, item Item, format media.Format) (string, error) {
	if err := ValidateTemplate(tmpl); err != nil {
		return "", err
	}
	effective := strings.TrimSpace(tmpl)
	if effective == "" {
		effective = defaultFilenameTemplate
	}

	seqWidth := max(3, len(strconv.Itoa(max(1, item.Total))))
	seq := max(1, item.Index)
	origStem := trimExtension(filepath.Base(strings.TrimSpace(item.Filename)))

	var b strings.Builder
	for i := 0; i < len(effective); {
		if effective[i] != '{' {
			b.WriteByte(effective[i])
			i++
			continue
		}
		end := strings.IndexByte(effective[i+1:], '}')
		token := strings.ToLower(strings.TrimSpace(effective[i+1 : i+1+end]))
		val := resolveTemplateToken(token, item, origStem, seq, seqWidth, format)
		if val == "" {
			b.WriteString(emptyTokenMarker)
		} else {
			b.WriteString(val)
		}
		i += end + 2
	}

	stem := collapseEmptyTokenSeparators(b.String())
	stem = sanitizeFilenameStem(stem)
	if stem == "" {
		stem = "photo_" + formatSeq(seq, seqWidth)
	}
	return stem + media.FileExtension(format), nil
}

func resolveTemplateToken(token string, item Item, origStem string, seq, seqWidth int, format media.Format) string {
	switch token {
	case "name":
		return origStem
	case "seq":
		return formatSeq(seq, seqWidth)
	case "seq2":
		return formatSeq(seq, 2)
	case "seq3":
		return formatSeq(seq, 3)
	case "seq4":
		return formatSeq(seq, 4)
	case "date":
		if item.CapturedAt == nil {
			return ""
		}
		return item.CapturedAt.In(item.CapturedAt.Location()).Format("20060102")
	case "year":
		if item.CapturedAt == nil {
			return ""
		}
		return item.CapturedAt.In(item.CapturedAt.Location()).Format("2006")
	case "month":
		if item.CapturedAt == nil {
			return ""
		}
		return item.CapturedAt.In(item.CapturedAt.Location()).Format("01")
	case "day":
		if item.CapturedAt == nil {
			return ""
		}
		return item.CapturedAt.In(item.CapturedAt.Location()).Format("02")
	case "title":
		return strings.TrimSpace(item.Title)
	case "collection":
		return strings.TrimSpace(item.CollectionTitle)
	case "format":
		return strings.TrimPrefix(media.FileExtension(format), ".")
	default:
		return ""
	}
}

func formatSeq(seq, width int) string {
	return fmt.Sprintf("%0*d", width, seq)
}

func trimExtension(name string) string {
	if name == "" || name == "." || name == ".." {
		return ""
	}
	ext := filepath.Ext(name)
	if ext == "" || ext == name {
		return name
	}
	return strings.TrimSuffix(name, ext)
}

func collapseEmptyTokenSeparators(raw string) string {
	if !strings.Contains(raw, emptyTokenMarker) {
		return raw
	}
	var out strings.Builder
	out.Grow(len(raw))
	for i := 0; i < len(raw); {
		if raw[i] != emptyTokenMarker[0] {
			out.WriteByte(raw[i])
			i++
			continue
		}
		for i < len(raw) && raw[i] == emptyTokenMarker[0] {
			i++
		}
		// Drop a trailing separator immediately preceding the empty token, or a
		// single separator immediately following it when at the start/duplicate boundary.
		cur := out.String()
		if len(cur) > 0 && isTokenSeparator(cur[len(cur)-1]) {
			// If both sides had separators, keep one separator unless at the very start.
			if i < len(raw) && isTokenSeparator(raw[i]) {
				if len(cur) == 1 {
					// Leading separator before empty token: drop both.
					out.Reset()
				}
				i++
			} else {
				// Empty token at end or before non-separator: drop preceding separator.
				out.Reset()
				out.WriteString(cur[:len(cur)-1])
			}
			continue
		}
		if len(cur) == 0 && i < len(raw) && isTokenSeparator(raw[i]) {
			i++
		}
	}
	return out.String()
}

func isTokenSeparator(b byte) bool {
	return b == '_' || b == '-' || b == ' '
}

func sanitizeFilenameStem(raw string) string {
	var b strings.Builder
	b.Grow(len(raw))
	for _, r := range raw {
		switch {
		case r == 0 || r < 0x20 || r == 0x7f:
			continue
		case r == '/' || r == '\\' || r == ':' || r == '*' || r == '?' || r == '"' || r == '<' || r == '>' || r == '|':
			b.WriteByte('_')
		case unicode.IsControl(r):
			continue
		default:
			b.WriteRune(r)
		}
	}

	cleaned := strings.Trim(b.String(), " ._-\t")
	if cleaned == "" || cleaned == "." || cleaned == ".." {
		return ""
	}

	if _, reserved := windowsReservedNames[strings.ToUpper(cleaned)]; reserved {
		cleaned = "_" + cleaned
	}

	return truncateRunes(cleaned, maxStemRunes)
}

func truncateRunes(s string, maxRunes int) string {
	if maxRunes <= 0 {
		return ""
	}
	if utf8.RuneCountInString(s) <= maxRunes {
		return s
	}
	count := 0
	for idx := range s {
		if count == maxRunes {
			return strings.TrimRight(s[:idx], " ._-")
		}
		count++
	}
	return s
}

// ReadDirExistingLowerNames reads entries inside dir into a lowercase name set
// for fast batch collision preflighting. Returns nil if dir cannot be read.
func ReadDirExistingLowerNames(dir string) map[string]struct{} {
	f, err := os.Open(dir) // #nosec G304 -- caller validates destination directory.
	if err != nil {
		return nil
	}
	entries, readErr := f.ReadDir(-1)
	if closeErr := f.Close(); closeErr != nil && readErr == nil {
		readErr = closeErr
	}
	if readErr != nil {
		return nil
	}
	existing := make(map[string]struct{}, len(entries))
	for _, entry := range entries {
		existing[strings.ToLower(entry.Name())] = struct{}{}
	}
	return existing
}

// ResolveOutputPath chooses the final file path inside destDir according to
// claimed batch names and policy, guaranteeing no path escapes destDir and no
// two items in the same batch collide (case-insensitively).
func ResolveOutputPath(
	destDir string,
	filename string,
	claimed map[string]struct{},
	policy CollisionPolicy,
) (dstPath string, skip bool, err error) {
	return ResolveOutputPathWithExisting(destDir, filename, claimed, nil, policy)
}

// ResolveOutputPathWithExisting behaves like ResolveOutputPath while using an optional
// pre-read set of lowercase filenames in destDir to skip redundant Lstat syscalls.
func ResolveOutputPathWithExisting(
	destDir string,
	filename string,
	claimed map[string]struct{},
	existingLower map[string]struct{},
	policy CollisionPolicy,
) (dstPath string, skip bool, err error) {
	cleanDest := filepath.Clean(destDir)
	if !filepath.IsAbs(cleanDest) {
		return "", false, fmt.Errorf("%w: destination must be an absolute path", ErrInvalidDestination)
	}

	base := filepath.Base(strings.TrimSpace(filename))
	if base == "" || base == "." || base == ".." || strings.ContainsAny(base, `/\`) {
		return "", false, fmt.Errorf("%w: invalid resolved filename %q", ErrInvalidTemplate, filename)
	}

	ext := filepath.Ext(base)
	stem := strings.TrimSuffix(base, ext)

	candidateFor := func(suffix int) (string, string, error) {
		name := base
		if suffix > 0 {
			name = stem + "-" + strconv.Itoa(suffix) + ext
		}
		candidate := filepath.Join(cleanDest, name)
		if filepath.Dir(candidate) != cleanDest {
			return "", "", fmt.Errorf("%w: output escapes destination directory", ErrInvalidDestination)
		}
		return candidate, strings.ToLower(name), nil
	}

	pathExistsOnDisk := func(p, low string) (bool, error) {
		if existingLower != nil {
			if _, ok := existingLower[low]; !ok {
				return false, nil
			}
		}
		_, statErr := os.Lstat(p)
		if statErr == nil {
			return true, nil
		}
		if errors.Is(statErr, os.ErrNotExist) {
			return false, nil
		}
		return false, statErr
	}

	candidate, lowerName, err := candidateFor(0)
	if err != nil {
		return "", false, err
	}

	if claimed != nil {
		if _, inBatch := claimed[lowerName]; inBatch {
			// Within a single batch, never overwrite or silently drop a sibling item;
			// skip only under skip policy, otherwise disambiguate with a suffix.
			if policy == CollisionSkip {
				return "", true, nil
			}
			for n := 1; ; n++ {
				cand, low, candErr := candidateFor(n)
				if candErr != nil {
					return "", false, candErr
				}
				if _, used := claimed[low]; used {
					continue
				}
				if policy == CollisionSuffix {
					exists, statErr := pathExistsOnDisk(cand, low)
					if statErr != nil {
						return "", false, statErr
					}
					if exists {
						continue
					}
				}
				claimed[low] = struct{}{}
				return cand, false, nil
			}
		}
	}

	switch policy {
	case CollisionOverwrite:
		if claimed != nil {
			claimed[lowerName] = struct{}{}
		}
		return candidate, false, nil
	case CollisionSkip:
		exists, statErr := pathExistsOnDisk(candidate, lowerName)
		if statErr != nil {
			return "", false, statErr
		}
		if exists {
			return "", true, nil
		}
		if claimed != nil {
			claimed[lowerName] = struct{}{}
		}
		return candidate, false, nil
	default:
		for n := 0; ; n++ {
			cand, low, candErr := candidateFor(n)
			if candErr != nil {
				return "", false, candErr
			}
			if claimed != nil {
				if _, used := claimed[low]; used {
					continue
				}
			}
			exists, statErr := pathExistsOnDisk(cand, low)
			if statErr != nil {
				return "", false, statErr
			}
			if exists {
				continue
			}
			if claimed != nil {
				claimed[low] = struct{}{}
			}
			return cand, false, nil
		}
	}
}
