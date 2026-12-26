package desktop

import (
	"strings"

	"folio/internal/library"
)

// Locale identifies a resolved desktop UI and native dialog language.
type Locale string

const (
	LocaleEN   Locale = "en"
	LocaleZhCN Locale = "zh-CN"
)

// ResolveLocale resolves a LanguagePreference and OS preferred language tag into a concrete Locale.
func ResolveLocale(pref library.LanguagePreference, systemLang string) Locale {
	switch pref {
	case library.LanguageEN:
		return LocaleEN
	case library.LanguageZhCN:
		return LocaleZhCN
	default:
		lower := strings.ToLower(strings.TrimSpace(systemLang))
		if strings.HasPrefix(lower, "zh") {
			return LocaleZhCN
		}
		return LocaleEN
	}
}

type desktopMenuLabels struct {
	aboutFolio     string
	settings       string
	fileMenu       string
	editMenu       string
	viewMenu       string
	helpMenu       string
	addRoot        string
	createLibrary  string
	openLibrary    string
	exportPhotos   string
	commandPalette string
	toggleSidebar  string
	toggleInspect  string
	shortcuts      string
	openLogs       string
}

func menuLabelsForLocale(locale Locale) desktopMenuLabels {
	if locale == LocaleZhCN {
		return desktopMenuLabels{
			aboutFolio:     "关于 Folio",
			settings:       "设置…",
			fileMenu:       "文件",
			editMenu:       "编辑",
			viewMenu:       "显示",
			helpMenu:       "帮助",
			addRoot:        "添加照片文件夹…",
			createLibrary:  "新建照片库…",
			openLibrary:    "打开照片库…",
			exportPhotos:   "导出…",
			commandPalette: "命令面板…",
			toggleSidebar:  "切换边栏",
			toggleInspect:  "切换检查器",
			shortcuts:      "键盘快捷键",
			openLogs:       "打开日志文件夹",
		}
	}
	return desktopMenuLabels{
		aboutFolio:     "About Folio",
		settings:       "Settings…",
		fileMenu:       "File",
		editMenu:       "Edit",
		viewMenu:       "View",
		helpMenu:       "Help",
		addRoot:        "Add Photo Folder…",
		createLibrary:  "New Library…",
		openLibrary:    "Open Library…",
		exportPhotos:   "Export…",
		commandPalette: "Command Palette…",
		toggleSidebar:  "Toggle Sidebar",
		toggleInspect:  "Toggle Inspector",
		shortcuts:      "Keyboard Shortcuts",
		openLogs:       "Open Logs Folder",
	}
}

func pickerTitleForLocale(locale Locale, key string) string {
	if locale == LocaleZhCN {
		switch key {
		case "chooseLibraryFolder":
			return "选择照片库文件夹"
		case "openLibraryFolder":
			return "打开 Folio 照片库文件夹"
		case "addPhotoFolder":
			return "添加照片文件夹"
		case "relocatePhotoFolder":
			return "重新定位照片文件夹"
		case "relocateMissingPhoto":
			return "重新定位缺失照片"
		case "chooseMissingFolder":
			return "选择缺失照片所在文件夹"
		case "chooseExportFolder":
			return "选择导出文件夹"
		case "chooseWatermarkLogo":
			return "选择 PNG 水印徽标"
		case "chooseDefaultExportFolder":
			return "选择默认导出文件夹"
		}
	}

	switch key {
	case "chooseLibraryFolder":
		return "Choose Library Folder"
	case "openLibraryFolder":
		return "Open Folio Library Folder"
	case "addPhotoFolder":
		return "Add Photo Folder"
	case "relocatePhotoFolder":
		return "Relocate Photo Folder"
	case "relocateMissingPhoto":
		return "Relocate Missing Photo"
	case "chooseMissingFolder":
		return "Choose Folder for Missing Photos"
	case "chooseExportFolder":
		return "Choose Export Folder"
	case "chooseWatermarkLogo":
		return "Choose PNG Watermark Logo"
	case "chooseDefaultExportFolder":
		return "Choose Default Export Folder"
	default:
		return ""
	}
}
