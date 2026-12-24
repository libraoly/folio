import { createContext, createMemo, createSignal, createStore, useContext, type Accessor } from 'solid-js'
import { parseErrorNotice } from '@/lib/error'
import {
  areFiltersEqual,
  baseScopeKey,
  countActiveFacets,
  createFilterForScope,
  isFilterActive,
  normalizeFilterState,
  toggleFormat,
  togglePickStatus,
  toggleTagId,
  type AssetFilterState,
  type AssetStatusFilter,
  type BaseScope,
  type GridScrollBookmark,
  type PickStatusValue,
} from '@/lib/filter'
import {
  addRootDialog,
  batchRelocateMissingAssetsDialog,
  batchUpdateAssetTags,
  batchUpdateTriage,
  cancelPrewarm,
  createLibrary,
  createTag,
  deleteTag,
  getAppState,
  getAssetDetail,
  getSelectionTags,
  openLibraryDialog,
  prewarmRootThumbs,
  purgeMissingAssets,
  purgeThumbCache,
  queryAssets,
  relocateMissingAssetDialog,
  relocateRootDialog,
  removeRoot,
  renameTag,
  restoreAssetTags,
  restoreAssetsTriage,
  subscribeFolioEvents,
  switchLibrary,
  triggerScan,
  updateAssetExifOverride,
  updateAssetMetadata,
  type AppStateDTO,
  type AssetDTO,
  type AssetDetailDTO,
  type AssetFilterDTO,
  type AssetMetadataPatchDTO,
  type AssetTriageRestoreEntryDTO,
  type BatchAssetTagsRequestDTO,
  type BatchAssetTagsResultDTO,
  type BatchTriageRequestDTO,
  type BatchTriageResultDTO,
  type ExifOverridePatchDTO,
  type FolioEventHandlers,
  type FormatFacetDTO,
  type LibraryDTO,
  type PrewarmProgressDTO,
  type PurgeMissingResultDTO,
  type RelocateMissingResultDTO,
  type RootDTO,
  type ScanProgressDTO,
  type SelectionTagStateDTO,
  type TagDTO,
  type TagDeltaDTO,
  type TagRestoreOpDTO,
  type ThumbhashProgressDTO,
  type YearFacetDTO,
} from '@/platform/bindings'
import { isWailsRuntime } from '@/platform/runtime'
import { createAssetDetailController } from './assetDetail'
import { patchAssetsBatch, removeAssetsByIds } from './assetMerge'
import { subscribeLibraryEvents, type ScanOutcomeState } from './libraryEvents'
import {
  createLibrarySnapshotCoordinator,
  EMPTY_APP_STATE,
  EMPTY_FORMATS,
  EMPTY_LIBRARIES,
  EMPTY_PREWARM,
  EMPTY_ROOTS,
  EMPTY_SCAN_PROGRESS,
  EMPTY_TAGS,
  EMPTY_THUMBHASH,
  EMPTY_WARNINGS,
  EMPTY_YEARS,
  type QueryAssetsPromise,
} from './librarySnapshot'

export { EMPTY_APP_STATE }

export type TransientNoticeTone = 'default' | 'warn' | 'success'

export interface BatchNotice {
  seq: number
  title: string
  description?: string
  tone?: TransientNoticeTone
  duration?: number
  onUndo?: () => void
}

export interface ErrorNotice {
  seq: number
  title: string
  description?: string
  persistent: boolean
}

export interface LibraryStoreApi {
  isWailsRuntime: () => boolean
  getAppState: () => Promise<AppStateDTO>
  queryAssets: (filter: AssetFilterDTO) => QueryAssetsPromise
  getAssetDetail: (assetID: number) => Promise<AssetDetailDTO>
  updateAssetMetadata: (assetID: number, patch: AssetMetadataPatchDTO) => Promise<AssetDetailDTO>
  updateAssetExifOverride: (assetID: number, patch: ExifOverridePatchDTO) => Promise<AssetDetailDTO>
  batchUpdateTriage: (req: BatchTriageRequestDTO) => Promise<BatchTriageResultDTO>
  restoreAssetsTriage: (entries: AssetTriageRestoreEntryDTO[]) => Promise<void>
  relocateMissingAssetDialog: (assetID: number) => Promise<RelocateMissingResultDTO | null>
  batchRelocateMissingAssetsDialog: (assetIDs: number[]) => Promise<RelocateMissingResultDTO | null>
  purgeMissingAssets: (assetIDs: number[]) => Promise<PurgeMissingResultDTO>
  createTag: (name: string) => Promise<TagDTO>
  renameTag: (tagID: number, name: string) => Promise<TagDTO>
  deleteTag: (tagID: number) => Promise<void>
  getSelectionTags: (assetIDs: number[]) => Promise<SelectionTagStateDTO[]>
  batchUpdateAssetTags: (req: BatchAssetTagsRequestDTO) => Promise<BatchAssetTagsResultDTO>
  restoreAssetTags: (ops: TagRestoreOpDTO[]) => Promise<TagDTO[]>
  switchLibrary: (dir: string) => Promise<AppStateDTO>
  createLibrary: (name: string, useCustomDir: boolean) => Promise<AppStateDTO | null>
  openLibraryDialog: () => Promise<AppStateDTO | null>
  addRootDialog: () => Promise<AppStateDTO | null>
  relocateRootDialog: (rootID: number) => Promise<AppStateDTO | null>
  removeRoot: (rootID: number) => Promise<AppStateDTO>
  triggerScan: (rootIDs?: number[]) => Promise<void>
  prewarmRootThumbs: (rootID: number) => Promise<void>
  cancelPrewarm: () => Promise<void>
  purgeThumbCache: () => Promise<void>
  subscribeFolioEvents: (handlers: FolioEventHandlers) => () => void
}

const defaultApi: LibraryStoreApi = {
  isWailsRuntime,
  getAppState,
  queryAssets,
  getAssetDetail,
  updateAssetMetadata,
  updateAssetExifOverride,
  batchUpdateTriage,
  restoreAssetsTriage,
  relocateMissingAssetDialog,
  batchRelocateMissingAssetsDialog,
  purgeMissingAssets,
  createTag,
  renameTag,
  deleteTag,
  getSelectionTags,
  batchUpdateAssetTags,
  restoreAssetTags,
  switchLibrary,
  createLibrary,
  openLibraryDialog,
  addRootDialog,
  relocateRootDialog,
  removeRoot,
  triggerScan,
  prewarmRootThumbs,
  cancelPrewarm,
  purgeThumbCache,
  subscribeFolioEvents,
}

export interface LibraryStoreDeps {
  api?: Partial<LibraryStoreApi>
  onViewWillChange?: () => void
  onViewSwapFailed?: () => void
  onViewReset?: () => void
  onCaptureScrollBookmark?: () => GridScrollBookmark | null
  onPrepareFilterTransition?: (mode: 'anchor' | 'restore', restoreBookmark?: GridScrollBookmark | null) => void
  onScheduleMountScrollRestore?: (bookmark: GridScrollBookmark | null) => void
}

export type ScanOutcome = ScanOutcomeState

export interface LibraryStore {
  wailsConnected: Accessor<boolean>
  appState: Accessor<AppStateDTO>
  scanProgress: Accessor<ScanProgressDTO>
  prewarm: Accessor<PrewarmProgressDTO>
  thumbhashProgress: Accessor<ThumbhashProgressDTO>
  prewarmCancelSeq: Accessor<number>
  lastScanOutcome: Accessor<ScanOutcome>
  assets: Accessor<AssetDTO[]>
  thumbhashById: Readonly<Record<number, string>>
  detailById: Readonly<Record<number, AssetDetailDTO>>
  detailLoadingId: Accessor<number | null>
  baseScope: Accessor<BaseScope>
  filter: Accessor<AssetFilterState>
  selectedRootId: Accessor<number>
  selectedTagId: Accessor<number>
  hasActiveFilters: Accessor<boolean>
  activeFacetCount: Accessor<number>
  queryLoading: Accessor<boolean>
  formatFacets: Accessor<FormatFacetDTO[]>
  yearFacets: Accessor<YearFacetDTO[]>
  baseViewTotalCount: Accessor<number>
  thumbEpoch: Accessor<number>
  retryFailedEpoch: Accessor<number>
  busy: Accessor<boolean>
  addingRoot: Accessor<boolean>
  errorNotice: Accessor<ErrorNotice | null>
  batchNotice: Accessor<BatchNotice | null>
  activeLibrary: Accessor<LibraryDTO>
  activeLibraryUUID: Accessor<string>
  viewKey: Accessor<string>
  isScanning: Accessor<boolean>
  totalOnline: Accessor<number>
  totalMissing: Accessor<number>
  activeRoots: Accessor<RootDTO[]>
  tags: Accessor<TagDTO[]>
  hasRoots: Accessor<boolean>
  registeredLibraries: Accessor<LibraryDTO[]>
  activeWarnings: Accessor<string[]>
  currentViewTitle: Accessor<string>
  currentViewScanning: Accessor<boolean>
  start: () => () => void
  refreshData: () => Promise<void>
  selectRoot: (rootID: number) => void
  selectTag: (tagID: number) => void
  selectMissing: () => void
  setSearchQuery: (query: string) => void
  setFilterRootId: (rootID: number) => void
  setFilterAssetStatus: (status: AssetStatusFilter) => void
  toggleFilterFormat: (format: string) => void
  clearFilterFormats: () => void
  setFilterMinRating: (minRating: number) => void
  toggleFilterPickStatus: (status: PickStatusValue) => void
  clearFilterPickStatuses: () => void
  toggleFilterTagId: (tagID: number) => void
  clearFilterTags: () => void
  setFilterCaptureYear: (year: number) => void
  clearFilters: () => void
  switchLibrary: (dir: string) => void
  createLibrary: (name: string, useCustomDir: boolean) => Promise<boolean>
  openLibraryDialog: () => void
  addRoot: () => void
  relocateRoot: (rootID: number) => void
  removeRoot: (rootID: number) => Promise<boolean>
  rescan: (rootIDs?: number[]) => void
  prewarmRoot: (rootID: number) => void
  cancelPrewarm: () => void
  purgeCache: () => void
  dismissWarnings: () => void
  dismissError: () => void
  dismissBatchNotice: () => void
  loadAssetDetail: (assetID: number, options?: { force?: boolean }) => Promise<AssetDetailDTO | null>
  setAssetRating: (assetID: number, rating: number) => void
  setAssetPickStatus: (assetID: number, pickStatus: 'none' | 'pick' | 'reject') => void
  applyRating: (assetIDs: readonly number[], rating: number) => void
  applyPickStatus: (assetIDs: readonly number[], pickStatus: 'none' | 'pick' | 'reject') => void
  updateAssetTextMetadata: (
    assetID: number,
    patch: { title?: string; caption?: string; alt?: string },
  ) => Promise<boolean>
  updateAssetExifOverride: (assetID: number, patch: ExifOverridePatchDTO) => Promise<boolean>
  createTag: (name: string) => Promise<TagDTO | null>
  renameTag: (tagID: number, name: string) => Promise<TagDTO | null>
  deleteTag: (tagID: number) => Promise<boolean>
  getSelectionTags: (assetIDs: readonly number[]) => Promise<SelectionTagStateDTO[]>
  batchUpdateAssetTags: (
    assetIDs: readonly number[],
    addNames: readonly string[],
    removeTagIDs: readonly number[],
  ) => Promise<BatchAssetTagsResultDTO | null>
  relocateMissingAssets: (assetIDs: readonly number[]) => Promise<void>
  purgeMissingAssets: (assetIDs: readonly number[]) => Promise<boolean>
}

export function createLibraryStore(deps: LibraryStoreDeps = {}): LibraryStore {
  const api: LibraryStoreApi = { ...defaultApi, ...deps.api }

  const [wailsConnected, setWailsConnected] = createSignal(api.isWailsRuntime())
  const [appState, setAppState] = createSignal<AppStateDTO>(EMPTY_APP_STATE)
  const [scanProgress, setScanProgress] = createSignal<ScanProgressDTO>(EMPTY_SCAN_PROGRESS, {
    equals: (a, b) => a.active === b.active && a.scanned === b.scanned && a.total === b.total,
  })
  const [prewarm, setPrewarm] = createSignal<PrewarmProgressDTO>(EMPTY_PREWARM, {
    equals: (a, b) =>
      a.active === b.active && a.manual === b.manual && a.completed === b.completed && a.total === b.total,
  })
  const [thumbhashProgress, setThumbhashProgress] = createSignal<ThumbhashProgressDTO>(EMPTY_THUMBHASH, {
    equals: (a, b) => a.active === b.active && a.completed === b.completed && a.total === b.total,
  })
  const [prewarmCancelSeq, setPrewarmCancelSeq] = createSignal(0)
  const [lastScanOutcome, setLastScanOutcome] = createSignal<ScanOutcome>({ seq: 0, libraryUuid: '', ok: true })
  const [assets, setAssets] = createSignal<AssetDTO[]>([])
  const [thumbhashById, setThumbhashById] = createStore<Record<number, string>>({})
  const [baseScope, setBaseScope] = createSignal<BaseScope>({ kind: 'all' })
  const [filter, setFilter] = createSignal<AssetFilterState>(createFilterForScope({ kind: 'all' }))
  const [queryLoading, setQueryLoading] = createSignal(false)
  const [thumbEpoch, setThumbEpoch] = createSignal(0)
  const [retryFailedEpoch, setRetryFailedEpoch] = createSignal(0)
  const [busy, setBusy] = createSignal(false)
  const [addingRoot, setAddingRoot] = createSignal(false)
  const [warningsDismissed, setWarningsDismissed] = createSignal(false)
  const [errorNotice, setErrorNotice] = createSignal<ErrorNotice | null>(null)
  const [batchNotice, setBatchNotice] = createSignal<BatchNotice | null>(null)
  let batchNoticeSeq = 0
  let errorNoticeSeq = 0

  const emitNotice = (notice: Omit<BatchNotice, 'seq'>) => {
    batchNoticeSeq += 1
    setBatchNotice({ seq: batchNoticeSeq, ...notice })
  }

  const reportError = (err: unknown, options?: { persistent?: boolean }) => {
    const parsed = parseErrorNotice(err, options)
    errorNoticeSeq += 1
    setErrorNotice({ seq: errorNoticeSeq, ...parsed })
  }

  const activeLibrary = createMemo(() => appState().activeLibrary, {
    equals: (a, b) => a.uuid === b.uuid && a.name === b.name && a.dir === b.dir && a.active === b.active,
  })
  const activeLibraryUUID = createMemo(() => activeLibrary().uuid)
  const selectedRootId = createMemo(() => {
    const scope = baseScope()
    return scope.kind === 'root' ? scope.rootId : 0
  })
  const selectedTagId = createMemo(() => {
    const scope = baseScope()
    return scope.kind === 'tag' ? scope.tagId : 0
  })
  const viewKey = createMemo(() => `${activeLibraryUUID()}:${baseScopeKey(baseScope())}`)
  const hasActiveFilters = createMemo(() => isFilterActive(filter(), baseScope()))
  const activeFacetCount = createMemo(() => countActiveFacets(filter(), baseScope()))
  const isScanning = createMemo(() => appState().scanning)
  const totalOnline = createMemo(() => appState().totalOnline)
  const totalMissing = createMemo(() => appState().totalMissing)
  const activeRoots = createMemo(() => appState().roots ?? EMPTY_ROOTS)
  const tags = createMemo(() => appState().tags ?? EMPTY_TAGS)
  const formatFacets = createMemo(() => appState().formats ?? EMPTY_FORMATS)
  const yearFacets = createMemo(() => appState().years ?? EMPTY_YEARS)
  const hasRoots = createMemo(() => activeRoots().length > 0)
  const registeredLibraries = createMemo(() => appState().libraries ?? EMPTY_LIBRARIES)
  const activeWarnings = createMemo(() =>
    warningsDismissed() ? EMPTY_WARNINGS : (appState().warnings ?? EMPTY_WARNINGS),
  )

  const baseViewTotalCount = createMemo(() => {
    const scope = baseScope()
    if (scope.kind === 'root') {
      const root = activeRoots().find((r) => r.id === scope.rootId)
      return root ? root.onlineCount + root.missingCount : 0
    }
    if (scope.kind === 'tag') {
      const tag = tags().find((t) => t.id === scope.tagId)
      return tag ? tag.assetCount : 0
    }
    return totalOnline() + totalMissing()
  })

  const currentViewTitle = createMemo(() => {
    const scope = baseScope()
    if (scope.kind === 'tag') {
      const tag = tags().find((t) => t.id === scope.tagId)
      return tag?.name || 'Tag'
    }
    if (scope.kind === 'root') {
      const found = activeRoots().find((r) => r.id === scope.rootId)
      return found?.label || 'Folder'
    }
    return 'All Photos'
  })

  const currentViewScanning = createMemo(() => {
    const scope = baseScope()
    if (scope.kind === 'tag') {
      return false
    }
    if (scope.kind === 'all') {
      return isScanning()
    }
    return activeRoots().some((r) => r.id === scope.rootId && r.scanning)
  })

  let actionInFlight = false
  let currentBaseScope: BaseScope = { kind: 'all' }
  let currentFilter: AssetFilterState = createFilterForScope(currentBaseScope)
  let preFilterBookmark: GridScrollBookmark | null = null

  const updateBaseScope = (nextScope: BaseScope) => {
    currentBaseScope = nextScope
    setBaseScope(nextScope)
  }

  const updateFilter = (nextFilter: AssetFilterState) => {
    currentFilter = nextFilter
    setFilter(nextFilter)
  }

  const clearPreFilterBookmark = () => {
    preFilterBookmark = null
  }

  const resetThumbhashOverrides = () => {
    setThumbhashById((draft) => {
      for (const key of Object.keys(draft)) {
        delete draft[Number(key)]
      }
    })
  }

  const detail = createAssetDetailController({
    api,
    getAssets: assets,
    setAssets,
    activeLibraryUUID,
    reportError,
  })

  const snapshot = createLibrarySnapshotCoordinator({
    api,
    getAppState: appState,
    setAppState,
    setScanProgress,
    setPrewarm,
    setThumbhashProgress,
    getAssets: assets,
    setAssets,
    setQueryLoading,
    getBaseScope: () => currentBaseScope,
    updateBaseScope,
    getFilter: () => currentFilter,
    updateFilter,
    clearPreFilterBookmark,
    setWailsConnected,
    setWarningsDismissed,
    reportError,
    resetThumbhashOverrides,
    resetDetailCache: detail.resetDetailCache,
    syncConfirmedAssets: detail.syncConfirmedAssets,
    onViewWillChange: deps.onViewWillChange,
    onViewSwapFailed: deps.onViewSwapFailed,
    onViewReset: deps.onViewReset,
    onPrepareFilterTransition: deps.onPrepareFilterTransition,
    onScheduleMountScrollRestore: deps.onScheduleMountScrollRestore,
  })

  const applyFilterChange = (nextRaw: AssetFilterState) => {
    const next = normalizeFilterState(nextRaw)
    if (areFiltersEqual(next, currentFilter)) {
      return
    }
    const wasActive = isFilterActive(currentFilter, currentBaseScope)
    const willBeActive = isFilterActive(next, currentBaseScope)

    if (!wasActive && willBeActive) {
      preFilterBookmark = deps.onCaptureScrollBookmark?.() ?? null
    }

    updateFilter(next)

    if (wasActive && !willBeActive) {
      const restoreBookmark = preFilterBookmark
      preFilterBookmark = null
      void snapshot.queryFilteredAssets(next, { mode: 'restore', restoreBookmark })
      return
    }

    void snapshot.queryFilteredAssets(next, { mode: 'anchor' })
  }

  const runAction = async (fn: () => Promise<boolean | void>): Promise<boolean> => {
    if (actionInFlight) {
      return false
    }
    actionInFlight = true
    setBusy(true)
    setErrorNotice(null)
    try {
      const result = await fn()
      return result !== false
    } catch (err) {
      reportError(err)
      return false
    } finally {
      actionInFlight = false
      setBusy(false)
    }
  }

  const start = () => {
    void snapshot.refreshData()

    return subscribeLibraryEvents({
      subscribeFolioEvents: api.subscribeFolioEvents,
      getActiveLibraryUUID: () => appState().activeLibrary.uuid,
      getFilterRootId: () => currentFilter.rootId,
      isRestrictedView: () => currentBaseScope.kind === 'tag' || isFilterActive(currentFilter, currentBaseScope),
      setAssets,
      setScanProgress,
      setAppState,
      setThumbhashProgress,
      setThumbhashById,
      setLastScanOutcome,
      reportScanError: (notice) => {
        errorNoticeSeq += 1
        setErrorNotice({ seq: errorNoticeSeq, ...notice, persistent: true })
      },
      emitScanWarning: (notice) => emitNotice({ ...notice, tone: 'warn', duration: 5500 }),
      bumpRetryFailedEpoch: () => setRetryFailedEpoch((n) => n + 1),
      handleIncomingScanAssets: detail.handleIncomingScanAssets,
      snapshot,
    })
  }

  const applyRating = (assetIDs: readonly number[], rating: number) => {
    if (rating < 0 || rating > 5) {
      return
    }
    detail.runBatchTriage(assetIDs, { rating }, (prevEntries) => {
      const title =
        rating === 0
          ? `Cleared rating on ${prevEntries.length} photos`
          : `Rated ${prevEntries.length} photos ${rating}★`
      emitNotice({ title, onUndo: () => detail.restoreBatchTriage(prevEntries) })
    })
  }

  const applyPickStatus = (assetIDs: readonly number[], pickStatus: 'none' | 'pick' | 'reject') => {
    detail.runBatchTriage(assetIDs, { pickStatus }, (prevEntries) => {
      const verb = pickStatus === 'pick' ? 'Picked' : pickStatus === 'reject' ? 'Rejected' : 'Cleared flag on'
      emitNotice({
        title: `${verb} ${prevEntries.length} photos`,
        onUndo: () => detail.restoreBatchTriage(prevEntries),
      })
    })
  }

  const swapScope = (nextScope: BaseScope) => {
    const nextFilter = createFilterForScope(nextScope)
    if (
      currentBaseScope.kind === nextScope.kind &&
      baseScopeKey(currentBaseScope) === baseScopeKey(nextScope) &&
      areFiltersEqual(currentFilter, nextFilter)
    ) {
      return
    }
    clearPreFilterBookmark()
    deps.onViewWillChange?.()
    updateBaseScope(nextScope)
    updateFilter(nextFilter)
    deps.onViewReset?.()
    void snapshot.refreshData({ isViewSwap: true, scope: nextScope, filter: nextFilter })
  }

  return {
    wailsConnected,
    appState,
    scanProgress,
    prewarm,
    thumbhashProgress,
    prewarmCancelSeq,
    lastScanOutcome,
    assets,
    thumbhashById,
    detailById: detail.detailById,
    detailLoadingId: detail.detailLoadingId,
    baseScope,
    filter,
    selectedRootId,
    selectedTagId,
    hasActiveFilters,
    activeFacetCount,
    queryLoading,
    formatFacets,
    yearFacets,
    baseViewTotalCount,
    thumbEpoch,
    retryFailedEpoch,
    busy,
    addingRoot,
    errorNotice,
    batchNotice,
    activeLibrary,
    activeLibraryUUID,
    viewKey,
    isScanning,
    totalOnline,
    totalMissing,
    activeRoots,
    tags,
    hasRoots,
    registeredLibraries,
    activeWarnings,
    currentViewTitle,
    currentViewScanning,
    start,
    refreshData: () => snapshot.refreshData(),
    selectRoot: (rootID: number) => swapScope(rootID > 0 ? { kind: 'root', rootId: rootID } : { kind: 'all' }),
    selectTag: (tagID: number) => {
      if (tagID <= 0) {
        return
      }
      swapScope({ kind: 'tag', tagId: tagID })
    },
    selectMissing: () => {
      const nextScope: BaseScope = { kind: 'all' }
      const nextFilter: AssetFilterState = { ...createFilterForScope(nextScope), status: 'missing' }
      if (currentBaseScope.kind === 'all' && areFiltersEqual(currentFilter, nextFilter)) {
        return
      }
      if (currentBaseScope.kind === 'all') {
        applyFilterChange(nextFilter)
        return
      }
      clearPreFilterBookmark()
      deps.onViewWillChange?.()
      updateBaseScope(nextScope)
      updateFilter(nextFilter)
      deps.onViewReset?.()
      void snapshot.refreshData({ isViewSwap: true, scope: nextScope, filter: nextFilter })
    },
    setSearchQuery: (query: string) => applyFilterChange({ ...currentFilter, query }),
    setFilterRootId: (rootID: number) => applyFilterChange({ ...currentFilter, rootId: rootID > 0 ? rootID : 0 }),
    setFilterAssetStatus: (status: AssetStatusFilter) =>
      applyFilterChange({
        ...currentFilter,
        status: currentFilter.status === status ? '' : status,
      }),
    toggleFilterFormat: (format: string) =>
      applyFilterChange({ ...currentFilter, formats: toggleFormat(currentFilter.formats, format) }),
    clearFilterFormats: () => applyFilterChange({ ...currentFilter, formats: [] }),
    setFilterMinRating: (minRating: number) =>
      applyFilterChange({
        ...currentFilter,
        minRating: currentFilter.minRating === minRating ? 0 : minRating,
      }),
    toggleFilterPickStatus: (status: PickStatusValue) =>
      applyFilterChange({ ...currentFilter, pickStatuses: togglePickStatus(currentFilter.pickStatuses, status) }),
    clearFilterPickStatuses: () => applyFilterChange({ ...currentFilter, pickStatuses: [] }),
    toggleFilterTagId: (tagID: number) =>
      applyFilterChange({ ...currentFilter, tagIds: toggleTagId(currentFilter.tagIds, tagID) }),
    clearFilterTags: () => applyFilterChange({ ...currentFilter, tagIds: [] }),
    setFilterCaptureYear: (year: number) =>
      applyFilterChange({
        ...currentFilter,
        captureYear: currentFilter.captureYear === year ? 0 : year,
      }),
    clearFilters: () => applyFilterChange(createFilterForScope(currentBaseScope)),
    switchLibrary: (dir: string) => {
      setBatchNotice(null)
      void runAction(() => snapshot.applyLibrarySwitchSnapshot(() => api.switchLibrary(dir), { preBuffer: true }))
    },
    createLibrary: async (name: string, useCustomDir: boolean) => {
      setBatchNotice(null)
      return await runAction(() =>
        snapshot.applyLibrarySwitchSnapshot(() => api.createLibrary(name, useCustomDir), { preBuffer: !useCustomDir }),
      )
    },
    openLibraryDialog: () => {
      setBatchNotice(null)
      void runAction(() => snapshot.applyLibrarySwitchSnapshot(() => api.openLibraryDialog(), { preBuffer: false }))
    },
    addRoot: () => {
      void runAction(async () => {
        setAddingRoot(true)
        let next: AppStateDTO | null
        try {
          next = await api.addRootDialog()
        } finally {
          setAddingRoot(false)
        }
        if (next === null) {
          return false
        }
        return await snapshot.applyRootListAssetsSnapshot(next)
      })
    },
    relocateRoot: (rootID: number) => {
      void runAction(async () => {
        const next = await api.relocateRootDialog(rootID)
        if (next === null) {
          return false
        }
        return await snapshot.applyRootListAssetsSnapshot(next)
      })
    },
    removeRoot: async (rootID: number) => {
      return await runAction(() => snapshot.applyRemoveRootSnapshot(rootID, api.removeRoot))
    },
    rescan: (rootIDs: number[] = []) => {
      void runAction(async () => {
        await api.triggerScan(rootIDs)
      })
    },
    prewarmRoot: (rootID: number) => {
      void runAction(async () => {
        await api.prewarmRootThumbs(rootID)
      })
    },
    cancelPrewarm: () => {
      setPrewarmCancelSeq((n) => n + 1)
      void runAction(async () => {
        await api.cancelPrewarm()
      })
    },
    purgeCache: () => {
      void runAction(async () => {
        await api.purgeThumbCache()
        setThumbEpoch((n) => n + 1)
      })
    },
    dismissWarnings: () => setWarningsDismissed(true),
    dismissError: () => setErrorNotice(null),
    dismissBatchNotice: () => setBatchNotice(null),
    loadAssetDetail: detail.loadAssetDetail,
    setAssetRating: (assetID: number, rating: number) => applyRating([assetID], rating),
    setAssetPickStatus: (assetID: number, pickStatus: 'none' | 'pick' | 'reject') =>
      applyPickStatus([assetID], pickStatus),
    applyRating,
    applyPickStatus,
    updateAssetTextMetadata: detail.updateAssetTextMetadata,
    updateAssetExifOverride: async (assetID: number, patch: ExifOverridePatchDTO) => {
      const ok = await detail.updateAssetExifOverride(assetID, patch)
      if (ok && patch.field === 'captured_at') {
        void snapshot.refreshAppStateOnly()
      }
      return ok
    },
    createTag: async (name: string) => {
      setErrorNotice(null)
      try {
        const created = await api.createTag(name)
        const nextTags = await api.getAppState().then((s) => s.tags ?? EMPTY_TAGS)
        setAppState((prev) => ({ ...prev, tags: nextTags }))
        return created
      } catch (err) {
        reportError(err)
        return null
      }
    },
    renameTag: async (tagID: number, name: string) => {
      setErrorNotice(null)
      try {
        const updated = await api.renameTag(tagID, name)
        setAppState((prev) => ({
          ...prev,
          tags: (prev.tags ?? []).map((t) => (t.id === tagID ? updated : t)),
        }))
        detail.renameTagInCachedDetails(tagID, updated.name)
        return updated
      } catch (err) {
        reportError(err)
        return null
      }
    },
    deleteTag: async (tagID: number) => {
      setErrorNotice(null)
      try {
        await api.deleteTag(tagID)
        setAppState((prev) => ({
          ...prev,
          tags: (prev.tags ?? []).filter((t) => t.id !== tagID),
        }))
        detail.removeTagInCachedDetails(tagID)
        if (currentBaseScope.kind === 'tag' && currentBaseScope.tagId === tagID) {
          swapScope({ kind: 'all' })
        } else if (currentFilter.tagIds.includes(tagID)) {
          applyFilterChange({
            ...currentFilter,
            tagIds: currentFilter.tagIds.filter((id) => id !== tagID),
          })
        }
        return true
      } catch (err) {
        reportError(err)
        return false
      }
    },
    getSelectionTags: async (assetIDs: readonly number[]) => {
      if (!api.isWailsRuntime() || assetIDs.length === 0) {
        return []
      }
      try {
        return await api.getSelectionTags([...assetIDs])
      } catch (err) {
        reportError(err)
        return []
      }
    },
    batchUpdateAssetTags: async (
      assetIDs: readonly number[],
      addNames: readonly string[],
      removeTagIDs: readonly number[],
    ) => {
      const uniqueIds = Array.from(new Set(assetIDs.filter((id) => id > 0)))
      if (uniqueIds.length === 0) {
        return null
      }
      setErrorNotice(null)
      try {
        const libUUID = activeLibraryUUID()
        const res = await api.batchUpdateAssetTags({
          assetIds: uniqueIds,
          addNames: [...addNames],
          removeTagIds: [...removeTagIDs],
        })
        if (activeLibraryUUID() !== libUUID) {
          return null
        }

        const added = res.added ?? []
        const removed = res.removed ?? []
        setAppState((prev) => ({ ...prev, tags: res.tags ?? [] }))
        detail.syncDetailTagDeltas(added, removed)

        if (currentFilter.tagIds.length > 0) {
          const activeTagSet = new Set(currentFilter.tagIds)
          const pruneIds = new Set<number>()
          for (const d of removed) {
            if (activeTagSet.has(d.tagId)) {
              for (const id of d.assetIds ?? []) {
                pruneIds.add(id)
              }
            }
          }
          if (pruneIds.size > 0) {
            setAssets((prev) => removeAssetsByIds(prev, pruneIds))
          }
        }

        if (uniqueIds.length > 1 && (added.length > 0 || removed.length > 0)) {
          const ops: TagRestoreOpDTO[] = []
          const undoAdded: TagDeltaDTO[] = []
          const undoRemoved: TagDeltaDTO[] = []
          for (const d of added) {
            if ((d.assetIds?.length ?? 0) > 0) {
              ops.push({ tagId: d.tagId, name: d.name, addAssetIds: [], removeAssetIds: d.assetIds })
              undoRemoved.push(d)
            }
          }
          for (const d of removed) {
            if ((d.assetIds?.length ?? 0) > 0) {
              ops.push({ tagId: d.tagId, name: d.name, addAssetIds: d.assetIds, removeAssetIds: [] })
              undoAdded.push(d)
            }
          }
          emitNotice({
            title: `Updated tags on ${uniqueIds.length} photos`,
            onUndo: () => {
              void (async () => {
                try {
                  const restoredTags = await api.restoreAssetTags(ops)
                  if (activeLibraryUUID() !== libUUID) {
                    return
                  }
                  setAppState((prev) => ({ ...prev, tags: restoredTags }))
                  detail.syncDetailTagDeltas(undoAdded, undoRemoved)
                  if (currentFilter.tagIds.some((tid) => ops.some((op) => op.tagId === tid))) {
                    void snapshot.queryFilteredAssets(currentFilter, { mode: 'anchor' })
                  }
                } catch (err) {
                  reportError(err)
                }
              })()
            },
          })
        }

        return res
      } catch (err) {
        reportError(err)
        return null
      }
    },
    relocateMissingAssets: async (assetIDs: readonly number[]) => {
      const missingIds = assets()
        .filter((a) => a.status === 'missing' && assetIDs.includes(a.id))
        .map((a) => a.id)
      if (missingIds.length === 0) {
        return
      }
      await runAction(async () => {
        const res =
          missingIds.length === 1
            ? await api.relocateMissingAssetDialog(missingIds[0])
            : await api.batchRelocateMissingAssetsDialog(missingIds)
        if (res === null) {
          return false
        }
        const relocated = res.relocated ?? []
        const unmatchedCount = res.unmatchedIds?.length ?? 0
        setAppState(res.state)
        if (relocated.length > 0) {
          if (currentFilter.status === 'missing') {
            const removeIds = new Set(relocated.filter((a) => a.status !== 'missing').map((a) => a.id))
            if (removeIds.size > 0) {
              setAssets((prev) => removeAssetsByIds(prev, removeIds))
            }
          } else {
            const updatedById = new Map(relocated.map((a) => [a.id, a]))
            setAssets((prev) => patchAssetsBatch(prev, updatedById))
          }
          detail.invalidateDetails(relocated.map((a) => a.id))
          setRetryFailedEpoch((n) => n + 1)
        }
        if (relocated.length > 0 && unmatchedCount > 0) {
          emitNotice({
            title: `Relocated ${relocated.length} photos`,
            description: `${unmatchedCount} selected ${unmatchedCount === 1 ? 'photo' : 'photos'} did not match.`,
            tone: 'warn',
          })
        } else if (relocated.length > 0) {
          emitNotice({
            title: `Relocated ${relocated.length} ${relocated.length === 1 ? 'photo' : 'photos'}`,
            tone: 'success',
          })
        } else {
          emitNotice({
            title: 'No matching files found',
            description: 'Select a folder containing the missing photos and try again.',
            tone: 'warn',
            duration: 5500,
          })
        }
        return true
      })
    },
    purgeMissingAssets: async (assetIDs: readonly number[]) => {
      const missingIds = assets()
        .filter((a) => a.status === 'missing' && assetIDs.includes(a.id))
        .map((a) => a.id)
      if (missingIds.length === 0) {
        return false
      }
      return await runAction(async () => {
        const res = await api.purgeMissingAssets(missingIds)
        const purged = res.purgedIds ?? []
        setAppState(res.state)
        if (purged.length > 0) {
          setAssets((prev) => removeAssetsByIds(prev, new Set(purged)))
          detail.invalidateDetails(purged)
          emitNotice({
            title: `Removed ${purged.length} missing ${purged.length === 1 ? 'entry' : 'entries'} from library`,
          })
        }
        return true
      })
    },
  }
}

export const LibraryContext = createContext<LibraryStore>()

export function useLibraryStore(): LibraryStore {
  return useContext(LibraryContext)
}
