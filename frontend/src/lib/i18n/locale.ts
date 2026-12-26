export type LanguagePreference = 'system' | 'en' | 'zh-CN'
export type AppLocale = 'en' | 'zh-CN'

const LANGUAGE_STORAGE_KEY = 'folio:language:v1'

export function normalizeLanguagePreference(raw: unknown): LanguagePreference | null {
  if (typeof raw !== 'string') {
    return null
  }
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'system') {
    return 'system'
  }
  if (normalized === 'en') {
    return 'en'
  }
  if (normalized === 'zh-cn') {
    return 'zh-CN'
  }
  return null
}

export function detectSystemLanguage(): string {
  if (typeof navigator === 'undefined') {
    return 'en-US'
  }
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    const first = navigator.languages[0]
    if (typeof first === 'string' && first.trim()) {
      return first.trim()
    }
  }
  return navigator.language || 'en-US'
}

export function resolveLocale(pref: LanguagePreference, systemLang?: string | null): AppLocale {
  if (pref === 'en') {
    return 'en'
  }
  if (pref === 'zh-CN') {
    return 'zh-CN'
  }
  const raw = (systemLang ?? detectSystemLanguage()).trim().toLowerCase()
  if (raw === 'zh' || raw.startsWith('zh-') || raw.startsWith('zh_')) {
    return 'zh-CN'
  }
  return 'en'
}

export function readCachedLanguagePreference(storage?: Storage): LanguagePreference {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined)
  if (!target) {
    return 'system'
  }
  try {
    const parsed = normalizeLanguagePreference(target.getItem(LANGUAGE_STORAGE_KEY))
    return parsed ?? 'system'
  } catch {
    return 'system'
  }
}

export function writeCachedLanguagePreference(pref: LanguagePreference, storage?: Storage): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined)
  if (!target) {
    return
  }
  try {
    target.setItem(LANGUAGE_STORAGE_KEY, pref)
  } catch {
    // Ignore storage quota or private-mode errors cleanly.
  }
}
