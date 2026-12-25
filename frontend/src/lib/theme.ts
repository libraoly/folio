export type AppearancePreference = 'system' | 'light' | 'dark'
export type AppearanceMode = 'dark' | 'light'

const APPEARANCE_STORAGE_KEY = 'folio:appearance:v1'

let themeTransitionTimer: ReturnType<typeof setTimeout> | undefined

export function normalizeAppearancePreference(raw: unknown): AppearancePreference | null {
  if (typeof raw !== 'string') {
    return null
  }
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'system' || normalized === 'light' || normalized === 'dark') {
    return normalized
  }
  return null
}

export function resolveAppearance(pref: AppearancePreference, systemIsDark: boolean): AppearanceMode {
  if (pref === 'light') {
    return 'light'
  }
  if (pref === 'dark') {
    return 'dark'
  }
  return systemIsDark ? 'dark' : 'light'
}

export function detectSystemDarkMode(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function readCachedAppearancePreference(storage?: Storage): AppearancePreference {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined)
  if (!target) {
    return 'system'
  }
  try {
    const parsed = normalizeAppearancePreference(target.getItem(APPEARANCE_STORAGE_KEY))
    return parsed ?? 'system'
  } catch {
    return 'system'
  }
}

export function writeCachedAppearancePreference(pref: AppearancePreference, storage?: Storage): void {
  const target = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined)
  if (!target) {
    return
  }
  try {
    target.setItem(APPEARANCE_STORAGE_KEY, pref)
  } catch {
    // Ignore storage quota or private-mode errors cleanly.
  }
}

export function triggerThemeTransition(): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return
  }
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return
  }
  const root = document.documentElement
  root.dataset.themeTransitioning = 'true'
  if (themeTransitionTimer !== undefined) {
    clearTimeout(themeTransitionTimer)
  }
  themeTransitionTimer = setTimeout(() => {
    themeTransitionTimer = undefined
    delete root.dataset.themeTransitioning
  }, 200)
}
