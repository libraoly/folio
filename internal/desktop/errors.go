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

var errLibraryNameRequired = errors.New("library name required")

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

	locale := LocaleEN
	if rt != nil {
		locale = rt.Locale()
	}

	msg, isUnexpected := formatDesktopErrorForLocale(locale, op, err)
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

func formatDesktopErrorForLocale(locale Locale, op string, err error) (string, bool) {
	if locale == LocaleZhCN {
		return formatDesktopErrorZhCN(op, err)
	}
	return formatDesktopErrorEN(op, err)
}

func formatDesktopErrorEN(op string, err error) (string, bool) {
	if errors.Is(err, errLibraryNameRequired) {
		return "Library name required\nEnter a name for the new library.", false
	}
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
	if errors.Is(err, library.ErrInvalidLanguage) {
		return "Invalid language\nChoose System, English, or Simplified Chinese.", false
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
		if op == "reveal asset" {
			return "Photo file not found\nThe original file is missing or its folder is disconnected.", false
		}
		return "Folder or file not found\nCheck that the path still exists and is mounted.", true
	}

	lower := strings.ToLower(err.Error())
	if strings.Contains(lower, "database is locked") || strings.Contains(lower, "sqlite_busy") {
		return fmt.Sprintf("%s\nThe library database is busy. Try again in a moment.", fallbackErrorTitle(op)), true
	}

	return fmt.Sprintf("%s\nCheck folder permissions and disk access, then try again.", fallbackErrorTitle(op)), true
}

func formatDesktopErrorZhCN(op string, err error) (string, bool) {
	if errors.Is(err, errLibraryNameRequired) {
		return "请输入照片库名称\n请为新建照片库填写名称。", false
	}
	var overlapErr *library.OverlappingRootError
	if errors.As(err, &overlapErr) {
		candidateName := folderDisplayName(overlapErr.CandidatePath)
		existingName := strings.TrimSpace(overlapErr.ExistingLabel)
		if existingName == "" {
			existingName = folderDisplayName(overlapErr.ExistingPath)
		}
		switch overlapErr.Kind {
		case library.OverlapSame:
			return fmt.Sprintf("文件夹已关联\n「%s」已添加到当前照片库。", existingName), false
		case library.OverlapContainsExisting:
			return fmt.Sprintf("无法添加父文件夹\n「%s」已包含已关联的文件夹「%s」。", candidateName, existingName), false
		case library.OverlapInsideExisting:
			return fmt.Sprintf("文件夹已在索引范围内\n「%s」位于已关联的文件夹「%s」内。", candidateName, existingName), false
		}
	}
	if errors.Is(err, library.ErrOverlappingRoot) {
		return "文件夹与已有目录重叠\n请选择不与现有已关联文件夹重叠的目录。", false
	}
	if errors.Is(err, library.ErrOutsideIndexedRoots) {
		if op == "batch relocate missing assets" {
			return "文件夹不在已关联目录内\n请选择位于当前照片库已关联文件夹内的目录。", false
		}
		return "文件不在已关联目录内\n请选择位于当前照片库已关联文件夹内的照片文件。", false
	}
	if errors.Is(err, library.ErrAssetPathConflict) {
		return "照片已在图库中\n该文件已被当前照片库中的另一条记录索引。", false
	}
	if errors.Is(err, library.ErrNotDirectory) {
		return "所选路径不是文件夹\n请选择一个文件夹，而不是单个文件。", false
	}
	if errors.Is(err, library.ErrNotFile) {
		return "所选路径不是有效照片\n请选择受支持的图片文件。", false
	}
	if errors.Is(err, library.ErrUnsupportedFormat) {
		return "不支持的图片格式\n请选择 JPEG、PNG、HEIC、WebP、TIFF 或 RAW 文件。", false
	}
	if errors.Is(err, library.ErrAssetNotMissing) {
		return "照片当前在线\n仅缺失状态的照片需要重新定位。", false
	}
	if errors.Is(err, library.ErrTagExists) {
		return "标签已存在\n请换一个标签名称。", false
	}
	if errors.Is(err, library.ErrInvalidTagName) {
		return "标签名称无效\n标签名称长度须为 1 到 64 个字符。", false
	}
	if errors.Is(err, library.ErrTagNotFound) {
		return "标签已不存在\n请刷新照片库后重试。", false
	}
	if errors.Is(err, library.ErrInvalidCollectionTitle) {
		return "精选集名称无效\n精选集名称长度须为 1 到 120 个字符。", false
	}
	if errors.Is(err, library.ErrInvalidCollectionDescription) {
		return "精选集说明过长\n说明文字最多不能超过 1000 个字符。", false
	}
	if errors.Is(err, library.ErrCollectionNotFound) {
		return "精选集已不存在\n请刷新照片库后重试。", false
	}
	if errors.Is(err, library.ErrCoverAssetNotInCollection) {
		return "精选集封面无效\n请选择属于当前精选集的照片作为封面。", false
	}
	if errors.Is(err, library.ErrInvalidExifValue) {
		return "EXIF 参数无效\n" + localizeExifValidationDetailZhCN(err.Error()), false
	}
	if errors.Is(err, library.ErrAssetNotFound) {
		return "照片已不存在\n请刷新当前视图后重试。", false
	}
	if errors.Is(err, library.ErrRootUnavailable) {
		return "文件夹当前不可访问\n请确认存储设备已连接后重试。", false
	}
	if errors.Is(err, export.ErrUnsupportedFormat) {
		return "不支持的导出格式\n请选择受支持的输出格式后重试。", false
	}
	if errors.Is(err, export.ErrInvalidQuality) {
		return "导出画质无效\n请输入 1 到 100 之间的画质数值。", false
	}
	if errors.Is(err, export.ErrInvalidScale) {
		return "导出缩放比例无效\n请输入 10 到 100 之间的百分比。", false
	}
	if errors.Is(err, export.ErrInvalidTemplate) {
		return "文件名模板无效\n请检查大括号配对及支持的占位符后重试。", false
	}
	if errors.Is(err, export.ErrInvalidDestination) {
		return "导出目录无效\n请选择已存在的本地文件夹作为导出目标。", false
	}
	if errors.Is(err, export.ErrDestinationNotWritable) {
		return "无法写入导出目录\n请选择可写入的文件夹，或检查目录权限。", false
	}
	if errors.Is(err, export.ErrNoExportableAssets) {
		return "没有可导出的在线照片\n仅已连接磁盘上的在线照片支持导出。", false
	}
	if errors.Is(err, export.ErrInvalidWatermark) {
		return "水印设置无效\n" + localizeWatermarkValidationDetailZhCN(err.Error()), false
	}
	if errors.Is(err, export.ErrInvalidWatermarkLogo) {
		return "水印徽标无效\n" + localizeWatermarkLogoValidationDetailZhCN(err.Error()), false
	}
	if errors.Is(err, export.ErrInvalidFrame) {
		return "参数画框设置无效\n请选择内置画框模板与底色。", false
	}
	if errors.Is(err, library.ErrInvalidAppearance) {
		return "外观主题无效\n请选择跟随系统、相纸浅色或暗房深色。", false
	}
	if errors.Is(err, library.ErrInvalidLanguage) {
		return "界面语言无效\n请选择跟随系统、English 或简体中文。", false
	}
	if errors.Is(err, library.ErrInvalidLibraryName) {
		return "照片库名称无效\n照片库名称长度须为 1 到 120 个字符。", false
	}
	if errors.Is(err, library.ErrInvalidThumbCap) {
		return "缓存上限无效\n请选择受支持的缩略图缓存上限。", false
	}
	if errors.Is(err, library.ErrInvalidWatermarkIdentity) {
		return "默认水印配置无效\n请检查署名长度与字体设置。", false
	}
	if errors.Is(err, library.ErrInvalidExportPreset) {
		return "导出预设无效\n请检查预设名称与各项导出参数。", false
	}
	if errors.Is(err, library.ErrPresetNotFound) {
		return "导出预设已不存在\n请刷新设置后重试。", false
	}
	if errors.Is(err, library.ErrCannotRemoveActiveLibrary) {
		return "无法移除当前照片库\n请先切换到其他照片库，再将此项从列表中移除。", false
	}
	if errors.Is(err, library.ErrLibraryNotRegistered) {
		return "照片库不在列表中\n请刷新设置后重试。", false
	}
	if errors.Is(err, errNoActiveSession) {
		return "照片库暂不可用\n请重新打开照片库后重试。", false
	}
	if errors.Is(err, os.ErrPermission) {
		return "没有访问权限\n请在系统设置中授予 Folio 访问该文件夹的权限。", true
	}
	if errors.Is(err, os.ErrNotExist) {
		if op == "reveal asset" {
			return "找不到原图文件\n原图文件已缺失或所在文件夹未连接。", false
		}
		return "找不到文件夹或文件\n请确认路径仍然存在且对应磁盘已挂载。", true
	}

	lower := strings.ToLower(err.Error())
	if strings.Contains(lower, "database is locked") || strings.Contains(lower, "sqlite_busy") {
		return fmt.Sprintf("%s\n照片库数据库正忙，请稍后重试。", fallbackErrorTitleForLocale(LocaleZhCN, op)), true
	}

	return fmt.Sprintf("%s\n请检查文件夹权限和磁盘连接状态后重试。", fallbackErrorTitleForLocale(LocaleZhCN, op)), true
}

func localizeExifValidationDetailZhCN(raw string) string {
	lower := strings.ToLower(raw)
	switch {
	case strings.Contains(lower, "35mm focal length"):
		return "等效焦距须为 1 到 10000 mm 之间的整数。"
	case strings.Contains(lower, "focal length"):
		return "焦距须大于 0 且不超过 10000 mm。"
	case strings.Contains(lower, "aperture"):
		return "光圈值须大于 0 且不超过 256。"
	case strings.Contains(lower, "iso"):
		return "ISO 须为 1 到 10000000 之间的整数。"
	case strings.Contains(lower, "exposure bias"):
		return "曝光补偿须在 -20 到 +20 EV 之间。"
	default:
		return "请输入在有效范围内的数值。"
	}
}

func localizeWatermarkValidationDetailZhCN(raw string) string {
	lower := strings.ToLower(raw)
	switch {
	case strings.Contains(lower, "exceeds"):
		return "水印文字长度不能超过 200 个字符。"
	case strings.Contains(lower, "margin"):
		return "水印边距须在 0% 到 15% 之间。"
	case strings.Contains(lower, "opacity"):
		return "水印不透明度须在 0 到 100 之间。"
	case strings.Contains(lower, "text watermark size"):
		return "文字水印大小须在 1% 到 15% 之间。"
	case strings.Contains(lower, "logo watermark size"):
		return "徽标水印大小须在 2% 到 40% 之间。"
	default:
		return "请检查水印大小、边距和不透明度设置。"
	}
}

func localizeWatermarkLogoValidationDetailZhCN(raw string) string {
	lower := strings.ToLower(raw)
	switch {
	case strings.Contains(lower, "choose a png"):
		return "请选择一个本地 PNG 水印徽标文件。"
	case strings.Contains(lower, "20 mib"):
		return "水印徽标文件大小不能超过 20 MiB。"
	case strings.Contains(lower, "directory"):
		return "所选徽标路径是一个文件夹，请选择 PNG 文件。"
	default:
		return "请选择不超过 20 MiB 的本地 PNG 徽标文件。"
	}
}

func fallbackErrorTitle(op string) string {
	return fallbackErrorTitleForLocale(LocaleEN, op)
}

func fallbackErrorTitleForLocale(locale Locale, op string) string {
	if locale == LocaleZhCN {
		switch op {
		case "add folder":
			return "无法添加文件夹"
		case "relocate folder":
			return "无法重新定位文件夹"
		case "remove folder":
			return "无法移除文件夹"
		case "trigger scan":
			return "无法开始扫描文件夹"
		case "prewarm thumbs":
			return "无法开始预生成缩略图"
		case "cancel prewarm":
			return "无法取消预生成缩略图"
		case "create library":
			return "无法新建照片库"
		case "switch library":
			return "无法切换照片库"
		case "open library":
			return "无法打开照片库"
		case "purge cache":
			return "无法清空缩略图缓存"
		case "list tags":
			return "无法加载标签列表"
		case "create tag":
			return "无法新建标签"
		case "rename tag":
			return "无法重命名标签"
		case "delete tag":
			return "无法删除标签"
		case "get selection tags":
			return "无法加载所选照片的标签"
		case "update tags", "restore tags":
			return "无法更新标签"
		case "list collections":
			return "无法加载精选集列表"
		case "create collection":
			return "无法新建精选集"
		case "update collection":
			return "无法更新精选集"
		case "delete collection":
			return "无法删除精选集"
		case "set collection cover":
			return "无法更新精选集封面"
		case "add to collection":
			return "无法将照片加入精选集"
		case "remove from collection":
			return "无法从精选集移出照片"
		case "restore collection items":
			return "无法恢复精选集照片"
		case "reorder collection":
			return "无法调整精选集排序"
		case "get selection collections":
			return "无法加载照片所属精选集"
		case "get asset detail":
			return "无法加载照片详情"
		case "update metadata":
			return "无法保存照片信息"
		case "update EXIF":
			return "无法保存 EXIF 修改"
		case "update triage", "restore triage":
			return "无法更新照片状态"
		case "relocate missing", "batch relocate missing assets":
			return "无法重新定位缺失照片"
		case "purge missing":
			return "无法移除缺失记录"
		case "load library":
			return "无法加载照片库"
		case "query assets":
			return "无法加载照片列表"
		case "start export":
			return "无法开始导出"
		case "cancel export":
			return "无法取消导出"
		case "pick export folder":
			return "无法选择导出文件夹"
		case "open export folder":
			return "无法打开导出文件夹"
		case "pick watermark logo":
			return "无法选择 PNG 水印徽标"
		case "inspect watermark logo":
			return "无法加载 PNG 水印徽标"
		case "load export preview":
			return "无法加载导出预览"
		case "check export conflicts":
			return "无法检查重名文件"
		case "list system fonts":
			return "无法加载系统字体"
		case "load settings":
			return "无法加载设置"
		case "load storage stats":
			return "无法统计缩略图缓存"
		case "update appearance":
			return "无法更新外观主题"
		case "update language":
			return "无法更新界面语言"
		case "update watermark identity":
			return "无法保存默认水印设置"
		case "save export preset":
			return "无法保存导出预设"
		case "delete export preset":
			return "无法删除导出预设"
		case "update library settings":
			return "无法保存照片库设置"
		case "remove registered library":
			return "无法将照片库从列表移除"
		case "pick default export folder":
			return "无法选择默认导出文件夹"
		case "reveal path", "reveal asset":
			return "无法在文件管理器中打开"
		case "get asset path":
			return "无法读取照片路径"
		case "open log directory":
			return "无法打开日志文件夹"
		default:
			return "无法完成操作"
		}
	}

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
	case "update language":
		return "Could not update language"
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
	case "reveal path", "reveal asset":
		return "Could not open folder in file manager"
	case "get asset path":
		return "Could not read photo path"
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

// FormatScanSummaryErrors sanitizes internal scan error strings for English user-facing summaries.
func FormatScanSummaryErrors(raw []string) []string {
	return FormatScanSummaryErrorsForLocale(LocaleEN, raw)
}

// FormatScanSummaryErrorsForLocale sanitizes internal scan error strings for locale.
func FormatScanSummaryErrorsForLocale(locale Locale, raw []string) []string {
	if len(raw) == 0 {
		return raw
	}
	out := make([]string, 0, len(raw))
	for _, entry := range raw {
		out = append(out, formatSingleScanErrorForLocale(locale, entry))
	}
	return out
}

func formatSingleScanErrorForLocale(locale Locale, raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		if locale == LocaleZhCN {
			return "扫描文件夹时发生意外错误。"
		}
		return "Folder scan encountered an unexpected error."
	}
	if strings.HasPrefix(trimmed, "invalidate thumbs:") {
		if locale == LocaleZhCN {
			return "无法清理过期缩略图。"
		}
		return "Could not clear outdated thumbnails."
	}

	lower := strings.ToLower(trimmed)
	name := extractErrorFilename(trimmed)

	switch {
	case strings.Contains(lower, "permission denied") || strings.Contains(lower, "operation not permitted"):
		if locale == LocaleZhCN {
			if name != "" {
				return fmt.Sprintf("没有权限读取「%s」。", name)
			}
			return "没有权限读取某个文件夹。"
		}
		if name != "" {
			return fmt.Sprintf("Permission denied reading “%s”.", name)
		}
		return "Permission denied reading a folder."
	case strings.Contains(lower, "no such file or directory") || strings.Contains(lower, "file does not exist"):
		if locale == LocaleZhCN {
			if name != "" {
				return fmt.Sprintf("扫描过程中文件已消失（「%s」）。", name)
			}
			return "扫描过程中有文件已消失。"
		}
		if name != "" {
			return fmt.Sprintf("File disappeared during scan (“%s”).", name)
		}
		return "A file disappeared during scan."
	default:
		if locale == LocaleZhCN {
			if name != "" {
				return fmt.Sprintf("无法读取「%s」。", name)
			}
			return "扫描文件夹时发生意外错误。"
		}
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
