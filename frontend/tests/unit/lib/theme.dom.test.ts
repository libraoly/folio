import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  normalizeAppearancePreference,
  readCachedAppearancePreference,
  resolveAppearance,
  triggerThemeTransition,
  writeCachedAppearancePreference,
} from '@/lib/theme'

describe('theme helpers', () => {
  afterEach(() => {
    vi.useRealTimers()
    delete document.documentElement.dataset.themeTransitioning
    if (typeof window !== 'undefined') {
      window.localStorage.clear()
    }
  })

  it('normalizes and resolves system, light, and dark appearance preferences', () => {
    expect(normalizeAppearancePreference('SYSTEM')).toBe('system')
    expect(normalizeAppearancePreference(' light ')).toBe('light')
    expect(normalizeAppearancePreference('dark')).toBe('dark')
    expect(normalizeAppearancePreference('sepia')).toBeNull()

    expect(resolveAppearance('system', true)).toBe('dark')
    expect(resolveAppearance('system', false)).toBe('light')
    expect(resolveAppearance('light', true)).toBe('light')
    expect(resolveAppearance('dark', false)).toBe('dark')
  })

  it('reads and writes cached appearance preference safely', () => {
    expect(readCachedAppearancePreference()).toBe('system')
    writeCachedAppearancePreference('light')
    expect(readCachedAppearancePreference()).toBe('light')
    writeCachedAppearancePreference('dark')
    expect(readCachedAppearancePreference()).toBe('dark')
  })

  it('sets and clears data-theme-transitioning during manual theme toggles', () => {
    vi.useFakeTimers()
    const originalMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as typeof window.matchMedia

    try {
      delete document.documentElement.dataset.themeTransitioning
      triggerThemeTransition()
      expect(document.documentElement.dataset.themeTransitioning).toBe('true')

      vi.advanceTimersByTime(199)
      expect(document.documentElement.dataset.themeTransitioning).toBe('true')

      vi.advanceTimersByTime(1)
      expect(document.documentElement.dataset.themeTransitioning).toBeUndefined()
    } finally {
      window.matchMedia = originalMatchMedia
    }
  })
})
