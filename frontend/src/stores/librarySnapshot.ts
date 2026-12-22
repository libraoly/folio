import type {
  AppStateDTO,
  AssetDTO,
  LibraryDTO,
  PrewarmProgressDTO,
  RootDTO,
  ScanProgressDTO,
  TagDTO,
  ThumbhashProgressDTO,
  ThumbhashUpdateDTO,
} from '@/platform/bindings'
import { errorMessage } from '@/lib/error'
import { mergeScanBatchAssets, patchAssetThumbhashes } from './assetMerge'

export const EMPTY_SCAN_PROGRESS: ScanProgressDTO = { active: false, scanned: 0, total: 0 }
export const EMPTY_PREWARM: PrewarmProgressDTO = { active: false, manual: false, completed: 0, total: 0 }
export const EMPTY_THUMBHASH: ThumbhashProgressDTO = { active: false, completed: 0, total: 0 }
export const EMPTY_LIBRARIES: LibraryDTO[] = []
export const EMPTY_ROOTS: RootDTO[] = []
export const EMPTY_TAGS: TagDTO[] = []
export const EMPTY_WARNINGS: string[] = []

export const EMPTY_APP_STATE: AppStateDTO = {
  activeLibrary: { uuid: '', name: 'Folio', dir: '', lastOpened: 0, active: true },
  libraries: EMPTY_LIBRARIES,
  roots: EMPTY_ROOTS,
  tags: EMPTY_TAGS,
  totalOnline: 0,
  totalMissing: 0,
  warnings: EMPTY_WARNINGS,
  scanning: false,
  scanProgress: EMPTY_SCAN_PROGRESS,
  prewarm: EMPTY_PREWARM,
  thumbhash: EMPTY_THUMBHASH,
}

export interface SnapshotCoordinatorDeps {
  api: {
    isWailsRuntime: () => boolean
    getAppState: () => Promise<AppStateDTO>
    listAssets: (rootID: number) => Promise<AssetDTO[]>
    listAssetsByTag: (tagID: number) => Promise<AssetDTO[]>
  }
  getAppState: () => AppStateDTO
  setAppState: (updater: AppStateDTO | ((prev: AppStateDTO) => AppStateDTO)) => void
  setScanProgress: (progress: ScanProgressDTO) => void
  setPrewarm: (progress: PrewarmProgressDTO) => void
  setThumbhashProgress: (progress: ThumbhashProgressDTO) => void
  setAssets: (assets: AssetDTO[]) => void
  getSelectedRootId: () => number
  updateSelectedRootId: (nextId: number) => void
  getSelectedTagId: () => number
  updateSelectedTagId: (nextId: number) => void
  setWailsConnected: (connected: boolean) => void
  setWarningsDismissed: (dismissed: boolean) => void
  setErrorNotice: (msg: string | null) => void
  resetThumbhashOverrides: () => void
  resetDetailCache: () => void
  syncConfirmedAssets: (list: readonly AssetDTO[]) => void
  onViewWillChange?: () => void
  onViewSwapFailed?: () => void
  onViewReset?: () => void
}

interface BufferedScanBatch {
  libraryUuid: string
  assets: AssetDTO[]
  missingIds: number[]
}

interface BufferedThumbhashBatch {
  libraryUuid: string
  updates: ThumbhashUpdateDTO[]
}

interface BufferedPrewarm {
  libraryUuid: string
  active: boolean
  manual: boolean
  completed: number
  total: number
  rootIds: number[]
}

interface BufferedThumbhashProgress {
  libraryUuid: string
  active: boolean
  completed: number
  total: number
}

export function createLibrarySnapshotCoordinator(deps: SnapshotCoordinatorDeps) {
  let mutatingSnapshotInFlight = false
  let pendingExternalRefresh = false
  let refreshSeq = 0
  let snapshotInFlight = false
  let pendingSnapshotLibUUID = ''
  let bufferedScanBatches: BufferedScanBatch[] = []
  let bufferedThumbhashes: BufferedThumbhashBatch[] = []
  let bufferedPrewarm: BufferedPrewarm | null = null
  let bufferedThumbhashProgress: BufferedThumbhashProgress | null = null

  const shouldBufferFor = (libUUID: string) => !pendingSnapshotLibUUID || !libUUID || libUUID === pendingSnapshotLibUUID

  const beginSnapshot = (libUUID = deps.getAppState().activeLibrary.uuid) => {
    const seq = ++refreshSeq
    snapshotInFlight = true
    pendingSnapshotLibUUID = libUUID
    bufferedScanBatches = []
    bufferedThumbhashes = []
    bufferedPrewarm = null
    bufferedThumbhashProgress = null
    return seq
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

  const applyBufferedUpdates = (
    initialAssets: AssetDTO[],
    libUUID: string,
    rootID: number,
    tagID: number,
  ): AssetDTO[] => {
    let merged = initialAssets
    for (const batch of bufferedScanBatches) {
      if (libUUID && batch.libraryUuid && batch.libraryUuid !== libUUID) {
        continue
      }
      merged = mergeScanBatchAssets(merged, batch.assets, batch.missingIds, rootID, tagID)
    }
    for (const batch of bufferedThumbhashes) {
      if (libUUID && batch.libraryUuid && batch.libraryUuid !== libUUID) {
        continue
      }
      merged = patchAssetThumbhashes(merged, batch.updates)
    }
    return merged
  }

  const applyPrewarmUpdate = (
    active: boolean,
    manual: boolean,
    completed: number,
    total: number,
    rootIds: readonly number[],
  ) => {
    deps.setPrewarm({ active, manual, completed, total })
    const activeIds = new Set(rootIds)
    deps.setAppState((prev) => {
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
    deps.setAppState(resolvedState)
    deps.setScanProgress(resolvedState.scanProgress ?? EMPTY_SCAN_PROGRESS)
    deps.setPrewarm(resolvedPrewarm)
    deps.setThumbhashProgress(resolvedThumbhash)
  }

  const commitSnapshotAssets = (nextState: AppStateDTO, nextAssets: AssetDTO[], rootID: number, tagID: number) => {
    const mergedAssets = applyBufferedUpdates(nextAssets, nextState.activeLibrary.uuid, rootID, tagID)
    applyAppStateSnapshot(nextState)
    deps.resetThumbhashOverrides()
    deps.syncConfirmedAssets(mergedAssets)
    deps.setAssets(mergedAssets)
  }

  const loadViewAssets = async (rootID: number, tagID: number) => {
    if (tagID > 0) {
      return await deps.api.listAssetsByTag(tagID)
    }
    return await deps.api.listAssets(rootID)
  }

  const refreshData = async (
    rootID = deps.getSelectedRootId(),
    options: { isViewSwap?: boolean; tagID?: number } = {},
  ) => {
    const seq = beginSnapshot()
    try {
      const nextState = await deps.api.getAppState()
      if (seq !== refreshSeq) {
        if (options.isViewSwap) {
          deps.onViewSwapFailed?.()
        }
        return
      }
      pendingSnapshotLibUUID = nextState.activeLibrary.uuid
      deps.setWailsConnected(true)
      const nextRoots = nextState.roots ?? EMPTY_ROOTS
      const nextTags = nextState.tags ?? EMPTY_TAGS
      const requestedTag = options.tagID ?? deps.getSelectedTagId()
      const resolvedTag = requestedTag !== 0 && !nextTags.some((t) => t.id === requestedTag) ? 0 : requestedTag
      const resolvedRoot = resolvedTag > 0 ? 0 : rootID !== 0 && !nextRoots.some((r) => r.id === rootID) ? 0 : rootID
      const nextAssets = await loadViewAssets(resolvedRoot, resolvedTag)
      if (seq !== refreshSeq) {
        if (options.isViewSwap) {
          deps.onViewSwapFailed?.()
        }
        return
      }
      if (resolvedRoot !== deps.getSelectedRootId()) {
        deps.updateSelectedRootId(resolvedRoot)
      }
      if (resolvedTag !== deps.getSelectedTagId()) {
        deps.updateSelectedTagId(resolvedTag)
      }
      commitSnapshotAssets(nextState, nextAssets, resolvedRoot, resolvedTag)
    } catch (err) {
      if (seq !== refreshSeq) {
        return
      }
      if (options.isViewSwap) {
        deps.onViewSwapFailed?.()
      }
      if (!deps.api.isWailsRuntime()) {
        deps.setWailsConnected(false)
        return
      }
      deps.setErrorNotice(errorMessage(err))
    } finally {
      finishSnapshot(seq)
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
        void refreshData(deps.getSelectedRootId())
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
        const nextAssets = await deps.api.listAssets(0)
        if (seq !== refreshSeq) {
          deps.onViewSwapFailed?.()
          return false
        }
        deps.updateSelectedRootId(0)
        deps.updateSelectedTagId(0)
        deps.setWarningsDismissed(false)
        deps.onViewReset?.()
        deps.resetDetailCache()
        commitSnapshotAssets(next, nextAssets, 0, 0)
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

  const applyRootListAssetsSnapshot = async (next: AppStateDTO): Promise<boolean> => {
    return await withMutatingSnapshot(async () => {
      const targetRoot = deps.getSelectedRootId()
      const targetTag = deps.getSelectedTagId()
      const seq = beginSnapshot(next.activeLibrary.uuid)
      try {
        const nextAssets = await loadViewAssets(targetRoot, targetTag)
        if (seq !== refreshSeq) {
          return false
        }
        commitSnapshotAssets(next, nextAssets, targetRoot, targetTag)
        return true
      } finally {
        finishSnapshot(seq)
      }
    })
  }

  const applyRemoveRootSnapshot = async (rootID: number, removeFn: (id: number) => Promise<AppStateDTO>) => {
    return await withMutatingSnapshot(async () => {
      const nextRoot = deps.getSelectedRootId() === rootID ? 0 : deps.getSelectedRootId()
      const nextTag = deps.getSelectedTagId()
      const seq = beginSnapshot()
      try {
        const next = await removeFn(rootID)
        if (seq !== refreshSeq) {
          return false
        }
        pendingSnapshotLibUUID = next.activeLibrary.uuid
        const nextAssets = await loadViewAssets(nextRoot, nextTag)
        if (seq !== refreshSeq) {
          return false
        }
        deps.updateSelectedRootId(nextRoot)
        deps.onViewReset?.()
        deps.resetDetailCache()
        commitSnapshotAssets(next, nextAssets, nextRoot, nextTag)
        return true
      } finally {
        finishSnapshot(seq)
      }
    })
  }

  return {
    refreshData,
    applyPrewarmUpdate,
    applyLibrarySwitchSnapshot,
    applyRootListAssetsSnapshot,
    applyRemoveRootSnapshot,
    isSnapshotInFlight: () => snapshotInFlight,
    isMutatingSnapshotInFlight: () => mutatingSnapshotInFlight,
    markPendingExternalRefresh: () => {
      pendingExternalRefresh = true
    },
    bufferScanBatch: (batch: BufferedScanBatch) => {
      if (shouldBufferFor(batch.libraryUuid)) {
        bufferedScanBatches.push(batch)
      }
    },
    bufferPrewarm: (state: BufferedPrewarm) => {
      if (shouldBufferFor(state.libraryUuid)) {
        bufferedPrewarm = state
      }
    },
    bufferThumbhashProgress: (state: BufferedThumbhashProgress) => {
      if (shouldBufferFor(state.libraryUuid)) {
        bufferedThumbhashProgress = state
      }
    },
    bufferThumbhashes: (batch: BufferedThumbhashBatch) => {
      if (shouldBufferFor(batch.libraryUuid)) {
        bufferedThumbhashes.push(batch)
      }
    },
  }
}
