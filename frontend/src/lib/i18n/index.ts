import { enMessages, type Messages } from './en'
import type { AppLocale } from './locale'
import { zhCnMessages } from './zh-cn'

export type { AppLocale, LanguagePreference } from './locale'
export {
  detectSystemLanguage,
  normalizeLanguagePreference,
  readCachedLanguagePreference,
  resolveLocale,
  writeCachedLanguagePreference,
} from './locale'
export { enMessages, type Messages } from './en'
export { zhCnMessages } from './zh-cn'

const MESSAGES_BY_LOCALE: Record<AppLocale, Messages> = {
  en: enMessages,
  'zh-CN': zhCnMessages,
}

export function getMessages(locale: AppLocale): Messages {
  return MESSAGES_BY_LOCALE[locale]
}

export function formatBuiltinWatermarkFontLabel(
  font: { id: string; label?: string; family: string; builtin: boolean },
  locale: AppLocale = 'en',
): string {
  if (!font.builtin) {
    return font.label || font.family
  }
  const m = getMessages(locale)
  switch (font.id) {
    case 'sans':
      return m.export.builtinFontSans
    case 'mono':
      return m.export.builtinFontMono
    case 'italic':
      return m.export.builtinFontItalic
    default:
      return font.label || font.family
  }
}

const NON_LOCAL_FS_RE = /^path (.+?) resides on non-local filesystem \(([^)]+)\); SQLite WAL reliability may degrade$/
const CLOUD_MARKER_FS_RE =
  /^path (.+?) resides inside cloud-synced storage \(([^)]+)\); SQLite WAL databases should remain on local disk$/
const CLOUD_GENERIC_FS_RE =
  /^path (.+?) appears to be inside cloud-synced storage; SQLite WAL databases should remain on local disk$/

export function localizeStorageWarning(raw: string, locale: AppLocale = 'en'): string {
  if (locale !== 'zh-CN') {
    return raw
  }
  const nonLocal = NON_LOCAL_FS_RE.exec(raw)
  if (nonLocal) {
    return `路径 ${nonLocal[1]} 位于网络或非本地文件系统（${nonLocal[2]}），SQLite 数据库的稳定性可能下降。`
  }
  const cloudMarker = CLOUD_MARKER_FS_RE.exec(raw)
  if (cloudMarker) {
    return `路径 ${cloudMarker[1]} 位于云同步目录（${cloudMarker[2]}），建议将 SQLite 照片库保存在本地磁盘。`
  }
  const cloudGeneric = CLOUD_GENERIC_FS_RE.exec(raw)
  if (cloudGeneric) {
    return `路径 ${cloudGeneric[1]} 可能位于云同步目录中，建议将 SQLite 照片库保存在本地磁盘。`
  }
  return raw
}

export function formatLocaleDate(ms: number, locale: AppLocale = 'en'): string {
  if (!ms || ms <= 0) {
    return ''
  }
  try {
    return new Date(ms).toLocaleDateString(locale === 'zh-CN' ? 'zh-CN' : 'en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  } catch {
    return ''
  }
}

const NUMBER_FORMATTERS = new Map<AppLocale, Intl.NumberFormat>()

export function formatLocaleNumber(n: number, locale: AppLocale = 'en'): string {
  let formatter = NUMBER_FORMATTERS.get(locale)
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale === 'zh-CN' ? 'zh-CN' : 'en-US')
    NUMBER_FORMATTERS.set(locale, formatter)
  }
  return formatter.format(n)
}

export function localizeExportFailureReason(reason: string | undefined, locale: AppLocale = 'en'): string | undefined {
  const trimmed = reason?.trim()
  if (!trimmed || locale !== 'zh-CN') {
    return trimmed || undefined
  }
  const lower = trimmed.toLowerCase()
  switch (true) {
    case lower.includes('no such file') || lower.includes('not found') || lower.includes('cannot find the file'):
      return '源文件不存在或已移动'
    case lower.includes('permission denied') || lower.includes('operation not permitted'):
      return '没有权限读取或写入文件'
    case lower.includes('unsupported'):
      return '不支持的图片或导出格式'
    case lower.includes('destination') && lower.includes('exists'):
      return '目标路径已存在同名文件'
    case lower.includes('decode'):
      return '照片解码失败，原文件可能已损坏'
    case lower.includes('encode') || lower.includes('write'):
      return '导出写入失败，请检查磁盘空间和目录权限'
    default:
      return trimmed
  }
}
