package desktop

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unicode"

	"folio/internal/export"
	"folio/internal/library"
)

type userFacingError struct {
	message string
	cause   error
}

func (e *userFacingError) Error() string { return e.message }
func (e *userFacingError) Unwrap() error { return e.cause }

// UserError maps an internal error to a sanitized user-facing error and logs unexpected failures.
func (rt *Runtime) UserError(op string, err error) error {
	if err == nil || errors.Is(err, context.Canceled) {
		return err
	}

	msg, isUnexpected := formatDesktopError(op, err)
	if rt != nil && rt.logger != nil {
		if isUnexpected {
			rt.logger.Error("desktop action failed", "op", op, "err", err)
		} else {
			rt.logger.Debug("desktop action rejected", "op", op, "err", err)
		}
	}

	return &userFacingError{
		message: msg,
		cause:   err,
	}
}

func formatDesktopError(op string, err error) (string, bool) {
	var overlapErr *library.OverlappingRootError
	if errors.As(err, &overlapErr) {
		candidateName := folderDisplayName(overlapErr.CandidatePath)
		existingName := strings.TrimSpace(overlapErr.ExistingLabel)
		if existingName == "" {
			existingName = folderDisplayName(overlapErr.ExistingPath)
		}
		switch overlapErr.Kind {
		case library.OverlapSame:
			return fmt.Sprintf("Folder already linked\n“%s” is already in this library.", existingName), false
		case library.OverlapContainsExisting:
			return fmt.Sprintf("Cannot add parent folder\n“%s” already includes linked folder “%s”.", candidateName, existingName), false
		case library.OverlapInsideExisting:
			return fmt.Sprintf("Folder already covered\n“%s” is inside linked folder “%s”.", candidateName, existingName), false
		}
	}
	if errors.Is(err, library.ErrOverlappingRoot) {
		return "Folder overlaps an existing folder\nChoose a folder that does not overlap any linked folder.", false
	}
	if errors.Is(err, library.ErrOutsideIndexedRoots) {
		if op == "batch relocate missing assets" {
			return "Folder outside linked folders\nChoose a folder inside one of this library’s linked folders.", false
		}
		return "File outside linked folders\nChoose a file inside one of this library’s linked folders.", false
	}
	if errors.Is(err, library.ErrAssetPathConflict) {
		return "Photo already indexed\nThat file is already tracked by another entry in this library.", false
	}
	if errors.Is(err, library.ErrNotDirectory) {
		return "Selected path is not a folder\nChoose a folder instead of a file.", false
	}
	if errors.Is(err, library.ErrNotFile) {
		return "Selected path is not a valid photo\nChoose a supported image file.", false
	}
	if errors.Is(err, library.ErrUnsupportedFormat) {
		return "Unsupported image format\nChoose a JPEG, PNG, HEIC, WebP, TIFF, or RAW file.", false
	}
	if errors.Is(err, library.ErrAssetNotMissing) {
		return "Photo is already online\nOnly missing photos can be relocated.", false
	}
	if errors.Is(err, library.ErrTagExists) {
		return "Tag already exists\nChoose a different tag name.", false
	}
	if errors.Is(err, library.ErrInvalidTagName) {
		return "Invalid tag name\nTag names must be between 1 and 64 characters.", false
	}
	if errors.Is(err, library.ErrTagNotFound) {
		return "Tag no longer exists\nRefresh the library and try again.", false
	}
	if errors.Is(err, library.ErrInvalidCollectionTitle) {
		return "Invalid collection title\nCollection titles must be between 1 and 120 characters.", false
	}
	if errors.Is(err, library.ErrInvalidCollectionDescription) {
		return "Collection description too long\nDescriptions must be at most 1000 characters.", false
	}
	if errors.Is(err, library.ErrCollectionNotFound) {
		return "Collection no longer exists\nRefresh the library and try again.", false
	}
	if errors.Is(err, library.ErrCoverAssetNotInCollection) {
		return "Invalid collection cover\nChoose a photo that belongs to this collection.", false
	}
	if errors.Is(err, library.ErrInvalidExifValue) {
		detail := strings.TrimSpace(strings.TrimPrefix(err.Error(), library.ErrInvalidExifValue.Error()+":"))
		if detail == "" {
			return "Invalid EXIF value\nEnter a value within the supported range.", false
		}
		return "Invalid EXIF value\n" + ensureSentence(detail), false
	}
	if errors.Is(err, library.ErrAssetNotFound) {
		return "Photo no longer exists\nRefresh the view and try again.", false
	}
	if errors.Is(err, library.ErrRootUnavailable) {
		return "Folder is currently unavailable\nCheck that the drive is connected and try again.", false
	}
	if errors.Is(err, export.ErrUnsupportedFormat) {
		return "Unsupported export format\nChoose a supported output format and try again.", false
	}
	if errors.Is(err, export.ErrInvalidQuality) {
		return "Invalid export quality\nEnter a quality between 1 and 100.", false
	}
	if errors.Is(err, export.ErrInvalidScale) {
		return "Invalid export scale\nEnter a percentage between 10 and 100.", false
	}
	if errors.Is(err, export.ErrInvalidTemplate) {
		return "Invalid filename template\nCheck template braces and supported tokens, then try again.", false
	}
	if errors.Is(err, export.ErrInvalidDestination) {
		return "Invalid export folder\nChoose an existing local folder as the export destination.", false
	}
	if errors.Is(err, export.ErrDestinationNotWritable) {
		return "Cannot write to export folder\nChoose a writable folder or check folder permissions.", false
	}
	if errors.Is(err, export.ErrNoExportableAssets) {
		return "No online photos to export\nOnly online photos on connected drives can be exported.", false
	}
	if errors.Is(err, export.ErrInvalidWatermark) {
		detail := strings.TrimSpace(strings.TrimPrefix(err.Error(), export.ErrInvalidWatermark.Error()+":"))
		if detail == "" {
			return "Invalid watermark settings\nCheck watermark size, margin, and opacity values.", false
		}
		return "Invalid watermark settings\n" + ensureSentence(detail), false
	}
	if errors.Is(err, export.ErrInvalidWatermarkLogo) {
		detail := strings.TrimSpace(strings.TrimPrefix(err.Error(), export.ErrInvalidWatermarkLogo.Error()+":"))
		if detail == "" {
			return "Invalid watermark logo\nChoose an existing PNG logo file under 20 MiB.", false
		}
		return "Invalid watermark logo\n" + ensureSentence(detail), false
	}
	if errors.Is(err, export.ErrInvalidFrame) {
		detail := strings.TrimSpace(strings.TrimPrefix(err.Error(), export.ErrInvalidFrame.Error()+":"))
		if detail == "" {
			return "Invalid EXIF frame settings\nChoose a built-in frame template and tone.", false
		}
		return "Invalid EXIF frame settings\n" + ensureSentence(detail), false
	}
	if errors.Is(err, library.ErrInvalidAppearance) {
		return "Invalid appearance\nChoose System, Paper Light, or Darkroom.", false
	}
	if errors.Is(err, library.ErrInvalidLibraryName) {
		return "Invalid library name\nLibrary names must be between 1 and 120 characters.", false
	}
	if errors.Is(err, library.ErrInvalidThumbCap) {
		return "Invalid cache limit\nChoose a supported thumbnail cache size limit.", false
	}
	if errors.Is(err, library.ErrInvalidWatermarkIdentity) {
		detail := strings.TrimSpace(strings.TrimPrefix(err.Error(), library.ErrInvalidWatermarkIdentity.Error()+":"))
		if detail == "" {
			return "Invalid watermark identity\nCheck signature text length and font settings.", false
		}
		return "Invalid watermark identity\n" + ensureSentence(detail), false
	}
	if errors.Is(err, library.ErrInvalidExportPreset) {
		detail := strings.TrimSpace(strings.TrimPrefix(err.Error(), library.ErrInvalidExportPreset.Error()+":"))
		if detail == "" {
			return "Invalid export preset\nCheck the preset name and export settings.", false
		}
		return "Invalid export preset\n" + ensureSentence(detail), false
	}
	if errors.Is(err, library.ErrPresetNotFound) {
		return "Export preset no longer exists\nRefresh settings and try again.", false
	}
	if errors.Is(err, library.ErrCannotRemoveActiveLibrary) {
		return "Cannot remove active library\nSwitch to another library before removing this one from the list.", false
	}
	if errors.Is(err, library.ErrLibraryNotRegistered) {
		return "Library not in list\nRefresh settings and try again.", false
	}
	if errors.Is(err, errNoActiveSession) {
		return "Library unavailable\nReopen the library and try again.", false
	}
	if errors.Is(err, os.ErrPermission) {
		return "Permission denied\nGrant Folio access to this folder in System Settings.", true
	}
	if errors.Is(err, os.ErrNotExist) {
		return "Folder or file not found\nCheck that the path still exists and is mounted.", true
	}

	lower := strings.ToLower(err.Error())
	if strings.Contains(lower, "database is locked") || strings.Contains(lower, "sqlite_busy") {
		return fmt.Sprintf("%s\nThe library database is busy. Try again in a moment.", fallbackErrorTitle(op)), true
	}

	return fmt.Sprintf("%s\nCheck folder permissions and disk access, then try again.", fallbackErrorTitle(op)), true
}

func fallbackErrorTitle(op string) string {
	switch op {
	case "add folder":
		return "Could not add folder"
	case "relocate folder":
		return "Could not relocate folder"
	case "remove folder":
		return "Could not remove folder"
	case "trigger scan":
		return "Could not start folder scan"
	case "prewarm thumbs":
		return "Could not start thumbnail pre-generation"
	case "cancel prewarm":
		return "Could not cancel thumbnail pre-generation"
	case "create library":
		return "Could not create library"
	case "switch library":
		return "Could not switch library"
	case "open library":
		return "Could not open library"
	case "purge cache":
		return "Could not clear thumbnail cache"
	case "list tags":
		return "Could not load tags"
	case "create tag":
		return "Could not create tag"
	case "rename tag":
		return "Could not rename tag"
	case "delete tag":
		return "Could not delete tag"
	case "get selection tags":
		return "Could not load selection tags"
	case "update tags", "restore tags":
		return "Could not update tags"
	case "list collections":
		return "Could not load collections"
	case "create collection":
		return "Could not create collection"
	case "update collection":
		return "Could not update collection"
	case "delete collection":
		return "Could not delete collection"
	case "set collection cover":
		return "Could not update collection cover"
	case "add to collection":
		return "Could not add photos to collection"
	case "remove from collection":
		return "Could not remove photos from collection"
	case "restore collection items":
		return "Could not restore photos to collection"
	case "reorder collection":
		return "Could not reorder collection"
	case "get selection collections":
		return "Could not load photo collections"
	case "get asset detail":
		return "Could not load photo details"
	case "update metadata":
		return "Could not save photo metadata"
	case "update EXIF":
		return "Could not save EXIF override"
	case "update triage", "restore triage":
		return "Could not update photo"
	case "relocate missing", "batch relocate missing assets":
		return "Could not relocate missing photos"
	case "purge missing":
		return "Could not remove missing entries"
	case "load library":
		return "Could not load library"
	case "query assets":
		return "Could not load photos"
	case "start export":
		return "Could not start export"
	case "cancel export":
		return "Could not cancel export"
	case "pick export folder":
		return "Could not choose export folder"
	case "open export folder":
		return "Could not open export folder"
	case "pick watermark logo":
		return "Could not choose PNG watermark logo"
	case "inspect watermark logo":
		return "Could not load PNG watermark logo"
	case "load export preview":
		return "Could not load export preview"
	case "check export conflicts":
		return "Could not check existing files"
	case "list system fonts":
		return "Could not load system fonts"
	case "load settings":
		return "Could not load settings"
	case "load storage stats":
		return "Could not measure thumbnail cache"
	case "update appearance":
		return "Could not update appearance"
	case "update watermark identity":
		return "Could not save watermark identity"
	case "save export preset":
		return "Could not save export preset"
	case "delete export preset":
		return "Could not delete export preset"
	case "update library settings":
		return "Could not save library settings"
	case "remove registered library":
		return "Could not remove library from list"
	case "pick default export folder":
		return "Could not choose default export folder"
	case "reveal path":
		return "Could not open folder in file manager"
	case "open log directory":
		return "Could not open log folder"
	default:
		return "Could not complete action"
	}
}

func folderDisplayName(p string) string {
	clean := filepath.Clean(strings.TrimSpace(p))
	base := filepath.Base(clean)
	if base == "" || base == "." || base == string(filepath.Separator) {
		return clean
	}
	return base
}

func ensureSentence(s string) string {
	trimmed := strings.TrimSpace(s)
	if trimmed == "" {
		return ""
	}
	runes := []rune(trimmed)
	runes[0] = unicode.ToUpper(runes[0])
	out := string(runes)
	if !strings.HasSuffix(out, ".") && !strings.HasSuffix(out, "!") && !strings.HasSuffix(out, "?") {
		out += "."
	}
	return out
}

// FormatScanSummaryErrors sanitizes internal scan error strings for user-facing summaries.
func FormatScanSummaryErrors(raw []string) []string {
	if len(raw) == 0 {
		return raw
	}
	out := make([]string, 0, len(raw))
	for _, entry := range raw {
		out = append(out, formatSingleScanError(entry))
	}
	return out
}

func formatSingleScanError(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "Folder scan encountered an unexpected error."
	}
	if strings.HasPrefix(trimmed, "invalidate thumbs:") {
		return "Could not clear outdated thumbnails."
	}

	lower := strings.ToLower(trimmed)
	name := extractErrorFilename(trimmed)

	switch {
	case strings.Contains(lower, "permission denied") || strings.Contains(lower, "operation not permitted"):
		if name != "" {
			return fmt.Sprintf("Permission denied reading “%s”.", name)
		}
		return "Permission denied reading a folder."
	case strings.Contains(lower, "no such file or directory") || strings.Contains(lower, "file does not exist"):
		if name != "" {
			return fmt.Sprintf("File disappeared during scan (“%s”).", name)
		}
		return "A file disappeared during scan."
	default:
		if name != "" {
			return fmt.Sprintf("Could not read “%s”.", name)
		}
		return "Folder scan encountered an unexpected error."
	}
}

func extractErrorFilename(raw string) string {
	rest := raw
	for _, prefix := range []string{"walk: ", "hash: ", "stat: ", "rel path: ", "walk ", "hash ", "stat ", "rel path "} {
		if strings.HasPrefix(rest, prefix) {
			rest = strings.TrimPrefix(rest, prefix)
			break
		}
	}
	if idx := strings.Index(rest, ": "); idx > 0 {
		candidate := strings.TrimSpace(rest[:idx])
		if strings.ContainsRune(candidate, '/') || strings.ContainsRune(candidate, '\\') {
			base := folderDisplayName(candidate)
			if base != "" && base != "." && base != "/" {
				return base
			}
		}
	}
	// Go *fs.PathError often looks like "open /path/to/file: permission denied".
	for _, opPrefix := range []string{"open ", "lstat ", "stat ", "readdir "} {
		if idx := strings.Index(rest, opPrefix); idx >= 0 {
			afterOp := rest[idx+len(opPrefix):]
			if colon := strings.Index(afterOp, ": "); colon > 0 {
				candidate := strings.TrimSpace(afterOp[:colon])
				base := folderDisplayName(candidate)
				if base != "" && base != "." && base != "/" {
					return base
				}
			}
		}
	}
	return ""
}
