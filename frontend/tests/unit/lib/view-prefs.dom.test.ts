import { afterEach, describe, expect, it } from 'vite-plus/test'
import { defaultViewPrefs, readViewPrefs, writeViewPrefs } from '@/lib/view-prefs'

describe('viewPrefs', () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it('returns defaults when empty or malformed', () => {
    expect(readViewPrefs()).toEqual(defaultViewPrefs())

    window.localStorage.setItem('folio:view:v1', '{not-json')
    expect(readViewPrefs()).toEqual(defaultViewPrefs())
  })

  it('persists partial updates and clamps targetRowHeight', () => {
    writeViewPrefs({ targetRowHeight: 999, showBadges: true })
    expect(readViewPrefs()).toEqual({
      targetRowHeight: 420,
      showBadges: true,
      sidebarCollapsed: false,
    })

    writeViewPrefs({ sidebarCollapsed: true })
    expect(readViewPrefs()).toEqual({
      targetRowHeight: 420,
      showBadges: true,
      sidebarCollapsed: true,
    })
  })
})
