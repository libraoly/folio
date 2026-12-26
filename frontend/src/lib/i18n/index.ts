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

export function formatLocaleNumber(n: number, locale: AppLocale = 'en'): string {
  return n.toLocaleString(locale === 'zh-CN' ? 'zh-CN' : 'en-US')
}
