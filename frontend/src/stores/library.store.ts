import { createContext, createMemo, createSignal, createStore, useContext, type Accessor } from 'solid-js'
import { errorMessage } from '@/lib/error'
import {
  addRootDialog,
  cancelPrewarm,
  createLibrary,
  getAppState,
  getAssetDetail,
  listAssets,
  openLibraryDialog,
  prewarmRootThumbs,
  purgeThumbCache,
  relocateRootDialog,
  removeRoot,
  subscribeFolioEvents,
  switchLibrary,
  triggerScan,
  updateAssetExifOverride,
  updateAssetMetadata,
  type AppStateDTO,
  type AssetDTO,
  type AssetDetailDTO,
  type AssetMetadataPatchDTO,
  type ExifOverridePatchDTO,
  type FolioEventHandlers,
  type LibraryDTO,
  type PrewarmProgressDTO,
  type RootDTO,
  type ScanProgressDTO,
  type ThumbhashProgressDTO,
} from '@/platform/bindings'
import { isWailsRuntime } from '@/platform/runtime'
import { createAssetDetailController } from './assetDetail'
import { subscribeLibraryEvents, type ScanOutcomeState } from './libraryEvents'
import {
  createLibrarySnapshotCoordinator,
  EMPTY_APP_STATE,
  EMPTY_LIBRARIES,
  EMPTY_PREWARM,
  EMPTY_ROOTS,
  EMPTY_SCAN_PROGRESS,
  EMPTY_THUMBHASH,
  EMPTY_WARNINGS,
} from './librarySnapshot'

export { EMPTY_APP_STATE }

export interface LibraryStoreApi {
  isWailsRuntime: () => boolean
  getAppState: () => Promise<AppStateDTO>
  listAssets: (rootID: number) => Promise<AssetDTO[]>
  getAssetDetail: (assetID: number) => Promise<AssetDetailDTO>
  updateAssetMetadata: (assetID: number, patch: AssetMetadataPatchDTO) => Promise<AssetDetailDTO>
  updateAssetExifOverride: (assetID: number, patch: ExifOverridePatchDTO) => Promise<AssetDetailDTO>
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
  listAssets,
  getAssetDetail,
  updateAssetMetadata,
  updateAssetExifOverride,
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
  selectedRootId: Accessor<number>
  thumbEpoch: Accessor<number>
  retryFailedEpoch: Accessor<number>
  busy: Accessor<boolean>
  addingRoot: Accessor<boolean>
  errorNotice: Accessor<string | null>
  activeLibrary: Accessor<LibraryDTO>
  activeLibraryUUID: Accessor<string>
  viewKey: Accessor<string>
  isScanning: Accessor<boolean>
  totalOnline: Accessor<number>
  totalMissing: Accessor<number>
  activeRoots: Accessor<RootDTO[]>
  hasRoots: Accessor<boolean>
  registeredLibraries: Accessor<LibraryDTO[]>
  activeWarnings: Accessor<string[]>
  currentViewTitle: Accessor<string>
  currentViewScanning: Accessor<boolean>
  start: () => () => void
  refreshData: (rootID?: number) => Promise<void>
  selectRoot: (rootID: number) => void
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
  loadAssetDetail: (assetID: number, options?: { force?: boolean }) => Promise<AssetDetailDTO | null>
  setAssetRating: (assetID: number, rating: number) => void
  setAssetPickStatus: (assetID: number, pickStatus: 'none' | 'pick' | 'reject') => void
  updateAssetTextMetadata: (
    assetID: number,
    patch: { title?: string; caption?: string; alt?: string },
  ) => Promise<boolean>
  updateAssetExifOverride: (assetID: number, patch: ExifOverridePatchDTO) => Promise<boolean>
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
  const [selectedRootId, setSelectedRootId] = createSignal(0)
  const [thumbEpoch, setThumbEpoch] = createSignal(0)
  const [retryFailedEpoch, setRetryFailedEpoch] = createSignal(0)
  const [busy, setBusy] = createSignal(false)
  const [addingRoot, setAddingRoot] = createSignal(false)
  const [warningsDismissed, setWarningsDismissed] = createSignal(false)
  const [errorNotice, setErrorNotice] = createSignal<string | null>(null)

  const activeLibrary = createMemo(() => appState().activeLibrary, {
    equals: (a, b) => a.uuid === b.uuid && a.name === b.name && a.dir === b.dir && a.active === b.active,
  })
  const activeLibraryUUID = createMemo(() => activeLibrary().uuid)
  const viewKey = createMemo(() => `${activeLibraryUUID()}:${selectedRootId()}`)
  const isScanning = createMemo(() => appState().scanning)
  const totalOnline = createMemo(() => appState().totalOnline)
  const totalMissing = createMemo(() => appState().totalMissing)
  const activeRoots = createMemo(() => appState().roots ?? EMPTY_ROOTS)
  const hasRoots = createMemo(() => activeRoots().length > 0)
  const registeredLibraries = createMemo(() => appState().libraries ?? EMPTY_LIBRARIES)
  const activeWarnings = createMemo(() =>
    warningsDismissed() ? EMPTY_WARNINGS : (appState().warnings ?? EMPTY_WARNINGS),
  )

  const currentViewTitle = createMemo(() => {
    const rid = selectedRootId()
    if (rid === 0) {
      return 'All Photos'
    }
    const found = activeRoots().find((r) => r.id === rid)
    return found?.label || 'Folder'
  })

  const currentViewScanning = createMemo(() => {
    const rid = selectedRootId()
    if (rid === 0) {
      return isScanning()
    }
    return activeRoots().some((r) => r.id === rid && r.scanning)
  })

  let actionInFlight = false
  let currentSelectedRootId = 0

  const updateSelectedRootId = (nextId: number) => {
    currentSelectedRootId = nextId
    setSelectedRootId(nextId)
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
    setErrorNotice,
  })

  const snapshot = createLibrarySnapshotCoordinator({
    api,
    getAppState: appState,
    setAppState,
    setScanProgress,
    setPrewarm,
    setThumbhashProgress,
    setAssets,
    getSelectedRootId: () => currentSelectedRootId,
    updateSelectedRootId,
    setWailsConnected,
    setWarningsDismissed,
    setErrorNotice,
    resetThumbhashOverrides,
    resetDetailCache: detail.resetDetailCache,
    syncConfirmedAssets: detail.syncConfirmedAssets,
    onViewWillChange: deps.onViewWillChange,
    onViewSwapFailed: deps.onViewSwapFailed,
    onViewReset: deps.onViewReset,
  })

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
      setErrorNotice(errorMessage(err))
      return false
    } finally {
      actionInFlight = false
      setBusy(false)
    }
  }

  const start = () => {
    void snapshot.refreshData(0)

    return subscribeLibraryEvents({
      subscribeFolioEvents: api.subscribeFolioEvents,
      getActiveLibraryUUID: () => appState().activeLibrary.uuid,
      getSelectedRootId: () => currentSelectedRootId,
      setAssets,
      setScanProgress,
      setAppState,
      setThumbhashProgress,
      setThumbhashById,
      setLastScanOutcome,
      setErrorNotice,
      bumpRetryFailedEpoch: () => setRetryFailedEpoch((n) => n + 1),
      handleIncomingScanAssets: detail.handleIncomingScanAssets,
      snapshot,
    })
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
    selectedRootId,
    thumbEpoch,
    retryFailedEpoch,
    busy,
    addingRoot,
    errorNotice,
    activeLibrary,
    activeLibraryUUID,
    viewKey,
    isScanning,
    totalOnline,
    totalMissing,
    activeRoots,
    hasRoots,
    registeredLibraries,
    activeWarnings,
    currentViewTitle,
    currentViewScanning,
    start,
    refreshData: (rootID?: number) => snapshot.refreshData(rootID),
    selectRoot: (rootID: number) => {
      if (rootID === currentSelectedRootId) {
        return
      }
      deps.onViewWillChange?.()
      updateSelectedRootId(rootID)
      deps.onViewReset?.()
      void snapshot.refreshData(rootID, { isViewSwap: true })
    },
    switchLibrary: (dir: string) => {
      void runAction(() => snapshot.applyLibrarySwitchSnapshot(() => api.switchLibrary(dir), { preBuffer: true }))
    },
    createLibrary: async (name: string, useCustomDir: boolean) => {
      return await runAction(() =>
        snapshot.applyLibrarySwitchSnapshot(() => api.createLibrary(name, useCustomDir), { preBuffer: !useCustomDir }),
      )
    },
    openLibraryDialog: () => {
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
    loadAssetDetail: detail.loadAssetDetail,
    setAssetRating: (assetID: number, rating: number) => {
      if (rating < 0 || rating > 5) {
        return
      }
      detail.runOptimisticTriage(assetID, { rating })
    },
    setAssetPickStatus: (assetID: number, pickStatus: 'none' | 'pick' | 'reject') => {
      detail.runOptimisticTriage(assetID, { pickStatus })
    },
    updateAssetTextMetadata: detail.updateAssetTextMetadata,
    updateAssetExifOverride: detail.updateAssetExifOverride,
  }
}

export const LibraryContext = createContext<LibraryStore>()

export function useLibraryStore(): LibraryStore {
  return useContext(LibraryContext)
}
