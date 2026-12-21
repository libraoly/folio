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
  type ThumbhashUpdateDTO,
} from '@/platform/bindings'
import { isWailsRuntime } from '@/platform/runtime'
import { mergeScanBatchAssets, patchAssetInList, patchAssetThumbhashes } from './assetMerge'

const EMPTY_SCAN_PROGRESS: ScanProgressDTO = { active: false, scanned: 0, total: 0 }
const EMPTY_PREWARM: PrewarmProgressDTO = { active: false, manual: false, completed: 0, total: 0 }
const EMPTY_THUMBHASH: ThumbhashProgressDTO = { active: false, completed: 0, total: 0 }
const EMPTY_LIBRARIES: LibraryDTO[] = []
const EMPTY_ROOTS: RootDTO[] = []
const EMPTY_WARNINGS: string[] = []

export const EMPTY_APP_STATE: AppStateDTO = {
  activeLibrary: { uuid: '', name: 'Folio', dir: '', lastOpened: 0, active: true },
  libraries: EMPTY_LIBRARIES,
  roots: EMPTY_ROOTS,
  totalOnline: 0,
  totalMissing: 0,
  warnings: EMPTY_WARNINGS,
  scanning: false,
  scanProgress: EMPTY_SCAN_PROGRESS,
  prewarm: EMPTY_PREWARM,
  thumbhash: EMPTY_THUMBHASH,
}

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

export interface ScanOutcome {
  seq: number
  libraryUuid: string
  ok: boolean
}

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
  const [detailById, setDetailById] = createStore<Record<number, AssetDetailDTO>>({})
  const [detailLoadingId, setDetailLoadingId] = createSignal<number | null>(null)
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
  let mutatingSnapshotInFlight = false
  let pendingExternalRefresh = false
  let refreshSeq = 0
  let detailReqSeq = 0
  const assetWriteChain = new Map<number, Promise<void>>()
  const assetWriteVersion = new Map<number, number>()
  const confirmedAssetState = new Map<number, AssetDTO>()
  let snapshotInFlight = false
  let pendingSnapshotLibUUID = ''
  let bufferedScanBatches: Array<{
    libraryUuid: string
    assets: AssetDTO[]
    missingIds: number[]
  }> = []
  let bufferedThumbhashes: Array<{
    libraryUuid: string
    updates: ThumbhashUpdateDTO[]
  }> = []
  let bufferedPrewarm: {
    libraryUuid: string
    active: boolean
    manual: boolean
    completed: number
    total: number
    rootIds: number[]
  } | null = null
  let bufferedThumbhashProgress: {
    libraryUuid: string
    active: boolean
    completed: number
    total: number
  } | null = null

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

  const resetDetailCache = () => {
    detailReqSeq += 1
    setDetailLoadingId(null)
    confirmedAssetState.clear()
    setDetailById((draft) => {
      for (const key of Object.keys(draft)) {
        delete draft[Number(key)]
      }
    })
  }

  const syncConfirmedAssets = (list: readonly AssetDTO[]) => {
    confirmedAssetState.clear()
    for (const item of list) {
      confirmedAssetState.set(item.id, item)
    }
    const nextById = new Map(list.map((item) => [item.id, item]))
    setDetailById((draft) => {
      for (const key of Object.keys(draft)) {
        const id = Number(key)
        const latest = nextById.get(id)
        if (!latest || draft[id].asset.rev !== latest.rev) {
          delete draft[id]
        }
      }
    })
  }

  const enqueueAssetWrite = (assetID: number, task: () => Promise<void>): Promise<void> => {
    const prev = assetWriteChain.get(assetID) ?? Promise.resolve()
    const next = prev.catch(() => undefined).then(task)
    const tracked = next.finally(() => {
      if (assetWriteChain.get(assetID) === tracked) {
        assetWriteChain.delete(assetID)
      }
    })
    assetWriteChain.set(assetID, tracked)
    return tracked
  }

  const beginSnapshot = (libUUID = appState().activeLibrary.uuid) => {
    const seq = ++refreshSeq
    snapshotInFlight = true
    pendingSnapshotLibUUID = libUUID
    bufferedScanBatches = []
    bufferedThumbhashes = []
    bufferedPrewarm = null
    bufferedThumbhashProgress = null
    return seq
  }

  const applyBufferedUpdates = (initialAssets: AssetDTO[], libUUID: string, rootID: number): AssetDTO[] => {
    let merged = initialAssets
    for (const batch of bufferedScanBatches) {
      if (libUUID && batch.libraryUuid && batch.libraryUuid !== libUUID) {
        continue
      }
      merged = mergeScanBatchAssets(merged, batch.assets, batch.missingIds, rootID)
    }
    for (const batch of bufferedThumbhashes) {
      if (libUUID && batch.libraryUuid && batch.libraryUuid !== libUUID) {
        continue
      }
      merged = patchAssetThumbhashes(merged, batch.updates)
    }
    return merged
  }

  const finishSnapshot = (seq: number) => {
    if (seq === refreshSeq) {
      snapshotInFlight = false
      pendingSnapshotLibUUID = ''
      bufferedScanBatches = []
      bufferedThumbhashes = []
      bufferedPrewarm = null
      bufferedThumbhashProgress = null
    }
  }

  const applyPrewarmUpdate = (
    active: boolean,
    manual: boolean,
    completed: number,
    total: number,
    rootIds: readonly number[],
  ) => {
    setPrewarm({ active, manual, completed, total })
    const activeIds = new Set(rootIds)
    setAppState((prev) => {
      const prevRoots = prev.roots ?? []
      let rootsChanged = false
      const mappedRoots = prevRoots.map((r) => {
        const nextPrewarming = active && activeIds.has(r.id)
        if (r.prewarming === nextPrewarming) {
          return r
        }
        rootsChanged = true
        return {
          ...r,
          prewarming: nextPrewarming,
        }
      })
      return rootsChanged ? { ...prev, roots: mappedRoots } : prev
    })
  }

  const applyAppStateSnapshot = (next: AppStateDTO) => {
    let resolvedState = next
    let resolvedPrewarm = next.prewarm ?? EMPTY_PREWARM
    if (
      bufferedPrewarm &&
      (!next.activeLibrary.uuid ||
        !bufferedPrewarm.libraryUuid ||
        bufferedPrewarm.libraryUuid === next.activeLibrary.uuid)
    ) {
      const activeIds = new Set(bufferedPrewarm.rootIds)
      const prevRoots = next.roots ?? []
      let rootsChanged = false
      const mappedRoots = prevRoots.map((r) => {
        const nextPrewarming = bufferedPrewarm!.active && activeIds.has(r.id)
        if (r.prewarming === nextPrewarming) {
          return r
        }
        rootsChanged = true
        return { ...r, prewarming: nextPrewarming }
      })
      resolvedPrewarm = {
        active: bufferedPrewarm.active,
        manual: bufferedPrewarm.manual,
        completed: bufferedPrewarm.completed,
        total: bufferedPrewarm.total,
      }
      resolvedState = {
        ...next,
        roots: rootsChanged ? mappedRoots : prevRoots,
        prewarm: resolvedPrewarm,
      }
    }
    let resolvedThumbhash = next.thumbhash ?? EMPTY_THUMBHASH
    if (
      bufferedThumbhashProgress &&
      (!next.activeLibrary.uuid ||
        !bufferedThumbhashProgress.libraryUuid ||
        bufferedThumbhashProgress.libraryUuid === next.activeLibrary.uuid)
    ) {
      resolvedThumbhash = {
        active: bufferedThumbhashProgress.active,
        completed: bufferedThumbhashProgress.completed,
        total: bufferedThumbhashProgress.total,
      }
      resolvedState = {
        ...resolvedState,
        thumbhash: resolvedThumbhash,
      }
    }
    setAppState(resolvedState)
    setScanProgress(resolvedState.scanProgress ?? EMPTY_SCAN_PROGRESS)
    setPrewarm(resolvedPrewarm)
    setThumbhashProgress(resolvedThumbhash)
  }

  const refreshData = async (rootID = currentSelectedRootId, options: { isViewSwap?: boolean } = {}) => {
    const seq = beginSnapshot()
    try {
      const nextState = await api.getAppState()
      if (seq !== refreshSeq) {
        if (options.isViewSwap) {
          deps.onViewSwapFailed?.()
        }
        return
      }
      pendingSnapshotLibUUID = nextState.activeLibrary.uuid
      setWailsConnected(true)
      const nextRoots = nextState.roots ?? EMPTY_ROOTS
      const resolvedRoot = rootID !== 0 && !nextRoots.some((r) => r.id === rootID) ? 0 : rootID
      const nextAssets = await api.listAssets(resolvedRoot)
      if (seq !== refreshSeq) {
        if (options.isViewSwap) {
          deps.onViewSwapFailed?.()
        }
        return
      }
      const mergedAssets = applyBufferedUpdates(nextAssets, nextState.activeLibrary.uuid, resolvedRoot)
      if (resolvedRoot !== currentSelectedRootId) {
        updateSelectedRootId(resolvedRoot)
      }
      applyAppStateSnapshot(nextState)
      resetThumbhashOverrides()
      syncConfirmedAssets(mergedAssets)
      setAssets(mergedAssets)
    } catch (err) {
      if (seq !== refreshSeq) {
        return
      }
      if (options.isViewSwap) {
        deps.onViewSwapFailed?.()
      }
      if (!api.isWailsRuntime()) {
        setWailsConnected(false)
        return
      }
      setErrorNotice(errorMessage(err))
    } finally {
      finishSnapshot(seq)
    }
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
      setErrorNotice(errorMessage(err))
      return false
    } finally {
      actionInFlight = false
      setBusy(false)
    }
  }

  const withMutatingSnapshot = async <T>(fn: () => Promise<T>): Promise<T> => {
    mutatingSnapshotInFlight = true
    try {
      return await fn()
    } finally {
      mutatingSnapshotInFlight = false
      if (pendingExternalRefresh) {
        pendingExternalRefresh = false
        void refreshData(currentSelectedRootId)
      }
    }
  }

  const applyLibrarySwitchSnapshot = async (
    fetchState: () => Promise<AppStateDTO | null>,
    options: { preBuffer?: boolean } = {},
  ): Promise<boolean> => {
    return await withMutatingSnapshot(async () => {
      let seq = 0
      let startedSnapshot = false
      let willChangeCalled = false
      try {
        let next: AppStateDTO | null
        if (options.preBuffer) {
          seq = beginSnapshot('')
          startedSnapshot = true
          next = await fetchState()
          if (next === null || seq !== refreshSeq) {
            return false
          }
          pendingSnapshotLibUUID = next.activeLibrary.uuid
        } else {
          next = await fetchState()
          if (next === null) {
            return false
          }
          seq = beginSnapshot(next.activeLibrary.uuid)
          startedSnapshot = true
        }

        deps.onViewWillChange?.()
        willChangeCalled = true
        const nextAssets = await api.listAssets(0)
        if (seq !== refreshSeq) {
          deps.onViewSwapFailed?.()
          return false
        }
        const mergedAssets = applyBufferedUpdates(nextAssets, next.activeLibrary.uuid, 0)
        applyAppStateSnapshot(next)
        updateSelectedRootId(0)
        setWarningsDismissed(false)
        deps.onViewReset?.()
        resetThumbhashOverrides()
        resetDetailCache()
        syncConfirmedAssets(mergedAssets)
        setAssets(mergedAssets)
        return true
      } catch (err) {
        if (willChangeCalled) {
          deps.onViewSwapFailed?.()
        }
        throw err
      } finally {
        if (startedSnapshot) {
          finishSnapshot(seq)
        }
      }
    })
  }

  const start = () => {
    void refreshData(0)

    return api.subscribeFolioEvents({
      onStateChanged: (libraryUUID) => {
        const activeUUID = appState().activeLibrary.uuid
        if (activeUUID && libraryUUID && libraryUUID !== activeUUID) {
          return
        }
        if (mutatingSnapshotInFlight) {
          pendingExternalRefresh = true
          return
        }
        void refreshData(currentSelectedRootId)
      },
      onScanBatch: (batch) => {
        if (!batch) {
          return
        }
        const incoming = batch.assets ?? []
        const missingIds = batch.missingIds ?? []
        if (snapshotInFlight) {
          if (!pendingSnapshotLibUUID || !batch.libraryUuid || batch.libraryUuid === pendingSnapshotLibUUID) {
            bufferedScanBatches.push({
              libraryUuid: batch.libraryUuid,
              assets: incoming,
              missingIds,
            })
          }
          return
        }
        const activeUUID = appState().activeLibrary.uuid
        if (activeUUID && batch.libraryUuid && batch.libraryUuid !== activeUUID) {
          return
        }
        if (incoming.length > 0) {
          setThumbhashById((draft) => {
            for (const asset of incoming) {
              if (draft[asset.id] !== undefined) {
                delete draft[asset.id]
              }
            }
          })
          setDetailById((draft) => {
            for (const asset of incoming) {
              const cached = draft[asset.id]
              if (cached && cached.asset.rev !== asset.rev) {
                delete draft[asset.id]
              }
              const confirmed = confirmedAssetState.get(asset.id)
              if (confirmed && confirmed.rev !== asset.rev) {
                confirmedAssetState.set(asset.id, asset)
              }
            }
          })
        }
        setAssets((prev) => mergeScanBatchAssets(prev, incoming, missingIds, currentSelectedRootId))
        setScanProgress({ active: true, scanned: batch.scanned, total: batch.total })
        setAppState((prev) => {
          const countsByRoot = new Map((batch.roots ?? []).map((r) => [r.rootId, r]))
          const prevRoots = prev.roots ?? []
          let rootsChanged = false
          const mappedRoots = prevRoots.map((r) => {
            const snap = countsByRoot.get(r.id)
            if (
              !snap ||
              (r.status === snap.status && r.onlineCount === snap.onlineCount && r.missingCount === snap.missingCount)
            ) {
              return r
            }
            rootsChanged = true
            return {
              ...r,
              status: snap.status,
              onlineCount: snap.onlineCount,
              missingCount: snap.missingCount,
            }
          })
          if (
            !rootsChanged &&
            prev.totalOnline === batch.totalOnline &&
            prev.totalMissing === batch.totalMissing &&
            prev.scanning
          ) {
            return prev
          }
          return {
            ...prev,
            roots: rootsChanged ? mappedRoots : prevRoots,
            totalOnline: batch.totalOnline,
            totalMissing: batch.totalMissing,
            scanning: true,
          }
        })
      },
      onScanCompleted: (summary) => {
        const activeUUID = appState().activeLibrary.uuid
        if (activeUUID && summary?.libraryUuid && summary.libraryUuid !== activeUUID) {
          return
        }
        const ok = !summary?.canceled && !(summary?.errors && summary.errors.length > 0)
        setLastScanOutcome((prev) => ({
          seq: prev.seq + 1,
          libraryUuid: summary?.libraryUuid || activeUUID,
          ok,
        }))
        if (!summary?.canceled && summary?.errors && summary.errors.length > 0) {
          setErrorNotice(summary.errors[0])
        }
        if (
          !summary?.canceled &&
          ((summary?.touched ?? 0) > 0 || (summary?.relinked ?? 0) > 0 || (summary?.onlineRoots ?? 0) > 0)
        ) {
          setRetryFailedEpoch((n) => n + 1)
        }
        if (mutatingSnapshotInFlight) {
          pendingExternalRefresh = true
          return
        }
        void refreshData(currentSelectedRootId)
      },
      onPrewarmChanged: (st) => {
        if (!st) {
          return
        }
        if (snapshotInFlight) {
          if (!pendingSnapshotLibUUID || !st.libraryUuid || st.libraryUuid === pendingSnapshotLibUUID) {
            bufferedPrewarm = {
              libraryUuid: st.libraryUuid,
              active: st.active,
              manual: Boolean(st.manual),
              completed: st.completed,
              total: st.total,
              rootIds: st.rootIds ?? [],
            }
          }
          return
        }
        const activeUUID = appState().activeLibrary.uuid
        if (activeUUID && st.libraryUuid && st.libraryUuid !== activeUUID) {
          return
        }
        applyPrewarmUpdate(st.active, Boolean(st.manual), st.completed, st.total, st.rootIds ?? [])
      },
      onThumbhashProgress: (st) => {
        if (!st) {
          return
        }
        if (snapshotInFlight) {
          if (!pendingSnapshotLibUUID || !st.libraryUuid || st.libraryUuid === pendingSnapshotLibUUID) {
            bufferedThumbhashProgress = {
              libraryUuid: st.libraryUuid,
              active: st.active,
              completed: st.completed,
              total: st.total,
            }
          }
          return
        }
        const activeUUID = appState().activeLibrary.uuid
        if (activeUUID && st.libraryUuid && st.libraryUuid !== activeUUID) {
          return
        }
        setThumbhashProgress({ active: st.active, completed: st.completed, total: st.total })
      },
      onThumbhashesUpdated: (batch) => {
        if (!batch?.updates || batch.updates.length === 0) {
          return
        }
        if (snapshotInFlight) {
          if (!pendingSnapshotLibUUID || !batch.libraryUuid || batch.libraryUuid === pendingSnapshotLibUUID) {
            bufferedThumbhashes.push({
              libraryUuid: batch.libraryUuid,
              updates: batch.updates,
            })
          }
          return
        }
        const activeUUID = appState().activeLibrary.uuid
        if (activeUUID && batch.libraryUuid && batch.libraryUuid !== activeUUID) {
          return
        }
        const updates = batch.updates
        setThumbhashById((draft) => {
          for (const u of updates) {
            if (u.thumbhash && draft[u.id] !== u.thumbhash) {
              draft[u.id] = u.thumbhash
            }
          }
        })
      },
    })
  }

  const loadAssetDetail = async (
    assetID: number,
    options: { force?: boolean } = {},
  ): Promise<AssetDetailDTO | null> => {
    if (!api.isWailsRuntime() || assetID <= 0) {
      return null
    }
    const curAsset = assets().find((a) => a.id === assetID)
    const cached = detailById[assetID]
    if (!options.force && cached && (!curAsset || cached.asset.rev === curAsset.rev)) {
      return cached
    }

    const seq = ++detailReqSeq
    const libUUID = activeLibraryUUID()
    setDetailLoadingId(assetID)
    try {
      const detail = await api.getAssetDetail(assetID)
      if (seq !== detailReqSeq && detailLoadingId() === assetID) {
        return detail
      }
      if (activeLibraryUUID() !== libUUID) {
        return null
      }
      confirmedAssetState.set(assetID, detail.asset)
      const versionPending = (assetWriteVersion.get(assetID) ?? 0) > 0
      const currentRow = assets().find((a) => a.id === assetID)
      const resolvedDetail =
        versionPending && currentRow
          ? {
              ...detail,
              asset: {
                ...detail.asset,
                rating: currentRow.rating,
                pickStatus: currentRow.pickStatus,
              },
            }
          : detail
      setDetailById((draft) => {
        draft[assetID] = resolvedDetail
      })
      if (!versionPending) {
        setAssets((prev) => patchAssetInList(prev, detail.asset))
      }
      return resolvedDetail
    } catch (err) {
      if (seq === detailReqSeq) {
        setErrorNotice(errorMessage(err))
      }
      return null
    } finally {
      if (detailLoadingId() === assetID && seq === detailReqSeq) {
        setDetailLoadingId(null)
      }
    }
  }

  const runOptimisticTriage = (
    assetID: number,
    patch: { rating?: number; pickStatus?: 'none' | 'pick' | 'reject' },
  ) => {
    let optimistic: AssetDTO | null = null
    setAssets((prev) => {
      const cur = prev.find((a) => a.id === assetID)
      if (!cur) {
        return prev
      }
      if (!confirmedAssetState.has(assetID)) {
        confirmedAssetState.set(assetID, cur)
      }
      const nextRating = patch.rating ?? cur.rating
      const nextPick = patch.pickStatus ?? cur.pickStatus
      if (nextRating === cur.rating && nextPick === cur.pickStatus) {
        return prev
      }
      optimistic = {
        ...cur,
        rating: nextRating,
        pickStatus: nextPick,
      }
      return patchAssetInList(prev, optimistic)
    })

    if (!optimistic) {
      return
    }
    const nextAsset: AssetDTO = optimistic
    const nextVer = (assetWriteVersion.get(assetID) ?? 0) + 1
    assetWriteVersion.set(assetID, nextVer)

    if (detailById[assetID]) {
      setDetailById((draft) => {
        if (draft[assetID]) {
          draft[assetID] = {
            ...draft[assetID],
            asset: {
              ...draft[assetID].asset,
              rating: nextAsset.rating,
              pickStatus: nextAsset.pickStatus,
            },
          }
        }
      })
    }

    if (!api.isWailsRuntime()) {
      return
    }
    const libUUID = activeLibraryUUID()
    void enqueueAssetWrite(assetID, async () => {
      try {
        const updated = await api.updateAssetMetadata(assetID, {
          rating: patch.rating,
          pickStatus: patch.pickStatus,
        })
        if (activeLibraryUUID() !== libUUID) {
          return
        }
        confirmedAssetState.set(assetID, updated.asset)
        if (assetWriteVersion.get(assetID) === nextVer) {
          assetWriteVersion.delete(assetID)
          setAssets((prev) => patchAssetInList(prev, updated.asset))
          setDetailById((draft) => {
            draft[assetID] = updated
          })
        }
      } catch (err) {
        if (activeLibraryUUID() !== libUUID) {
          return
        }
        setErrorNotice(errorMessage(err))
        if (assetWriteVersion.get(assetID) === nextVer) {
          assetWriteVersion.delete(assetID)
          const fallback = confirmedAssetState.get(assetID)
          if (fallback) {
            setAssets((prev) => patchAssetInList(prev, fallback))
            if (detailById[assetID]) {
              setDetailById((draft) => {
                if (draft[assetID]) {
                  draft[assetID] = {
                    ...draft[assetID],
                    asset: fallback,
                  }
                }
              })
            }
          }
        }
      }
    })
  }

  const updateAssetTextMetadata = async (
    assetID: number,
    patch: { title?: string; caption?: string; alt?: string },
  ): Promise<boolean> => {
    if (!api.isWailsRuntime() || assetID <= 0) {
      return false
    }
    const libUUID = activeLibraryUUID()
    let ok = false
    await enqueueAssetWrite(assetID, async () => {
      try {
        const updated = await api.updateAssetMetadata(assetID, patch)
        if (activeLibraryUUID() !== libUUID) {
          return
        }
        confirmedAssetState.set(assetID, updated.asset)
        setDetailById((draft) => {
          draft[assetID] = updated
        })
        setAssets((prev) => patchAssetInList(prev, updated.asset))
        ok = true
      } catch (err) {
        if (activeLibraryUUID() === libUUID) {
          setErrorNotice(errorMessage(err))
        }
      }
    })
    return ok
  }

  const updateAssetExifOverride = async (assetID: number, patch: ExifOverridePatchDTO): Promise<boolean> => {
    if (!api.isWailsRuntime() || assetID <= 0) {
      return false
    }
    const libUUID = activeLibraryUUID()
    let ok = false
    await enqueueAssetWrite(assetID, async () => {
      try {
        const updated = await api.updateAssetExifOverride(assetID, patch)
        if (activeLibraryUUID() !== libUUID) {
          return
        }
        confirmedAssetState.set(assetID, updated.asset)
        setDetailById((draft) => {
          draft[assetID] = updated
        })
        setAssets((prev) => patchAssetInList(prev, updated.asset))
        ok = true
      } catch (err) {
        if (activeLibraryUUID() === libUUID) {
          setErrorNotice(errorMessage(err))
        }
      }
    })
    return ok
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
    detailById,
    detailLoadingId,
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
    refreshData,
    selectRoot: (rootID: number) => {
      if (rootID === currentSelectedRootId) {
        return
      }
      deps.onViewWillChange?.()
      updateSelectedRootId(rootID)
      deps.onViewReset?.()
      void refreshData(rootID, { isViewSwap: true })
    },
    switchLibrary: (dir: string) => {
      void runAction(() => applyLibrarySwitchSnapshot(() => api.switchLibrary(dir), { preBuffer: true }))
    },
    createLibrary: async (name: string, useCustomDir: boolean) => {
      return await runAction(() =>
        applyLibrarySwitchSnapshot(() => api.createLibrary(name, useCustomDir), { preBuffer: !useCustomDir }),
      )
    },
    openLibraryDialog: () => {
      void runAction(() => applyLibrarySwitchSnapshot(() => api.openLibraryDialog(), { preBuffer: false }))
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
        const resolved = next
        return await withMutatingSnapshot(async () => {
          const targetRoot = currentSelectedRootId
          const seq = beginSnapshot(resolved.activeLibrary.uuid)
          try {
            const nextAssets = await api.listAssets(targetRoot)
            if (seq !== refreshSeq) {
              return false
            }
            const mergedAssets = applyBufferedUpdates(nextAssets, resolved.activeLibrary.uuid, targetRoot)
            applyAppStateSnapshot(resolved)
            resetThumbhashOverrides()
            syncConfirmedAssets(mergedAssets)
            setAssets(mergedAssets)
            return true
          } finally {
            finishSnapshot(seq)
          }
        })
      })
    },
    relocateRoot: (rootID: number) => {
      void runAction(async () => {
        const next = await api.relocateRootDialog(rootID)
        if (next === null) {
          return false
        }
        return await withMutatingSnapshot(async () => {
          const targetRoot = currentSelectedRootId
          const seq = beginSnapshot(next.activeLibrary.uuid)
          try {
            const nextAssets = await api.listAssets(targetRoot)
            if (seq !== refreshSeq) {
              return false
            }
            const mergedAssets = applyBufferedUpdates(nextAssets, next.activeLibrary.uuid, targetRoot)
            applyAppStateSnapshot(next)
            resetThumbhashOverrides()
            syncConfirmedAssets(mergedAssets)
            setAssets(mergedAssets)
            return true
          } finally {
            finishSnapshot(seq)
          }
        })
      })
    },
    removeRoot: async (rootID: number) => {
      return await runAction(() =>
        withMutatingSnapshot(async () => {
          const nextRoot = currentSelectedRootId === rootID ? 0 : currentSelectedRootId
          const seq = beginSnapshot()
          try {
            const next = await api.removeRoot(rootID)
            if (seq !== refreshSeq) {
              return false
            }
            pendingSnapshotLibUUID = next.activeLibrary.uuid
            const nextAssets = await api.listAssets(nextRoot)
            if (seq !== refreshSeq) {
              return false
            }
            const mergedAssets = applyBufferedUpdates(nextAssets, next.activeLibrary.uuid, nextRoot)
            updateSelectedRootId(nextRoot)
            deps.onViewReset?.()
            applyAppStateSnapshot(next)
            resetThumbhashOverrides()
            resetDetailCache()
            syncConfirmedAssets(mergedAssets)
            setAssets(mergedAssets)
            return true
          } finally {
            finishSnapshot(seq)
          }
        }),
      )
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
    loadAssetDetail,
    setAssetRating: (assetID: number, rating: number) => {
      if (rating < 0 || rating > 5) {
        return
      }
      runOptimisticTriage(assetID, { rating })
    },
    setAssetPickStatus: (assetID: number, pickStatus: 'none' | 'pick' | 'reject') => {
      runOptimisticTriage(assetID, { pickStatus })
    },
    updateAssetTextMetadata,
    updateAssetExifOverride,
  }
}

export const LibraryContext = createContext<LibraryStore>()

export function useLibraryStore(): LibraryStore {
  return useContext(LibraryContext)
}
