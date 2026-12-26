import { createContext, createEffect, createMemo, createSignal, useContext, type Accessor } from 'solid-js'
import { clampTargetRowHeight, stepTargetRowHeightFallback } from '@/lib/density'
import type { FrameTemplate } from '@/lib/export-template'
import { triggerDetent } from '@/platform/feedback'
import type { GridFilterTransitionRequest, GridScrollBookmark } from '@/lib/filter'
import {
  clearSelection,
  createEmptySelection,
  getPrimarySelectedId,
  reconcileSelection,
  selectAll,
  selectRangeTo,
  selectSingle,
  toggleSelect,
  type SelectionState,
} from '@/lib/selection'
import {
  detectSystemLanguage,
  readCachedLanguagePreference,
  resolveLocale,
  writeCachedLanguagePreference,
  type AppLocale,
  type LanguagePreference,
} from '@/lib/i18n'
import {
  detectSystemDarkMode,
  readCachedAppearancePreference,
  resolveAppearance,
  triggerThemeTransition,
  writeCachedAppearancePreference,
  type AppearanceMode,
  type AppearancePreference,
} from '@/lib/theme'
import { readViewPrefs, writeViewPrefs, type CollectionViewMode } from '@/lib/view-prefs'
import type { HapticPattern } from '@/platform/bindings'
import { detectIsMacDesktop } from '@/platform/runtime'
import { shouldReserveTrafficLights, subscribeWindowChrome, syncWindowBackground } from '@/platform/window'

const COMPACT_SIDEBAR_QUERY = '(max-width: 860px)'
const COMPACT_INSPECTOR_QUERY = '(max-width: 1023px)'

export type SettingsSectionId = 'general' | 'library' | 'storage' | 'export' | 'keyboard' | 'about'

const VALID_SETTINGS_SECTIONS = new Set<SettingsSectionId>([
  'general',
  'library',
  'storage',
  'export',
  'keyboard',
  'about',
])

export function normalizeSettingsSection(raw: unknown): SettingsSectionId {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase() as SettingsSectionId
    if (VALID_SETTINGS_SECTIONS.has(lower)) {
      return lower
    }
  }
  return 'general'
}

export interface ViewSwapHooks {
  prepare: () => void
  cancel: () => void
}

export interface GridBridgeHooks {
  getTileRect: (uuid: string) => DOMRect | null
  ensureAssetVisible: (assetId: number) => void
  captureScrollBookmark: () => GridScrollBookmark
  prepareFilterTransition: (req: GridFilterTransitionRequest) => void
}

export type ExportDialogTarget =
  | { kind: 'selection'; assetIds: number[] }
  | { kind: 'collection'; collectionId: number; selectedAssetIds: number[]; initialFrameTemplate?: FrameTemplate }
  | { kind: 'view'; assetIds: number[] }

export interface WorkspaceStoreDeps {
  onPersistAppearance?: (pref: AppearancePreference) => void
  onPersistLanguage?: (pref: LanguagePreference) => void
}

export interface WorkspaceStore {
  appearancePreference: Accessor<AppearancePreference>
  systemDark: Accessor<boolean>
  mode: Accessor<AppearanceMode>
  setAppearancePreference: (pref: AppearancePreference, options?: { animate?: boolean; persist?: boolean }) => void
  toggleMode: () => void
  languagePreference: Accessor<LanguagePreference>
  systemLanguage: Accessor<string>
  locale: Accessor<AppLocale>
  setLanguagePreference: (pref: LanguagePreference, options?: { persist?: boolean }) => void
  showGallery: Accessor<boolean>
  setShowGallery: (show: boolean) => void
  selection: Accessor<SelectionState>
  selectedAssetIds: Accessor<ReadonlySet<number>>
  selectedCount: Accessor<number>
  hasSelection: Accessor<boolean>
  isMultiSelect: Accessor<boolean>
  primarySelectedAssetId: Accessor<number | null>
  selectionAnchorId: Accessor<number | null>
  selectionLeadId: Accessor<number | null>
  selectSingleAsset: (id: number | null) => void
  toggleSelectAsset: (id: number) => void
  selectRangeToAsset: (id: number, orderedIds: readonly number[], additive?: boolean) => void
  selectAllAssets: (orderedIds: readonly number[]) => void
  clearSelection: () => void
  reconcileSelection: (orderedIds: readonly number[]) => void
  lightboxAssetId: Accessor<number | null>
  lightboxOpen: Accessor<boolean>
  lightboxChromeHidden: Accessor<boolean>
  openLightbox: (id: number, options?: { fromSpaceKey?: boolean }) => void
  consumeSpaceHeldClose: () => boolean
  selectLightboxAsset: (id: number) => void
  closeLightbox: () => void
  toggleLightboxChrome: () => void
  peekAssetId: Accessor<number | null>
  peekOpen: Accessor<boolean>
  openPeek: (id: number) => void
  closePeek: () => void
  compareAssetIds: Accessor<readonly number[]>
  compareOpen: Accessor<boolean>
  openCompare: (ids: readonly number[]) => void
  closeCompare: () => void
  hapticsEnabled: Accessor<boolean>
  setHapticsEnabled: (enabled: boolean) => void
  soundEffectsEnabled: Accessor<boolean>
  setSoundEffectsEnabled: (enabled: boolean) => void
  triggerHapticDetent: (pattern: HapticPattern) => void
  collectionViewMode: Accessor<CollectionViewMode>
  setCollectionViewMode: (mode: CollectionViewMode) => void
  galleryFrameTemplate: Accessor<FrameTemplate>
  setGalleryFrameTemplate: (template: FrameTemplate) => void
  targetRowHeight: Accessor<number>
  setTargetRowHeight: (height: number) => void
  stepDensity: (direction: -1 | 1) => void
  registerDensityStepper: (stepper: ((direction: -1 | 1) => void) | null) => void
  registerViewSwapHooks: (hooks: ViewSwapHooks | null) => void
  prepareViewSwap: () => void
  cancelViewSwap: () => void
  registerGridBridgeHooks: (hooks: GridBridgeHooks | null) => void
  getGridTileRect: (uuid: string) => DOMRect | null
  ensureGridAssetVisible: (assetId: number) => void
  captureGridScrollBookmark: () => GridScrollBookmark | null
  prepareGridFilterTransition: (mode: 'anchor' | 'restore', restoreBookmark?: GridScrollBookmark | null) => void
  setPendingMountScrollRestore: (bookmark: GridScrollBookmark | null) => void
  consumePendingMountScrollRestore: () => GridScrollBookmark | null
  filterBarOpen: Accessor<boolean>
  setFilterBarOpen: (open: boolean) => void
  toggleFilterBar: () => void
  registerSearchInputFocus: (fn: (() => void) | null) => void
  focusSearchInput: () => void
  showBadges: Accessor<boolean>
  toggleBadges: () => void
  sidebarCollapsed: Accessor<boolean>
  setSidebarCollapsed: (collapsed: boolean) => void
  toggleSidebarCollapse: () => void
  drawerOpen: Accessor<boolean>
  setDrawerOpen: (open: boolean) => void
  closeDrawer: () => void
  toggleSidebar: () => void
  isCompact: Accessor<boolean>
  isCompactInspector: Accessor<boolean>
  browseInspectorOpen: Accessor<boolean>
  toggleBrowseInspector: () => void
  closeBrowseInspector: () => void
  lightboxInspectorOpen: Accessor<boolean>
  toggleLightboxInspector: () => void
  closeLightboxInspector: () => void
  isMac: Accessor<boolean>
  isFullscreen: Accessor<boolean>
  windowFocused: Accessor<boolean>
  showTrafficLightInset: Accessor<boolean>
  sidebarOpenOnDesktop: Accessor<boolean>
  showTopBarSidebarToggle: Accessor<boolean>
  createLibOpen: Accessor<boolean>
  setCreateLibOpen: (open: boolean) => void
  tagEditorOpen: Accessor<boolean>
  setTagEditorOpen: (open: boolean) => void
  commandPaletteOpen: Accessor<boolean>
  setCommandPaletteOpen: (open: boolean) => void
  toggleCommandPalette: () => void
  openCommandPalette: (initialQuery?: string) => void
  consumeCommandPaletteInitialQuery: () => string
  shortcutsHelpOpen: Accessor<boolean>
  setShortcutsHelpOpen: (open: boolean) => void
  toggleShortcutsHelp: () => void
  settingsOpen: Accessor<boolean>
  settingsSection: Accessor<SettingsSectionId>
  setSettingsSection: (section: SettingsSectionId) => void
  openSettings: (section?: SettingsSectionId | (string & {})) => void
  closeSettings: () => void
  purgeCacheConfirmOpen: Accessor<boolean>
  setPurgeCacheConfirmOpen: (open: boolean) => void
  collectionPickerOpen: Accessor<boolean>
  collectionPickerForQuickAdd: Accessor<boolean>
  openCollectionPicker: (options?: { forQuickAdd?: boolean }) => void
  closeCollectionPicker: () => void
  draggingCollection: Accessor<boolean>
  setDraggingCollection: (dragging: boolean) => void
  purgeMissingIds: Accessor<number[] | null>
  setPurgeMissingIds: (ids: number[] | null) => void
  exportDialogTarget: Accessor<ExportDialogTarget | null>
  exportDialogOpen: Accessor<boolean>
  openExportDialog: (target: ExportDialogTarget) => void
  closeExportDialog: () => void
  gridScrolled: Accessor<boolean>
  setGridScrolled: (scrolled: boolean) => void
  topChromeHeight: Accessor<number>
  setTopChromeHeight: (height: number) => void
  start: () => () => void
}

export function createWorkspaceStore(deps: WorkspaceStoreDeps = {}): WorkspaceStore {
  const initialViewPrefs = readViewPrefs()
  const [appearancePreference, setAppearancePrefSignal] = createSignal<AppearancePreference>(
    readCachedAppearancePreference(),
  )
  const [systemDark, setSystemDark] = createSignal<boolean>(detectSystemDarkMode())
  const mode = createMemo<AppearanceMode>(() => resolveAppearance(appearancePreference(), systemDark()))
  const [languagePreference, setLanguagePrefSignal] = createSignal<LanguagePreference>(readCachedLanguagePreference())
  const [systemLanguage, setSystemLanguage] = createSignal<string>(detectSystemLanguage())
  const locale = createMemo<AppLocale>(() => resolveLocale(languagePreference(), systemLanguage()))

  const [showGallery, setShowGallery] = createSignal(
    import.meta.env.DEV &&
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('gallery') === '1',
  )
  const [selection, setSelection] = createSignal<SelectionState>(createEmptySelection())
  const [lightboxAssetId, setLightboxAssetId] = createSignal<number | null>(null)
  const [lightboxChromeHidden, setLightboxChromeHidden] = createSignal(false)
  const [lightboxInspectorOpen, setLightboxInspectorOpen] = createSignal(false)
  let spaceOpenedAtTs: number | null = null
  const [peekAssetId, setPeekAssetId] = createSignal<number | null>(null)
  const [compareAssetIds, setCompareAssetIds] = createSignal<number[]>([])
  const [hapticsEnabled, setHapticsEnabledSignal] = createSignal(initialViewPrefs.hapticsEnabled)
  const [soundEffectsEnabled, setSoundEffectsEnabledSignal] = createSignal(initialViewPrefs.soundEffectsEnabled)
  const [collectionViewMode, setCollectionViewModeSignal] = createSignal<CollectionViewMode>(
    initialViewPrefs.collectionViewMode,
  )
  const [galleryFrameTemplate, setGalleryFrameTemplateSignal] = createSignal<FrameTemplate>(
    initialViewPrefs.galleryFrameTemplate,
  )
  const [targetRowHeight, setTargetRowHeightSignal] = createSignal(initialViewPrefs.targetRowHeight)
  let densityStepper: ((direction: -1 | 1) => void) | null = null
  let viewSwapHooks: ViewSwapHooks | null = null
  let gridBridgeHooks: GridBridgeHooks | null = null
  let searchInputFocusFn: (() => void) | null = null
  let pendingMountScrollRestore: GridScrollBookmark | null = null
  const [filterBarOpen, setFilterBarOpen] = createSignal(false)
  const [showBadges, setShowBadges] = createSignal(initialViewPrefs.showBadges)
  const [sidebarCollapsed, setSidebarCollapsedSignal] = createSignal(initialViewPrefs.sidebarCollapsed)
  const [drawerOpen, setDrawerOpen] = createSignal(false)
  const [isCompact, setIsCompact] = createSignal(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(COMPACT_SIDEBAR_QUERY).matches
      : false,
  )
  const [isCompactInspector, setIsCompactInspector] = createSignal(
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(COMPACT_INSPECTOR_QUERY).matches
      : false,
  )
  const [browseInspectorOpen, setBrowseInspectorOpen] = createSignal(false)
  const [isMac, setIsMac] = createSignal(detectIsMacDesktop())
  const [isFullscreen, setIsFullscreen] = createSignal(false)
  const [windowFocused, setWindowFocused] = createSignal(true)
  const [createLibOpen, setCreateLibOpen] = createSignal(false)
  const [tagEditorOpen, setTagEditorOpen] = createSignal(false)
  const [commandPaletteOpen, setCommandPaletteOpen] = createSignal(false)
  const [shortcutsHelpOpen, setShortcutsHelpOpen] = createSignal(false)
  const [settingsOpen, setSettingsOpen] = createSignal(false)
  const [settingsSection, setSettingsSection] = createSignal<SettingsSectionId>('general')
  const [purgeCacheConfirmOpen, setPurgeCacheConfirmOpen] = createSignal(false)
  let pendingCommandPaletteQuery = ''
  const [collectionPickerState, setCollectionPickerState] = createSignal<{ open: boolean; forQuickAdd: boolean }>({
    open: false,
    forQuickAdd: false,
  })
  const [draggingCollection, setDraggingCollection] = createSignal(false)
  const [purgeMissingIds, setPurgeMissingIds] = createSignal<number[] | null>(null)
  const [exportDialogTarget, setExportDialogTarget] = createSignal<ExportDialogTarget | null>(null)
  const [gridScrolled, setGridScrolled] = createSignal(false)
  const [topChromeHeight, setTopChromeHeight] = createSignal(44)

  createEffect(
    () => mode(),
    (current) => {
      if (typeof document !== 'undefined') {
        document.documentElement.dataset.theme = current
      }
      syncWindowBackground(current)
    },
  )

  createEffect(
    () => locale(),
    (current) => {
      if (typeof document !== 'undefined') {
        document.documentElement.lang = current
      }
    },
  )

  const setAppearancePreference = (
    pref: AppearancePreference,
    options: { animate?: boolean; persist?: boolean } = {},
  ) => {
    const prevResolved = mode()
    const nextResolved = resolveAppearance(pref, systemDark())
    if (options.animate && prevResolved !== nextResolved) {
      triggerThemeTransition()
    }
    setAppearancePrefSignal(pref)
    writeCachedAppearancePreference(pref)
    if (options.persist) {
      deps.onPersistAppearance?.(pref)
    }
  }

  const setLanguagePreference = (pref: LanguagePreference, options: { persist?: boolean } = {}) => {
    setLanguagePrefSignal(pref)
    writeCachedLanguagePreference(pref)
    if (options.persist) {
      deps.onPersistLanguage?.(pref)
    }
  }

  const updateTargetRowHeight = (height: number) => {
    const clamped = clampTargetRowHeight(height)
    setTargetRowHeightSignal(clamped)
    writeViewPrefs({ targetRowHeight: clamped })
  }

  const updateSidebarCollapsed = (next: boolean) => {
    setSidebarCollapsedSignal(next)
    writeViewPrefs({ sidebarCollapsed: next })
  }

  const selectedAssetIds = createMemo(() => selection().ids)
  const selectedCount = createMemo(() => selection().ids.size)
  const hasSelection = createMemo(() => selection().ids.size > 0)
  const isMultiSelect = createMemo(() => selection().ids.size > 1)
  const primarySelectedAssetId = createMemo(() => getPrimarySelectedId(selection()))
  const selectionAnchorId = createMemo(() => selection().anchorId)
  const selectionLeadId = createMemo(() => selection().leadId)

  const lightboxOpen = createMemo(() => lightboxAssetId() !== null)
  const showTrafficLightInset = createMemo(() =>
    shouldReserveTrafficLights({ isMac: isMac(), isFullscreen: isFullscreen() }),
  )
  const sidebarOpenOnDesktop = createMemo(() => !isCompact() && !sidebarCollapsed())
  const showTopBarSidebarToggle = createMemo(() => isCompact() || sidebarCollapsed())

  const start = () => {
    const mediaQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(COMPACT_SIDEBAR_QUERY)
        : null
    if (mediaQuery) {
      setIsCompact(mediaQuery.matches)
    }
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setIsCompact(e.matches)
      if (!e.matches) {
        setDrawerOpen(false)
      }
    }
    mediaQuery?.addEventListener('change', handleMediaChange)

    const inspectorQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(COMPACT_INSPECTOR_QUERY)
        : null
    if (inspectorQuery) {
      setIsCompactInspector(inspectorQuery.matches)
    }
    const handleInspectorChange = (e: MediaQueryListEvent) => {
      setIsCompactInspector(e.matches)
    }
    inspectorQuery?.addEventListener('change', handleInspectorChange)

    const unsubChrome = subscribeWindowChrome({
      onMacChange: setIsMac,
      onFullscreenChange: setIsFullscreen,
      onFocusChange: setWindowFocused,
      onSystemThemeChange: setSystemDark,
    })

    const handleLanguageChange = () => {
      setSystemLanguage(detectSystemLanguage())
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('languagechange', handleLanguageChange)
    }

    return () => {
      mediaQuery?.removeEventListener('change', handleMediaChange)
      inspectorQuery?.removeEventListener('change', handleInspectorChange)
      unsubChrome()
      if (typeof window !== 'undefined') {
        window.removeEventListener('languagechange', handleLanguageChange)
      }
    }
  }

  return {
    appearancePreference,
    systemDark,
    mode,
    setAppearancePreference,
    toggleMode: () => {
      const next: AppearancePreference = mode() === 'dark' ? 'light' : 'dark'
      setAppearancePreference(next, { animate: true, persist: true })
    },
    languagePreference,
    systemLanguage,
    locale,
    setLanguagePreference,
    showGallery,
    setShowGallery,
    selection,
    selectedAssetIds,
    selectedCount,
    hasSelection,
    isMultiSelect,
    primarySelectedAssetId,
    selectionAnchorId,
    selectionLeadId,
    selectSingleAsset: (id: number | null) => {
      if (id === null) {
        setSelection((cur) => (cur.ids.size === 0 ? cur : clearSelection()))
        return
      }
      setSelection(selectSingle(id))
    },
    toggleSelectAsset: (id: number) => {
      setSelection((cur) => toggleSelect(cur, id))
    },
    selectRangeToAsset: (id: number, orderedIds: readonly number[], additive = false) => {
      setSelection((cur) => selectRangeTo(cur, id, orderedIds, additive))
    },
    selectAllAssets: (orderedIds: readonly number[]) => {
      setSelection((cur) => selectAll(cur, orderedIds))
    },
    clearSelection: () => {
      setSelection((cur) => (cur.ids.size === 0 ? cur : clearSelection()))
    },
    reconcileSelection: (orderedIds: readonly number[]) => {
      setSelection((cur) => reconcileSelection(cur, orderedIds))
    },
    lightboxAssetId,
    lightboxOpen,
    lightboxChromeHidden,
    openLightbox: (id: number, options?: { fromSpaceKey?: boolean }) => {
      spaceOpenedAtTs = options?.fromSpaceKey ? Date.now() : null
      setPeekAssetId(null)
      setCompareAssetIds([])
      setSelection(selectSingle(id))
      setLightboxAssetId(id)
      setLightboxChromeHidden(false)
      setLightboxInspectorOpen(false)
    },
    consumeSpaceHeldClose: () => {
      const openedAt = spaceOpenedAtTs
      spaceOpenedAtTs = null
      return openedAt !== null && Date.now() - openedAt >= 240
    },
    selectLightboxAsset: (id: number) => {
      if (lightboxAssetId() === null) {
        return
      }
      spaceOpenedAtTs = null
      setSelection(selectSingle(id))
      setLightboxAssetId(id)
    },
    closeLightbox: () => {
      spaceOpenedAtTs = null
      setLightboxAssetId(null)
      setLightboxChromeHidden(false)
      setLightboxInspectorOpen(false)
    },
    toggleLightboxChrome: () => {
      if (lightboxAssetId() === null) {
        return
      }
      setLightboxChromeHidden((prev) => !prev)
    },
    peekAssetId,
    peekOpen: () => peekAssetId() !== null,
    openPeek: (id: number) => {
      setSelection(selectSingle(id))
      setPeekAssetId(id)
    },
    closePeek: () => {
      setPeekAssetId(null)
    },
    compareAssetIds,
    compareOpen: () => compareAssetIds().length >= 2,
    openCompare: (ids: readonly number[]) => {
      const clamped = ids.slice(0, 4)
      if (clamped.length >= 2) {
        setPeekAssetId(null)
        setLightboxAssetId(null)
        setCompareAssetIds(clamped)
      }
    },
    closeCompare: () => {
      setCompareAssetIds([])
    },
    hapticsEnabled,
    setHapticsEnabled: (enabled: boolean) => {
      setHapticsEnabledSignal(enabled)
      writeViewPrefs({ hapticsEnabled: enabled })
    },
    soundEffectsEnabled,
    setSoundEffectsEnabled: (enabled: boolean) => {
      setSoundEffectsEnabledSignal(enabled)
      writeViewPrefs({ soundEffectsEnabled: enabled })
    },
    triggerHapticDetent: (pattern: HapticPattern) => {
      triggerDetent(pattern, hapticsEnabled())
    },
    collectionViewMode,
    setCollectionViewMode: (nextMode: CollectionViewMode) => {
      setCollectionViewModeSignal(nextMode)
      writeViewPrefs({ collectionViewMode: nextMode })
    },
    galleryFrameTemplate,
    setGalleryFrameTemplate: (template: FrameTemplate) => {
      setGalleryFrameTemplateSignal(template)
      writeViewPrefs({ galleryFrameTemplate: template })
    },
    targetRowHeight,
    setTargetRowHeight: updateTargetRowHeight,
    stepDensity: (direction: -1 | 1) => {
      triggerDetent('level', hapticsEnabled())
      if (densityStepper) {
        densityStepper(direction)
        return
      }
      setTargetRowHeightSignal((prev) => {
        const next = clampTargetRowHeight(stepTargetRowHeightFallback(prev, direction))
        writeViewPrefs({ targetRowHeight: next })
        return next
      })
    },
    registerDensityStepper: (stepper: ((direction: -1 | 1) => void) | null) => {
      densityStepper = stepper
    },
    registerViewSwapHooks: (hooks: ViewSwapHooks | null) => {
      viewSwapHooks = hooks
    },
    prepareViewSwap: () => {
      viewSwapHooks?.prepare()
    },
    cancelViewSwap: () => {
      viewSwapHooks?.cancel()
    },
    registerGridBridgeHooks: (hooks: GridBridgeHooks | null) => {
      gridBridgeHooks = hooks
    },
    getGridTileRect: (uuid: string) => gridBridgeHooks?.getTileRect(uuid) ?? null,
    ensureGridAssetVisible: (assetId: number) => {
      gridBridgeHooks?.ensureAssetVisible(assetId)
    },
    captureGridScrollBookmark: () => gridBridgeHooks?.captureScrollBookmark() ?? null,
    prepareGridFilterTransition: (mode: 'anchor' | 'restore', restoreBookmark?: GridScrollBookmark | null) => {
      gridBridgeHooks?.prepareFilterTransition({
        mode,
        prevScrollTop: 0,
        visibleAnchors: [],
        restoreBookmark: restoreBookmark ?? null,
      })
    },
    setPendingMountScrollRestore: (bookmark: GridScrollBookmark | null) => {
      pendingMountScrollRestore = bookmark
    },
    consumePendingMountScrollRestore: () => {
      const next = pendingMountScrollRestore
      pendingMountScrollRestore = null
      return next
    },
    filterBarOpen,
    setFilterBarOpen,
    toggleFilterBar: () => setFilterBarOpen((prev) => !prev),
    registerSearchInputFocus: (fn: (() => void) | null) => {
      searchInputFocusFn = fn
    },
    focusSearchInput: () => {
      searchInputFocusFn?.()
    },
    showBadges,
    toggleBadges: () => {
      setShowBadges((prev) => {
        const next = !prev
        writeViewPrefs({ showBadges: next })
        return next
      })
    },
    sidebarCollapsed,
    setSidebarCollapsed: updateSidebarCollapsed,
    toggleSidebarCollapse: () => {
      updateSidebarCollapsed(!sidebarCollapsed())
    },
    drawerOpen,
    setDrawerOpen,
    closeDrawer: () => setDrawerOpen(false),
    toggleSidebar: () => {
      if (isCompact()) {
        setDrawerOpen((prev) => !prev)
      } else {
        updateSidebarCollapsed(!sidebarCollapsed())
      }
    },
    isCompact,
    isCompactInspector,
    browseInspectorOpen,
    toggleBrowseInspector: () => setBrowseInspectorOpen((prev) => !prev),
    closeBrowseInspector: () => setBrowseInspectorOpen(false),
    lightboxInspectorOpen,
    toggleLightboxInspector: () => {
      if (lightboxAssetId() === null) {
        return
      }
      if (lightboxChromeHidden()) {
        setLightboxChromeHidden(false)
        setLightboxInspectorOpen(true)
        return
      }
      setLightboxInspectorOpen((prev) => !prev)
    },
    closeLightboxInspector: () => setLightboxInspectorOpen(false),
    isMac,
    isFullscreen,
    windowFocused,
    showTrafficLightInset,
    sidebarOpenOnDesktop,
    showTopBarSidebarToggle,
    createLibOpen,
    setCreateLibOpen,
    tagEditorOpen,
    setTagEditorOpen,
    commandPaletteOpen,
    setCommandPaletteOpen: (open: boolean) => {
      if (!open) {
        pendingCommandPaletteQuery = ''
      }
      setCommandPaletteOpen(open)
    },
    toggleCommandPalette: () => {
      pendingCommandPaletteQuery = ''
      setCommandPaletteOpen((prev) => !prev)
    },
    openCommandPalette: (initialQuery = '') => {
      pendingCommandPaletteQuery = initialQuery
      setCommandPaletteOpen(true)
    },
    consumeCommandPaletteInitialQuery: () => {
      const q = pendingCommandPaletteQuery
      pendingCommandPaletteQuery = ''
      return q
    },
    shortcutsHelpOpen,
    setShortcutsHelpOpen,
    toggleShortcutsHelp: () => setShortcutsHelpOpen((prev) => !prev),
    settingsOpen,
    settingsSection,
    setSettingsSection,
    openSettings: (section?: SettingsSectionId | (string & {})) => {
      if (section !== undefined && section !== '') {
        setSettingsSection(normalizeSettingsSection(section))
      }
      setSettingsOpen(true)
    },
    closeSettings: () => setSettingsOpen(false),
    purgeCacheConfirmOpen,
    setPurgeCacheConfirmOpen,
    collectionPickerOpen: () => collectionPickerState().open,
    collectionPickerForQuickAdd: () => collectionPickerState().forQuickAdd,
    openCollectionPicker: (options?: { forQuickAdd?: boolean }) => {
      setCollectionPickerState({ open: true, forQuickAdd: Boolean(options?.forQuickAdd) })
    },
    closeCollectionPicker: () => {
      setCollectionPickerState({ open: false, forQuickAdd: false })
    },
    draggingCollection,
    setDraggingCollection,
    purgeMissingIds,
    setPurgeMissingIds,
    exportDialogTarget,
    exportDialogOpen: () => exportDialogTarget() !== null,
    openExportDialog: (target: ExportDialogTarget) => {
      setExportDialogTarget(target)
    },
    closeExportDialog: () => {
      setExportDialogTarget(null)
    },
    gridScrolled,
    setGridScrolled,
    topChromeHeight,
    setTopChromeHeight,
    start,
  }
}

export const WorkspaceContext = createContext<WorkspaceStore>()

export function useWorkspaceStore(): WorkspaceStore {
  return useContext(WorkspaceContext)
}
