import { createRoot, flush } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { createWorkspaceStore } from '@/stores/workspace.store'

describe('createWorkspaceStore', () => {
  const disposers: Array<() => void> = []

  beforeEach(() => {
    window.localStorage.clear()
  })

  afterEach(() => {
    while (disposers.length > 0) {
      disposers.pop()?.()
    }
    delete document.documentElement.dataset.theme
    window.localStorage.clear()
  })

  it('clamps targetRowHeight, delegates stepDensity to registered stepper, and toggles theme and badges', () => {
    const onPersistAppearance = vi.fn()
    const origMatchMedia = window.matchMedia
    window.matchMedia = vi.fn((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia

    try {
      const { store, cleanup } = createRoot((dispose) => {
        const s = createWorkspaceStore({ onPersistAppearance })
        return { store: s, cleanup: dispose }
      })
      disposers.push(cleanup)

      expect(store.targetRowHeight()).toBe(220)
      store.setTargetRowHeight(20)
      flush()
      expect(store.targetRowHeight()).toBe(100)
      store.setTargetRowHeight(900)
      flush()
      expect(store.targetRowHeight()).toBe(420)

      store.setTargetRowHeight(220)
      store.stepDensity(1)
      flush()
      expect(store.targetRowHeight()).toBe(264)

      store.stepDensity(-1)
      flush()
      expect(store.targetRowHeight()).toBe(220)

      const customStepper = vi.fn()
      store.registerDensityStepper(customStepper)
      store.stepDensity(1)
      expect(customStepper).toHaveBeenCalledWith(1)
      expect(store.targetRowHeight()).toBe(220)

      store.registerDensityStepper(null)
      store.stepDensity(-1)
      flush()
      expect(store.targetRowHeight()).toBe(183)

      expect(store.appearancePreference()).toBe('system')
      expect(store.mode()).toBe('dark')
      store.toggleMode()
      flush()
      expect(store.appearancePreference()).toBe('light')
      expect(store.mode()).toBe('light')
      expect(document.documentElement.dataset.theme).toBe('light')
      expect(onPersistAppearance).toHaveBeenCalledWith('light')

      expect(store.showBadges()).toBe(false)
      store.toggleBadges()
      flush()
      expect(store.showBadges()).toBe(true)

      // View preferences and appearance cache persist across store re-creation.
      const { store: reopened, cleanup: cleanupReopened } = createRoot((dispose) => {
        const s = createWorkspaceStore()
        return { store: s, cleanup: dispose }
      })
      disposers.push(cleanupReopened)
      expect(reopened.targetRowHeight()).toBe(183)
      expect(reopened.showBadges()).toBe(true)
      expect(reopened.appearancePreference()).toBe('light')
      expect(reopened.mode()).toBe('light')
    } finally {
      window.matchMedia = origMatchMedia
    }
  })

  it('tracks settings section state and purge confirmation cleanly', () => {
    const { store, cleanup } = createRoot((dispose) => {
      const s = createWorkspaceStore()
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    expect(store.settingsOpen()).toBe(false)
    store.openSettings('about')
    flush()
    expect(store.settingsOpen()).toBe(true)
    expect(store.settingsSection()).toBe('about')

    // Re-opening without section preserves current section.
    store.openSettings()
    flush()
    expect(store.settingsOpen()).toBe(true)
    expect(store.settingsSection()).toBe('about')

    store.openSettings('storage')
    flush()
    expect(store.settingsSection()).toBe('storage')

    store.closeSettings()
    flush()
    expect(store.settingsOpen()).toBe(false)

    store.setPurgeCacheConfirmOpen(true)
    flush()
    expect(store.purgeCacheConfirmOpen()).toBe(true)
  })

  it('toggles desktop collapse and compact drawer consistently', () => {
    const { store, cleanup } = createRoot((dispose) => {
      const s = createWorkspaceStore()
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    expect(store.sidebarOpenOnDesktop()).toBe(true)
    store.toggleSidebar()
    flush()
    expect(store.sidebarCollapsed()).toBe(true)
    expect(store.sidebarOpenOnDesktop()).toBe(false)
    expect(store.showTopBarSidebarToggle()).toBe(true)
  })

  it('decouples Browse Inspector from selection and preserves Lightbox Tab immersive mode across navigation', () => {
    const { store, cleanup } = createRoot((dispose) => {
      const s = createWorkspaceStore()
      return { store: s, cleanup: dispose }
    })
    disposers.push(cleanup)

    expect(store.selectedAssetIds().size).toBe(0)
    expect(store.primarySelectedAssetId()).toBeNull()
    expect(store.browseInspectorOpen()).toBe(false)
    expect(store.lightboxOpen()).toBe(false)
    expect(store.lightboxInspectorOpen()).toBe(false)

    // Selecting or deselecting in Browse does not auto-open/close Browse Inspector.
    store.selectSingleAsset(10)
    flush()
    expect(store.browseInspectorOpen()).toBe(false)

    store.toggleBrowseInspector()
    flush()
    expect(store.browseInspectorOpen()).toBe(true)

    store.closeBrowseInspector()
    flush()
    expect(store.browseInspectorOpen()).toBe(false)
    expect(store.primarySelectedAssetId()).toBe(10)

    // Opening Lightbox starts image-first with Inspector collapsed.
    store.openLightbox(42)
    flush()
    expect(store.lightboxOpen()).toBe(true)
    expect(store.lightboxAssetId()).toBe(42)
    expect(store.primarySelectedAssetId()).toBe(42)
    expect(store.lightboxChromeHidden()).toBe(false)
    expect(store.lightboxInspectorOpen()).toBe(false)

    // Open Inspector inside Lightbox, then hide chrome via Tab and navigate to next asset.
    store.toggleLightboxInspector()
    flush()
    expect(store.lightboxInspectorOpen()).toBe(true)

    store.toggleLightboxChrome()
    flush()
    expect(store.lightboxChromeHidden()).toBe(true)

    store.selectLightboxAsset(43)
    flush()
    expect(store.lightboxAssetId()).toBe(43)
    expect(store.primarySelectedAssetId()).toBe(43)
    expect(store.lightboxChromeHidden()).toBe(true)
    expect(store.lightboxInspectorOpen()).toBe(true)

    // Exiting Tab immersive mode restores both chrome and the prior open Inspector state.
    store.toggleLightboxChrome()
    flush()
    expect(store.lightboxChromeHidden()).toBe(false)
    expect(store.lightboxInspectorOpen()).toBe(true)

    // Toggling Lightbox Inspector while chrome is hidden reveals chrome + opens Inspector.
    store.closeLightboxInspector()
    store.toggleLightboxChrome()
    flush()
    expect(store.lightboxChromeHidden()).toBe(true)

    store.toggleLightboxInspector()
    flush()
    expect(store.lightboxChromeHidden()).toBe(false)
    expect(store.lightboxInspectorOpen()).toBe(true)

    // Closing Lightbox resets Lightbox Inspector and chrome back to initial state for next entry.
    store.closeLightbox()
    flush()
    expect(store.lightboxOpen()).toBe(false)
    expect(store.lightboxAssetId()).toBeNull()
    expect(store.lightboxChromeHidden()).toBe(false)
    expect(store.lightboxInspectorOpen()).toBe(false)
  })

  it('tracks compact inspector breakpoint responsively without altering desktop selection state', () => {
    const mediaListeners = new Map<string, Array<(e: MediaQueryListEvent) => void>>()
    const origMatchMedia = window.matchMedia
    let compactInspectorMatches = false

    window.matchMedia = vi.fn((query: string) => ({
      matches: query.includes('1023px') ? compactInspectorMatches : false,
      media: query,
      onchange: null,
      addEventListener: (_ev: string, fn: EventListenerOrEventListenerObject) => {
        const list = mediaListeners.get(query) ?? []
        list.push(fn as (e: MediaQueryListEvent) => void)
        mediaListeners.set(query, list)
      },
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia

    try {
      const { store, cleanup } = createRoot((dispose) => {
        const s = createWorkspaceStore()
        return { store: s, cleanup: dispose }
      })
      const stop = store.start()
      disposers.push(() => {
        stop()
        cleanup()
      })

      expect(store.isCompactInspector()).toBe(false)
      expect(store.selectedAssetIds().size).toBe(0)

      compactInspectorMatches = true
      for (const fn of mediaListeners.get('(max-width: 1023px)') ?? []) {
        fn({ matches: true } as MediaQueryListEvent)
      }
      flush()
      expect(store.isCompactInspector()).toBe(true)
    } finally {
      window.matchMedia = origMatchMedia
    }
  })
})
