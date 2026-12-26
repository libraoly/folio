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
      hapticsEnabled: true,
      soundEffectsEnabled: false,
      collectionViewMode: 'grid',
      galleryFrameTemplate: 'classic',
    })

    writeViewPrefs({
      sidebarCollapsed: true,
      hapticsEnabled: false,
      soundEffectsEnabled: true,
      collectionViewMode: 'gallery',
      galleryFrameTemplate: 'darkroom',
    })
    expect(readViewPrefs()).toEqual({
      targetRowHeight: 420,
      showBadges: true,
      sidebarCollapsed: true,
      hapticsEnabled: false,
      soundEffectsEnabled: true,
      collectionViewMode: 'gallery',
      galleryFrameTemplate: 'darkroom',
    })
  })
})
