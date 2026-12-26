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
  getMessages,
  localizeExportFailureReason,
  localizeStorageWarning,
  normalizeLanguagePreference,
  type AppLocale,
  type LanguagePreference,
} from '@/lib/i18n'
import { readTargetCollectionId, writeTargetCollectionId } from '@/lib/target-collection'
import { normalizeAppearancePreference, type AppearancePreference } from '@/lib/theme'
import {
  addAssetsToCollection,
  addRootDialog,
  addRootsFromPaths,
  batchRelocateMissingAssetsDialog,
  batchUpdateAssetTags,
  batchUpdateTriage,
  cancelExport,
  cancelPrewarm,
  checkExportConflicts,
  createCollection,
  createLibrary,
  createTag,
  deleteCollection,
  deleteTag,
  getAppState,
  getAssetDetail,
  getAssetPath,
  getExportCollectionPreview,
  getExportExifSummary,
  getSelectionCollections,
  getSelectionTags,
  inspectWatermarkLogo,
  listSystemFonts,
  openExportFolder,
  openLogDirectory,
  openLibraryDialog,
  pickExportDirectory,
  pickWatermarkLogo,
  prewarmRootThumbs,
  purgeMissingAssets,
  purgeThumbCache,
  queryAssets,
  relocateMissingAssetDialog,
  relocateRootDialog,
  removeAssetsFromCollection,
  removeRoot,
  renameTag,
  reorderCollectionItems,
  revealAssetInFileManager,
  restoreAssetTags,
  restoreAssetsTriage,
  restoreCollectionItems,
  setCollectionCover,
  startExport,
  subscribeFolioEvents,
  switchLibrary,
  triggerScan,
  updateAssetExifOverride,
  updateAssetMetadata,
  updateCollection,
  type AddCollectionItemsResultDTO,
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
  type CollectionDTO,
  type CreateCollectionRequestDTO,
  type ExifOverridePatchDTO,
  type ExportCollectionPreviewDTO,
  type ExportConflictCheckRequestDTO,
  type ExportConflictCheckResultDTO,
  type ExportExifSummaryDTO,
  type ExportProgressDTO,
  type ExportSummaryDTO,
  type FolioEventHandlers,
  type FormatFacetDTO,
  type LibraryDTO,
  type PrewarmProgressDTO,
  type PurgeMissingResultDTO,
  type RelocateMissingResultDTO,
  type RemoveCollectionItemsResultDTO,
  type RestoreCollectionItemsRequestDTO,
  type RootDTO,
  type ScanProgressDTO,
  type SelectionCollectionStateDTO,
  type SelectionTagStateDTO,
  type StartExportRequestDTO,
  type SystemFontDTO,
  type TagDTO,
  type TagDeltaDTO,
  type TagRestoreOpDTO,
  type ThumbhashProgressDTO,
  type UpdateCollectionRequestDTO,
  type WatermarkLogoDTO,
  type YearFacetDTO,
} from '@/platform/bindings'
import { detectIsMacDesktop, isWailsRuntime } from '@/platform/runtime'
import { createAssetDetailController } from './asset-detail'
import { patchAssetsBatch, removeAssetsByIds } from './asset-merge'
import { subscribeLibraryEvents, type ExportOutcomeState, type ScanOutcomeState } from './library-events'
import {
  createLibrarySnapshotCoordinator,
  EMPTY_APP_STATE,
  EMPTY_COLLECTIONS,
  EMPTY_EXPORT_PROGRESS,
  EMPTY_FORMATS,
  EMPTY_LIBRARIES,
  EMPTY_PREWARM,
  EMPTY_ROOTS,
  EMPTY_SCAN_PROGRESS,
  EMPTY_SUPPORTED_EXPORT_FORMATS,
  EMPTY_TAGS,
  EMPTY_THUMBHASH,
  EMPTY_WARNINGS,
  EMPTY_YEARS,
  type QueryAssetsPromise,
} from './library-snapshot'

export { EMPTY_APP_STATE }

export type TransientNoticeTone = 'default' | 'warn' | 'success'

export interface BatchNotice {
  seq: number
  title: string
  description?: string
  tone?: TransientNoticeTone
  duration?: number
  actionLabel?: string
  onAction?: () => void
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
  getAssetPath?: (assetID: number) => Promise<string>
  revealAssetInFileManager?: (assetID: number) => Promise<void>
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
  createCollection: (req: CreateCollectionRequestDTO) => Promise<CollectionDTO>
  updateCollection: (req: UpdateCollectionRequestDTO) => Promise<CollectionDTO>
  deleteCollection: (collectionID: number) => Promise<void>
  setCollectionCover: (collectionID: number, assetID: number | null) => Promise<CollectionDTO>
  addAssetsToCollection: (collectionID: number, assetIDs: number[]) => Promise<AddCollectionItemsResultDTO>
  removeAssetsFromCollection: (collectionID: number, assetIDs: number[]) => Promise<RemoveCollectionItemsResultDTO>
  restoreCollectionItems: (req: RestoreCollectionItemsRequestDTO) => Promise<CollectionDTO>
  reorderCollectionItems: (collectionID: number, orderedAssetIDs: number[]) => Promise<CollectionDTO>
  getSelectionCollections: (assetIDs: number[]) => Promise<SelectionCollectionStateDTO[]>
  switchLibrary: (dir: string) => Promise<AppStateDTO>
  createLibrary: (name: string, useCustomDir: boolean) => Promise<AppStateDTO | null>
  openLibraryDialog: () => Promise<AppStateDTO | null>
  addRootDialog: () => Promise<AppStateDTO | null>
  addRootsFromPaths?: (paths: string[]) => Promise<AppStateDTO | null>
  relocateRootDialog: (rootID: number) => Promise<AppStateDTO | null>
  removeRoot: (rootID: number) => Promise<AppStateDTO>
  triggerScan: (rootIDs?: number[]) => Promise<void>
  prewarmRootThumbs: (rootID: number) => Promise<void>
  cancelPrewarm: () => Promise<void>
  purgeThumbCache: () => Promise<void>
  pickExportDirectory: () => Promise<string>
  pickWatermarkLogo: () => Promise<WatermarkLogoDTO | null>
  inspectWatermarkLogo: (path: string) => Promise<WatermarkLogoDTO | null>
  getExportCollectionPreview: (collectionID: number) => Promise<ExportCollectionPreviewDTO | null>
  checkExportConflicts: (req: ExportConflictCheckRequestDTO) => Promise<ExportConflictCheckResultDTO>
  listSystemFonts: () => Promise<SystemFontDTO[]>
  getExportExifSummary: (assetID: number) => Promise<ExportExifSummaryDTO>
  startExport: (req: StartExportRequestDTO) => Promise<ExportProgressDTO>
  cancelExport: () => Promise<void>
  openExportFolder: (dir: string) => Promise<void>
  openLogDirectory: () => Promise<void>
  subscribeFolioEvents: (handlers: FolioEventHandlers) => () => void
}

const defaultApi: LibraryStoreApi = {
  isWailsRuntime,
  getAppState,
  queryAssets,
  getAssetDetail,
  getAssetPath,
  revealAssetInFileManager,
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
  createCollection,
  updateCollection,
  deleteCollection,
  setCollectionCover,
  addAssetsToCollection,
  removeAssetsFromCollection,
  restoreCollectionItems,
  reorderCollectionItems,
  getSelectionCollections,
  switchLibrary,
  createLibrary,
  openLibraryDialog,
  addRootDialog,
  addRootsFromPaths,
  relocateRootDialog,
  removeRoot,
  triggerScan,
  prewarmRootThumbs,
  cancelPrewarm,
  purgeThumbCache,
  pickExportDirectory,
  pickWatermarkLogo,
  inspectWatermarkLogo,
  getExportCollectionPreview,
  checkExportConflicts,
  listSystemFonts,
  getExportExifSummary,
  startExport,
  cancelExport,
  openExportFolder,
  openLogDirectory,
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
  onAppearanceSynced?: (pref: AppearancePreference) => void
  onLanguageSynced?: (pref: LanguagePreference) => void
  getLocale?: () => AppLocale
  onOpenSettings?: (section?: string) => void
  onMenuAction?: (action?: string) => void
}

export type ScanOutcome = ScanOutcomeState
export type ExportOutcome = ExportOutcomeState

export interface LibraryStore {
  wailsConnected: Accessor<boolean>
  initialized: Accessor<boolean>
  appState: Accessor<AppStateDTO>
  scanProgress: Accessor<ScanProgressDTO>
  prewarm: Accessor<PrewarmProgressDTO>
  thumbhashProgress: Accessor<ThumbhashProgressDTO>
  exportProgress: Accessor<ExportProgressDTO>
  supportedExportFormats: Accessor<string[]>
  defaultExportDir: Accessor<string>
  prewarmCancelSeq: Accessor<number>
  exportCancelSeq: Accessor<number>
  lastScanOutcome: Accessor<ScanOutcome>
  lastExportOutcome: Accessor<ExportOutcome>
  assets: Accessor<AssetDTO[]>
  assetById: Accessor<ReadonlyMap<number, AssetDTO>>
  hasOnlineAssets: Accessor<boolean>
  thumbhashById: Readonly<Record<number, string>>
  detailById: Readonly<Record<number, AssetDetailDTO>>
  detailLoadingId: Accessor<number | null>
  baseScope: Accessor<BaseScope>
  filter: Accessor<AssetFilterState>
  selectedRootId: Accessor<number>
  selectedTagId: Accessor<number>
  selectedCollectionId: Accessor<number>
  activeCollection: Accessor<CollectionDTO | null>
  targetCollectionId: Accessor<number>
  targetCollection: Accessor<CollectionDTO | null>
  canReorderActiveCollection: Accessor<boolean>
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
  canUndoBatchNotice: Accessor<boolean>
  activeLibrary: Accessor<LibraryDTO>
  activeLibraryUUID: Accessor<string>
  viewKey: Accessor<string>
  isScanning: Accessor<boolean>
  totalOnline: Accessor<number>
  totalMissing: Accessor<number>
  activeRoots: Accessor<RootDTO[]>
  tags: Accessor<TagDTO[]>
  collections: Accessor<CollectionDTO[]>
  hasRoots: Accessor<boolean>
  registeredLibraries: Accessor<LibraryDTO[]>
  activeWarnings: Accessor<string[]>
  isPicksView: Accessor<boolean>
  currentViewTitle: Accessor<string>
  currentViewScanning: Accessor<boolean>
  start: () => () => void
  refreshData: () => Promise<void>
  selectRoot: (rootID: number) => void
  selectTag: (tagID: number) => void
  selectCollection: (collectionID: number) => void
  selectPicks: () => void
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
  addRootsFromPaths?: (paths: readonly string[]) => Promise<boolean>
  relocateRoot: (rootID: number) => void
  removeRoot: (rootID: number) => Promise<boolean>
  rescan: (rootIDs?: number[]) => void
  prewarmRoot: (rootID: number) => void
  cancelPrewarm: () => void
  purgeCache: () => Promise<boolean>
  pickExportDirectory: () => Promise<string | null>
  pickWatermarkLogo: () => Promise<WatermarkLogoDTO | null>
  inspectWatermarkLogo: (path: string) => Promise<WatermarkLogoDTO | null>
  getExportCollectionPreview: (collectionID: number) => Promise<ExportCollectionPreviewDTO | null>
  checkExportConflicts: (req: ExportConflictCheckRequestDTO) => Promise<ExportConflictCheckResultDTO | null>
  listSystemFonts: () => Promise<SystemFontDTO[]>
  getExportExifSummary: (assetID: number) => Promise<ExportExifSummaryDTO | null>
  startExport: (req: StartExportRequestDTO) => Promise<ExportProgressDTO | null>
  cancelExport: () => void
  openExportFolder: (dir: string) => void
  openLogs: () => void
  dismissWarnings: () => void
  dismissError: () => void
  dismissBatchNotice: () => void
  undoBatchNotice: () => boolean
  emitNotice: (notice: Omit<BatchNotice, 'seq'>) => void
  reportError: (err: unknown, options?: { persistent?: boolean }) => void
  applyExternalAppState: (nextState: AppStateDTO) => void
  loadAssetDetail: (assetID: number, options?: { force?: boolean }) => Promise<AssetDetailDTO | null>
  revealAssetInFileManager?: (assetID: number) => Promise<void>
  copyAssetPath?: (assetID: number) => Promise<void>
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
  setTargetCollection: (collectionID: number) => void
  createCollection: (
    title: string,
    description: string,
    options?: { initialAssetIds?: readonly number[]; setAsTarget?: boolean },
  ) => Promise<CollectionDTO | null>
  updateCollection: (collectionID: number, title: string, description: string) => Promise<CollectionDTO | null>
  deleteCollection: (collectionID: number) => Promise<boolean>
  setCollectionCover: (collectionID: number, assetID: number | null) => Promise<CollectionDTO | null>
  getSelectionCollections: (assetIDs: readonly number[]) => Promise<SelectionCollectionStateDTO[]>
  addAssetsToCollection: (
    collectionID: number,
    assetIDs: readonly number[],
    options?: { silent?: boolean },
  ) => Promise<AddCollectionItemsResultDTO | null>
  removeAssetsFromCollection: (
    collectionID: number,
    assetIDs: readonly number[],
  ) => Promise<RemoveCollectionItemsResultDTO | null>
  reorderActiveCollection: (orderedAssetIDs: readonly number[]) => Promise<boolean>
  relocateMissingAssets: (assetIDs: readonly number[]) => Promise<void>
  purgeMissingAssets: (assetIDs: readonly number[]) => Promise<boolean>
}

export function createLibraryStore(deps: LibraryStoreDeps = {}): LibraryStore {
  const api: LibraryStoreApi = { ...defaultApi, ...deps.api }

  const [wailsConnected, setWailsConnected] = createSignal(api.isWailsRuntime())
  const [initialized, setInitialized] = createSignal(false)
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
  const [exportProgress, setExportProgress] = createSignal<ExportProgressDTO>(EMPTY_EXPORT_PROGRESS, {
    equals: (a, b) =>
      a.libraryUuid === b.libraryUuid &&
      a.jobId === b.jobId &&
      a.active === b.active &&
      a.completed === b.completed &&
      a.total === b.total &&
      a.queuedJobs === b.queuedJobs &&
      a.currentFilename === b.currentFilename,
  })
  const [prewarmCancelSeq, setPrewarmCancelSeq] = createSignal(0)
  const [exportCancelSeq, setExportCancelSeq] = createSignal(0)
  const [lastScanOutcome, setLastScanOutcome] = createSignal<ScanOutcome>({ seq: 0, libraryUuid: '', ok: true })
  const [lastExportOutcome, setLastExportOutcome] = createSignal<ExportOutcome>({ seq: 0, libraryUuid: '', ok: true })
  const [assets, setAssets] = createSignal<AssetDTO[]>([])
  const assetById = createMemo<ReadonlyMap<number, AssetDTO>>(() => {
    const map = new Map<number, AssetDTO>()
    for (const asset of assets()) {
      map.set(asset.id, asset)
    }
    return map
  })
  const hasOnlineAssets = createMemo(() => assets().some((a) => a.status === 'online'))
  const [thumbhashById, setThumbhashById] = createStore<Record<number, string>>({})
  const [baseScope, setBaseScope] = createSignal<BaseScope>({ kind: 'all' })
  const [filter, setFilter] = createSignal<AssetFilterState>(createFilterForScope({ kind: 'all' }))
  const [targetCollectionId, setTargetCollectionIdSignal] = createSignal(0)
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

  const getLocale = () => deps.getLocale?.() ?? 'en'
  const getMsg = () => getMessages(getLocale())

  const emitNotice = (notice: Omit<BatchNotice, 'seq'>) => {
    batchNoticeSeq += 1
    setBatchNotice({ seq: batchNoticeSeq, ...notice })
  }

  const reportError = (err: unknown, options?: { persistent?: boolean }) => {
    const parsed = parseErrorNotice(err, { ...options, locale: getLocale() })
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
  const selectedCollectionId = createMemo(() => {
    const scope = baseScope()
    return scope.kind === 'collection' ? scope.collectionId : 0
  })
  const viewKey = createMemo(() => `${activeLibraryUUID()}:${baseScopeKey(baseScope())}`)
  const hasActiveFilters = createMemo(() => isFilterActive(filter(), baseScope()))
  const activeFacetCount = createMemo(() => countActiveFacets(filter(), baseScope()))
  const isScanning = createMemo(() => appState().scanning)
  const totalOnline = createMemo(() => appState().totalOnline)
  const totalMissing = createMemo(() => appState().totalMissing)
  const activeRoots = createMemo(() => appState().roots ?? EMPTY_ROOTS)
  const tags = createMemo(() => appState().tags ?? EMPTY_TAGS)
  const collections = createMemo(() => appState().collections ?? EMPTY_COLLECTIONS)
  const activeCollection = createMemo(() => {
    const cid = selectedCollectionId()
    if (cid <= 0) {
      return null
    }
    return collections().find((c) => c.id === cid) ?? null
  })
  const targetCollection = createMemo(() => {
    const tid = targetCollectionId()
    if (tid <= 0) {
      return null
    }
    return collections().find((c) => c.id === tid) ?? null
  })
  const canReorderActiveCollection = createMemo(
    () => baseScope().kind === 'collection' && !hasActiveFilters() && assets().length > 1,
  )
  const formatFacets = createMemo(() => appState().formats ?? EMPTY_FORMATS)
  const yearFacets = createMemo(() => appState().years ?? EMPTY_YEARS)
  const hasRoots = createMemo(() => activeRoots().length > 0)
  const registeredLibraries = createMemo(() => appState().libraries ?? EMPTY_LIBRARIES)
  const supportedExportFormats = createMemo(() => appState().supportedExportFormats ?? EMPTY_SUPPORTED_EXPORT_FORMATS)
  const defaultExportDir = createMemo(() => appState().defaultExportDir ?? '')
  let cachedSystemFonts: SystemFontDTO[] | null = null
  const activeWarnings = createMemo(() => {
    if (warningsDismissed()) {
      return EMPTY_WARNINGS
    }
    const raw = appState().warnings ?? EMPTY_WARNINGS
    if (raw.length === 0) {
      return raw
    }
    const locale = getLocale()
    return raw.map((w) => localizeStorageWarning(w, locale))
  })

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
    if (scope.kind === 'collection') {
      const col = collections().find((c) => c.id === scope.collectionId)
      return col ? col.itemCount : 0
    }
    return totalOnline() + totalMissing()
  })

  const isPicksView = createMemo(() => {
    const scope = baseScope()
    const f = filter()
    return scope.kind === 'all' && f.status !== 'missing' && f.pickStatuses.length === 1 && f.pickStatuses[0] === 'pick'
  })

  const currentViewTitle = createMemo(() => {
    const v = getMsg().views
    const scope = baseScope()
    if (scope.kind === 'tag') {
      const tag = tags().find((t) => t.id === scope.tagId)
      return tag?.name || v.tag
    }
    if (scope.kind === 'collection') {
      const col = collections().find((c) => c.id === scope.collectionId)
      return col?.title || v.collection
    }
    if (scope.kind === 'root') {
      const found = activeRoots().find((r) => r.id === scope.rootId)
      return found?.label || v.folder
    }
    if (isPicksView()) {
      return v.picks
    }
    return v.allPhotos
  })

  const currentViewScanning = createMemo(() => {
    const scope = baseScope()
    if (scope.kind === 'tag' || scope.kind === 'collection') {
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
  let reorderChain: Promise<void> = Promise.resolve()
  let reorderSeq = 0
  let confirmedCollectionOrder: { collectionId: number; assets: AssetDTO[] } | null = null

  const syncTargetCollectionFromState = (nextState: AppStateDTO) => {
    const syncedAppearance = normalizeAppearancePreference(nextState.appearance)
    if (syncedAppearance) {
      deps.onAppearanceSynced?.(syncedAppearance)
    }
    const syncedLanguage = normalizeLanguagePreference(nextState.language)
    if (syncedLanguage) {
      deps.onLanguageSynced?.(syncedLanguage)
    }
    const libUUID = nextState.activeLibrary.uuid
    const validCols = nextState.collections ?? EMPTY_COLLECTIONS
    const storedId = readTargetCollectionId(libUUID)
    if (storedId > 0 && validCols.some((c) => c.id === storedId)) {
      setTargetCollectionIdSignal(storedId)
      return
    }
    setTargetCollectionIdSignal(0)
    if (storedId > 0) {
      writeTargetCollectionId(libUUID, 0)
    }
  }

  const setTargetCollection = (collectionID: number) => {
    const libUUID = activeLibraryUUID()
    const valid = collectionID > 0 && collections().some((c) => c.id === collectionID)
    const nextId = valid ? collectionID : 0
    setTargetCollectionIdSignal(nextId)
    writeTargetCollectionId(libUUID, nextId)
  }

  const upsertCollectionInAppState = (updated: CollectionDTO) => {
    setAppState((prev) => {
      const cur = prev.collections ?? EMPTY_COLLECTIONS
      const exists = cur.some((c) => c.id === updated.id)
      const nextCols = exists ? cur.map((c) => (c.id === updated.id ? updated : c)) : [...cur, updated]
      return { ...prev, collections: nextCols }
    })
  }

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
    isOrderPreserved: () => currentBaseScope.kind === 'collection',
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
    setExportProgress,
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
    syncConfirmedAssets: (list) => {
      if (currentBaseScope.kind === 'collection' && !isFilterActive(currentFilter, currentBaseScope)) {
        confirmedCollectionOrder = { collectionId: currentBaseScope.collectionId, assets: [...list] }
      } else {
        confirmedCollectionOrder = null
      }
      detail.syncConfirmedAssets(list)
    },
    onViewWillChange: deps.onViewWillChange,
    onViewSwapFailed: deps.onViewSwapFailed,
    onViewReset: deps.onViewReset,
    onPrepareFilterTransition: deps.onPrepareFilterTransition,
    onScheduleMountScrollRestore: deps.onScheduleMountScrollRestore,
    onSyncAppState: syncTargetCollectionFromState,
    getInitialized: initialized,
    setInitialized,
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
      getLocale,
      isRestrictedView: () =>
        currentBaseScope.kind === 'tag' ||
        currentBaseScope.kind === 'collection' ||
        isFilterActive(currentFilter, currentBaseScope),
      isOrderPreserved: () => currentBaseScope.kind === 'collection',
      setAssets,
      setScanProgress,
      setAppState,
      setThumbhashProgress,
      setExportProgress,
      setThumbhashById,
      setLastScanOutcome,
      setLastExportOutcome,
      reportScanError: (notice) => {
        errorNoticeSeq += 1
        setErrorNotice({ seq: errorNoticeSeq, ...notice, persistent: true })
      },
      emitScanWarning: (notice) => emitNotice({ ...notice, tone: 'warn', duration: 5500 }),
      onOpenSettings: deps.onOpenSettings,
      onMenuAction: deps.onMenuAction,
      onFilesDropped: (paths) => {
        if (paths && paths.length > 0) {
          void addRootsFromPathsAction(paths)
        }
      },
      onExportSummary: (summary: ExportSummaryDTO) => {
        const n = getMsg().notices
        const openFolderLabel = detectIsMacDesktop() ? n.showInFinder : n.openFolder
        const openFolderAction = summary.destinationDir
          ? () => {
              void api.openExportFolder(summary.destinationDir).catch((err) => reportError(err))
            }
          : undefined
        if (summary.canceled) {
          emitNotice({
            title: n.exportCanceled,
            description: summary.succeeded > 0 ? n.exportCanceledDesc(summary.succeeded) : undefined,
            duration: 4500,
          })
          return
        }
        if (summary.failed > 0 && summary.succeeded === 0) {
          errorNoticeSeq += 1
          setErrorNotice({
            seq: errorNoticeSeq,
            title: n.exportFailed,
            description:
              localizeExportFailureReason(summary.failures?.[0]?.reason, getLocale()) || n.exportFailedFallback,
            persistent: true,
          })
          return
        }
        if (summary.failed > 0) {
          emitNotice({
            title: n.exportPartialTitle(summary.succeeded, summary.total),
            description: n.exportPartialDesc(summary.failed, summary.skipped),
            tone: 'warn',
            duration: 6500,
            actionLabel: openFolderAction ? openFolderLabel : undefined,
            onAction: openFolderAction,
          })
          return
        }
        const totalSkipped = summary.skipped + summary.missingSkipped
        emitNotice({
          title: n.exportSuccessTitle(summary.succeeded),
          description: totalSkipped > 0 ? n.exportSkippedDesc(totalSkipped) : undefined,
          tone: 'success',
          duration: 6000,
          actionLabel: openFolderAction ? openFolderLabel : undefined,
          onAction: openFolderAction,
        })
      },
      bumpRetryFailedEpoch: () => setRetryFailedEpoch((n) => n + 1),
      handleIncomingScanAssets: detail.handleIncomingScanAssets,
      snapshot,
    })
  }

  const addRootsFromPathsAction = async (paths: readonly string[]): Promise<boolean> => {
    const cleanPaths = paths.map((p) => p.trim()).filter(Boolean)
    if (cleanPaths.length === 0 || !api.addRootsFromPaths) {
      return false
    }
    const prevCount = (appState().roots ?? []).length
    return await runAction(async () => {
      setAddingRoot(true)
      let next: AppStateDTO | null
      try {
        next = (await api.addRootsFromPaths?.(cleanPaths)) ?? null
      } finally {
        setAddingRoot(false)
      }
      if (next === null) {
        emitNotice({
          title: getMsg().notices.noNewFoldersDropped,
          tone: 'warn',
          duration: 4500,
        })
        return false
      }
      const addedCount = Math.max(1, (next.roots ?? []).length - prevCount)
      const ok = await snapshot.applyRootListAssetsSnapshot(next)
      if (ok) {
        emitNotice({
          title: getMsg().notices.addedFoldersFromDrop(addedCount),
          tone: 'success',
          duration: 4500,
        })
      }
      return ok
    })
  }

  const applyRating = (assetIDs: readonly number[], rating: number) => {
    if (rating < 0 || rating > 5) {
      return
    }
    detail.runBatchTriage(assetIDs, { rating }, (prevEntries) => {
      emitNotice({
        title: getMsg().notices.ratedPhotos(prevEntries.length, rating),
        onUndo: () => detail.restoreBatchTriage(prevEntries),
      })
    })
  }

  const applyPickStatus = (assetIDs: readonly number[], pickStatus: 'none' | 'pick' | 'reject') => {
    detail.runBatchTriage(assetIDs, { pickStatus }, (prevEntries) => {
      const n = getMsg().notices
      const title =
        pickStatus === 'pick'
          ? n.pickedPhotos(prevEntries.length)
          : pickStatus === 'reject'
            ? n.rejectedPhotos(prevEntries.length)
            : n.unflaggedPhotos(prevEntries.length)
      emitNotice({
        title,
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
    initialized,
    appState,
    scanProgress,
    prewarm,
    thumbhashProgress,
    exportProgress,
    supportedExportFormats,
    defaultExportDir,
    prewarmCancelSeq,
    exportCancelSeq,
    lastScanOutcome,
    lastExportOutcome,
    assets,
    assetById,
    hasOnlineAssets,
    thumbhashById,
    detailById: detail.detailById,
    detailLoadingId: detail.detailLoadingId,
    baseScope,
    filter,
    selectedRootId,
    selectedTagId,
    selectedCollectionId,
    activeCollection,
    targetCollectionId,
    targetCollection,
    canReorderActiveCollection,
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
    canUndoBatchNotice: () => Boolean(batchNotice()?.onUndo),
    activeLibrary,
    activeLibraryUUID,
    viewKey,
    isScanning,
    totalOnline,
    totalMissing,
    activeRoots,
    tags,
    collections,
    hasRoots,
    registeredLibraries,
    activeWarnings,
    isPicksView,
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
    selectCollection: (collectionID: number) => {
      if (collectionID <= 0) {
        return
      }
      swapScope({ kind: 'collection', collectionId: collectionID })
    },
    selectPicks: () => {
      const nextScope: BaseScope = { kind: 'all' }
      const nextFilter: AssetFilterState = { ...createFilterForScope(nextScope), pickStatuses: ['pick'] }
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
    addRootsFromPaths: addRootsFromPathsAction,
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
    purgeCache: async () => {
      return await runAction(async () => {
        await api.purgeThumbCache()
        setThumbEpoch((n) => n + 1)
        emitNotice({ title: getMsg().notices.cachePurged, tone: 'success', duration: 3500 })
      })
    },
    pickExportDirectory: async () => {
      setErrorNotice(null)
      try {
        const chosen = await api.pickExportDirectory()
        return chosen || null
      } catch (err) {
        reportError(err)
        return null
      }
    },
    pickWatermarkLogo: async () => {
      setErrorNotice(null)
      try {
        return await api.pickWatermarkLogo()
      } catch (err) {
        reportError(err)
        return null
      }
    },
    inspectWatermarkLogo: async (path: string) => {
      try {
        return await api.inspectWatermarkLogo(path)
      } catch {
        return null
      }
    },
    getExportCollectionPreview: async (collectionID: number) => {
      try {
        return await api.getExportCollectionPreview(collectionID)
      } catch {
        return null
      }
    },
    checkExportConflicts: async (req: ExportConflictCheckRequestDTO) => {
      setErrorNotice(null)
      try {
        return await api.checkExportConflicts(req)
      } catch (err) {
        reportError(err)
        return null
      }
    },
    listSystemFonts: async () => {
      if (cachedSystemFonts) {
        return cachedSystemFonts
      }
      const fallback: SystemFontDTO[] = [
        { id: 'sans', family: 'Default Sans', style: 'Medium', label: 'Default Sans', cssFamily: '', builtin: true },
        { id: 'mono', family: 'Default Mono', style: 'Regular', label: 'Default Mono', cssFamily: '', builtin: true },
        {
          id: 'italic',
          family: 'Default Italic',
          style: 'Italic',
          label: 'Default Italic',
          cssFamily: '',
          builtin: true,
        },
      ]
      if (!api.isWailsRuntime()) {
        return fallback
      }
      try {
        const list = await api.listSystemFonts()
        cachedSystemFonts = list.length > 0 ? list : fallback
        return cachedSystemFonts
      } catch {
        return fallback
      }
    },
    getExportExifSummary: async (assetID: number) => {
      try {
        return await api.getExportExifSummary(assetID)
      } catch {
        return null
      }
    },
    startExport: async (req: StartExportRequestDTO) => {
      setErrorNotice(null)
      try {
        const progress = await api.startExport(req)
        if (!progress.libraryUuid || progress.libraryUuid === activeLibraryUUID()) {
          setExportProgress(progress)
        }
        return progress
      } catch (err) {
        reportError(err)
        return null
      }
    },
    cancelExport: () => {
      setExportCancelSeq((n) => n + 1)
      void runAction(async () => {
        await api.cancelExport()
      })
    },
    openExportFolder: (dir: string) => {
      void api.openExportFolder(dir).catch((err) => reportError(err))
    },
    openLogs: () => {
      void api.openLogDirectory().catch((err) => reportError(err))
    },
    dismissWarnings: () => setWarningsDismissed(true),
    dismissError: () => setErrorNotice(null),
    dismissBatchNotice: () => setBatchNotice(null),
    emitNotice,
    reportError,
    applyExternalAppState: (nextState: AppStateDTO) => {
      setAppState(nextState)
      syncTargetCollectionFromState(nextState)
    },
    undoBatchNotice: () => {
      const notice = batchNotice()
      if (!notice?.onUndo) {
        return false
      }
      const runUndo = notice.onUndo
      setBatchNotice(null)
      runUndo()
      return true
    },
    loadAssetDetail: detail.loadAssetDetail,
    revealAssetInFileManager: async (assetID: number) => {
      if (assetID <= 0 || !api.revealAssetInFileManager) {
        return
      }
      setErrorNotice(null)
      try {
        await api.revealAssetInFileManager(assetID)
      } catch (err) {
        reportError(err)
      }
    },
    copyAssetPath: async (assetID: number) => {
      if (assetID <= 0 || !api.getAssetPath) {
        return
      }
      setErrorNotice(null)
      try {
        const absPath = await api.getAssetPath(assetID)
        if (!absPath) {
          return
        }
        await navigator.clipboard.writeText(absPath)
        emitNotice({
          title: getMsg().notices.pathCopied,
          description: absPath,
          tone: 'success',
          duration: 3000,
        })
      } catch (err) {
        reportError(err)
      }
    },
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
            title: getMsg().notices.updatedTags(uniqueIds.length),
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
    setTargetCollection,
    createCollection: async (
      title: string,
      description: string,
      options?: { initialAssetIds?: readonly number[]; setAsTarget?: boolean },
    ) => {
      setErrorNotice(null)
      try {
        const libUUID = activeLibraryUUID()
        const initialIds = Array.from(new Set((options?.initialAssetIds ?? []).filter((id) => id > 0)))
        const created = await api.createCollection({
          title,
          description,
          initialAssetIds: initialIds,
        })
        if (activeLibraryUUID() !== libUUID) {
          return null
        }
        upsertCollectionInAppState(created)
        if (initialIds.length > 0) {
          detail.syncDetailCollectionMembership(created.id, created.title, initialIds, [])
        }
        if (options?.setAsTarget) {
          setTargetCollectionIdSignal(created.id)
          writeTargetCollectionId(libUUID, created.id)
        }
        if (initialIds.length > 0) {
          emitNotice({
            title: getMsg().notices.createdCollection(created.title, initialIds.length),
            tone: 'success',
          })
        }
        return created
      } catch (err) {
        reportError(err)
        return null
      }
    },
    updateCollection: async (collectionID: number, title: string, description: string) => {
      setErrorNotice(null)
      try {
        const libUUID = activeLibraryUUID()
        const updated = await api.updateCollection({
          collectionId: collectionID,
          title,
          description,
        })
        if (activeLibraryUUID() !== libUUID) {
          return null
        }
        upsertCollectionInAppState(updated)
        detail.renameCollectionInCachedDetails(collectionID, updated.title)
        return updated
      } catch (err) {
        reportError(err)
        return null
      }
    },
    deleteCollection: async (collectionID: number) => {
      setErrorNotice(null)
      try {
        const libUUID = activeLibraryUUID()
        await api.deleteCollection(collectionID)
        if (activeLibraryUUID() !== libUUID) {
          return false
        }
        setAppState((prev) => ({
          ...prev,
          collections: (prev.collections ?? EMPTY_COLLECTIONS).filter((c) => c.id !== collectionID),
        }))
        if (targetCollectionId() === collectionID) {
          setTargetCollectionIdSignal(0)
          writeTargetCollectionId(libUUID, 0)
        }
        detail.removeCollectionInCachedDetails(collectionID)
        if (currentBaseScope.kind === 'collection' && currentBaseScope.collectionId === collectionID) {
          swapScope({ kind: 'all' })
        }
        return true
      } catch (err) {
        reportError(err)
        return false
      }
    },
    setCollectionCover: async (collectionID: number, assetID: number | null) => {
      setErrorNotice(null)
      try {
        const libUUID = activeLibraryUUID()
        const updated = await api.setCollectionCover(collectionID, assetID)
        if (activeLibraryUUID() !== libUUID) {
          return null
        }
        upsertCollectionInAppState(updated)
        emitNotice({
          title: assetID ? getMsg().notices.updatedCover(updated.title) : getMsg().notices.resetCover(updated.title),
        })
        return updated
      } catch (err) {
        reportError(err)
        return null
      }
    },
    getSelectionCollections: async (assetIDs: readonly number[]) => {
      if (!api.isWailsRuntime() || assetIDs.length === 0) {
        return []
      }
      try {
        return await api.getSelectionCollections([...assetIDs])
      } catch (err) {
        reportError(err)
        return []
      }
    },
    addAssetsToCollection: async (
      collectionID: number,
      assetIDs: readonly number[],
      options?: { silent?: boolean },
    ) => {
      const uniqueIds = Array.from(new Set(assetIDs.filter((id) => id > 0)))
      if (uniqueIds.length === 0) {
        return null
      }
      setErrorNotice(null)
      try {
        const libUUID = activeLibraryUUID()
        const res = await api.addAssetsToCollection(collectionID, uniqueIds)
        if (activeLibraryUUID() !== libUUID) {
          return null
        }
        upsertCollectionInAppState(res.collection)
        const added = res.addedIds ?? []
        if (added.length > 0) {
          detail.syncDetailCollectionMembership(collectionID, res.collection.title, added, [])
          if (currentBaseScope.kind === 'collection' && currentBaseScope.collectionId === collectionID) {
            void snapshot.queryFilteredAssets(currentFilter, { mode: 'anchor' })
          }
        }
        if (!options?.silent) {
          if (added.length > 0) {
            const addedSet = new Set(added)
            emitNotice({
              title: getMsg().notices.addedToCollection(added.length, res.collection.title),
              onUndo: () => {
                void (async () => {
                  try {
                    const rem = await api.removeAssetsFromCollection(collectionID, added)
                    if (activeLibraryUUID() !== libUUID) {
                      return
                    }
                    upsertCollectionInAppState(rem.collection)
                    detail.syncDetailCollectionMembership(collectionID, rem.collection.title, [], added)
                    if (currentBaseScope.kind === 'collection' && currentBaseScope.collectionId === collectionID) {
                      setAssets((prev) => removeAssetsByIds(prev, addedSet))
                    }
                  } catch (err) {
                    reportError(err)
                  }
                })()
              },
            })
          } else {
            emitNotice({
              title: getMsg().notices.alreadyInCollection(uniqueIds.length, res.collection.title),
            })
          }
        }
        return res
      } catch (err) {
        reportError(err)
        return null
      }
    },
    removeAssetsFromCollection: async (collectionID: number, assetIDs: readonly number[]) => {
      const uniqueIds = Array.from(new Set(assetIDs.filter((id) => id > 0)))
      if (uniqueIds.length === 0) {
        return null
      }
      setErrorNotice(null)
      try {
        const libUUID = activeLibraryUUID()
        const res = await api.removeAssetsFromCollection(collectionID, uniqueIds)
        if (activeLibraryUUID() !== libUUID) {
          return null
        }
        upsertCollectionInAppState(res.collection)
        const removedItems = res.removed ?? []
        const removedIds = removedItems.map((item) => item.assetId)
        if (removedIds.length > 0) {
          detail.syncDetailCollectionMembership(collectionID, res.collection.title, [], removedIds)
          if (currentBaseScope.kind === 'collection' && currentBaseScope.collectionId === collectionID) {
            setAssets((prev) => removeAssetsByIds(prev, new Set(removedIds)))
          }
          emitNotice({
            title: getMsg().notices.removedFromCollection(removedIds.length, res.collection.title),
            onUndo: () => {
              void (async () => {
                try {
                  const restored = await api.restoreCollectionItems({
                    collectionId: collectionID,
                    items: removedItems,
                    restoreCoverId: res.previousCoverId,
                  })
                  if (activeLibraryUUID() !== libUUID) {
                    return
                  }
                  upsertCollectionInAppState(restored)
                  detail.syncDetailCollectionMembership(collectionID, restored.title, removedIds, [])
                  if (currentBaseScope.kind === 'collection' && currentBaseScope.collectionId === collectionID) {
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
    reorderActiveCollection: async (orderedAssetIDs: readonly number[]) => {
      if (currentBaseScope.kind !== 'collection' || isFilterActive(currentFilter, currentBaseScope)) {
        return false
      }
      const collectionID = currentBaseScope.collectionId
      const currentAssets = assets()
      if (currentAssets.length <= 1 || orderedAssetIDs.length === 0) {
        return false
      }

      const byId = new Map(currentAssets.map((a) => [a.id, a]))
      const seen = new Set<number>()
      const nextAssets: AssetDTO[] = []
      const nextIds: number[] = []
      for (const id of orderedAssetIDs) {
        if (seen.has(id)) {
          continue
        }
        const asset = byId.get(id)
        if (!asset) {
          continue
        }
        seen.add(id)
        nextAssets.push(asset)
        nextIds.push(id)
      }
      for (const asset of currentAssets) {
        if (!seen.has(asset.id)) {
          nextAssets.push(asset)
          nextIds.push(asset.id)
        }
      }

      const alreadySame =
        nextAssets.length === currentAssets.length && nextAssets.every((a, idx) => a.id === currentAssets[idx].id)
      if (alreadySame) {
        return true
      }

      if (!confirmedCollectionOrder || confirmedCollectionOrder.collectionId !== collectionID) {
        confirmedCollectionOrder = { collectionId: collectionID, assets: [...currentAssets] }
      }

      setAssets(nextAssets)

      if (!api.isWailsRuntime()) {
        confirmedCollectionOrder = { collectionId: collectionID, assets: [...nextAssets] }
        return true
      }

      const libUUID = activeLibraryUUID()
      const seq = ++reorderSeq
      let ok = false
      const run = reorderChain
        .catch(() => undefined)
        .then(async () => {
          try {
            const updated = await api.reorderCollectionItems(collectionID, nextIds)
            if (activeLibraryUUID() !== libUUID) {
              return
            }
            upsertCollectionInAppState(updated)
            confirmedCollectionOrder = { collectionId: collectionID, assets: [...nextAssets] }
            ok = true
          } catch (err) {
            if (activeLibraryUUID() !== libUUID) {
              return
            }
            reportError(err)
            if (
              seq === reorderSeq &&
              currentBaseScope.kind === 'collection' &&
              currentBaseScope.collectionId === collectionID &&
              !isFilterActive(currentFilter, currentBaseScope) &&
              confirmedCollectionOrder &&
              confirmedCollectionOrder.collectionId === collectionID
            ) {
              setAssets([...confirmedCollectionOrder.assets])
            }
          }
        })
      reorderChain = run
      await run
      return ok
    },
    relocateMissingAssets: async (assetIDs: readonly number[]) => {
      const targetSet = new Set(assetIDs)
      const missingIds = assets()
        .filter((a) => a.status === 'missing' && targetSet.has(a.id))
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
          const msg = getMsg().notices.relocatedSome(relocated.length, unmatchedCount)
          emitNotice({
            title: msg.title,
            description: msg.description,
            tone: 'warn',
          })
        } else if (relocated.length > 0) {
          emitNotice({
            title: getMsg().notices.relocatedAll(relocated.length),
            tone: 'success',
          })
        } else {
          const msg = getMsg().notices.relocatedNone
          emitNotice({
            title: msg.title,
            description: msg.description,
            tone: 'warn',
            duration: 5500,
          })
        }
        return true
      })
    },
    purgeMissingAssets: async (assetIDs: readonly number[]) => {
      const targetSet = new Set(assetIDs)
      const missingIds = assets()
        .filter((a) => a.status === 'missing' && targetSet.has(a.id))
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
            title: getMsg().notices.purgedMissing(purged.length),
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
