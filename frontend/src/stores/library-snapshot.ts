import {
  areFiltersEqual,
  createFilterForScope,
  isFilterActive,
  sanitizeFilterAgainstCatalog,
  toAssetFilterDTO,
  type AssetFilterState,
  type BaseScope,
  type GridScrollBookmark,
} from '@/lib/filter'
import type {
  AppStateDTO,
  AssetDTO,
  AssetFilterDTO,
  CollectionDTO,
  ExportProgressDTO,
  FormatFacetDTO,
  LibraryDTO,
  PrewarmProgressDTO,
  RootDTO,
  ScanProgressDTO,
  TagDTO,
  ThumbhashProgressDTO,
  ThumbhashUpdateDTO,
  YearFacetDTO,
} from '@/platform/bindings'
import { mergeScanBatchAssets, patchAssetThumbhashes } from './asset-merge'

export const EMPTY_SCAN_PROGRESS: ScanProgressDTO = { active: false, scanned: 0, total: 0 }
export const EMPTY_PREWARM: PrewarmProgressDTO = { active: false, manual: false, completed: 0, total: 0 }
export const EMPTY_THUMBHASH: ThumbhashProgressDTO = { active: false, completed: 0, total: 0 }
export const EMPTY_EXPORT_PROGRESS: ExportProgressDTO = {
  libraryUuid: '',
  jobId: '',
  active: false,
  label: '',
  destinationDir: '',
  completed: 0,
  succeeded: 0,
  skipped: 0,
  failed: 0,
  total: 0,
  queuedJobs: 0,
  currentFilename: '',
}
export const EMPTY_SUPPORTED_EXPORT_FORMATS: string[] = ['jpeg', 'png', 'webp']
export const EMPTY_LIBRARIES: LibraryDTO[] = []
export const EMPTY_ROOTS: RootDTO[] = []
export const EMPTY_TAGS: TagDTO[] = []
export const EMPTY_COLLECTIONS: CollectionDTO[] = []
export const EMPTY_FORMATS: FormatFacetDTO[] = []
export const EMPTY_YEARS: YearFacetDTO[] = []
export const EMPTY_WARNINGS: string[] = []

export const EMPTY_APP_STATE: AppStateDTO = {
  activeLibrary: { uuid: '', name: 'Folio', dir: '', lastOpened: 0, active: true, exists: true },
  libraries: EMPTY_LIBRARIES,
  roots: EMPTY_ROOTS,
  tags: EMPTY_TAGS,
  collections: EMPTY_COLLECTIONS,
  formats: EMPTY_FORMATS,
  years: EMPTY_YEARS,
  totalOnline: 0,
  totalMissing: 0,
  warnings: EMPTY_WARNINGS,
  scanning: false,
  scanProgress: EMPTY_SCAN_PROGRESS,
  prewarm: EMPTY_PREWARM,
  thumbhash: EMPTY_THUMBHASH,
  export: EMPTY_EXPORT_PROGRESS,
  supportedExportFormats: EMPTY_SUPPORTED_EXPORT_FORMATS,
  defaultExportDir: '',
  appearance: 'system',
  language: 'system',
}

export type QueryAssetsPromise = Promise<AssetDTO[]> & { cancel?: (cause?: unknown) => void }

export interface SnapshotCoordinatorDeps {
  api: {
    isWailsRuntime: () => boolean
    getAppState: () => Promise<AppStateDTO>
    queryAssets: (filter: AssetFilterDTO) => QueryAssetsPromise
  }
  getAppState: () => AppStateDTO
  setAppState: (updater: AppStateDTO | ((prev: AppStateDTO) => AppStateDTO)) => void
  setScanProgress: (progress: ScanProgressDTO) => void
  setPrewarm: (progress: PrewarmProgressDTO) => void
  setThumbhashProgress: (progress: ThumbhashProgressDTO) => void
  setExportProgress: (progress: ExportProgressDTO) => void
  getAssets: () => AssetDTO[]
  setAssets: (assets: AssetDTO[]) => void
  setQueryLoading: (loading: boolean) => void
  getBaseScope: () => BaseScope
  updateBaseScope: (next: BaseScope) => void
  getFilter: () => AssetFilterState
  updateFilter: (next: AssetFilterState) => void
  clearPreFilterBookmark: () => void
  setWailsConnected: (connected: boolean) => void
  setWarningsDismissed: (dismissed: boolean) => void
  reportError: (err: unknown, options?: { persistent?: boolean }) => void
  resetThumbhashOverrides: () => void
  resetDetailCache: () => void
  syncConfirmedAssets: (list: readonly AssetDTO[]) => void
  getInitialized?: () => boolean
  setInitialized?: (done: boolean) => void
  onViewWillChange?: () => void
  onViewSwapFailed?: () => void
  onViewReset?: () => void
  onPrepareFilterTransition?: (mode: 'anchor' | 'restore', restoreBookmark?: GridScrollBookmark | null) => void
  onScheduleMountScrollRestore?: (bookmark: GridScrollBookmark | null) => void
  onSyncAppState?: (nextState: AppStateDTO) => void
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

function isCanceledError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'CancelError' || err.name === 'CancelledRejectionError')
}

export function createLibrarySnapshotCoordinator(deps: SnapshotCoordinatorDeps) {
  let mutatingSnapshotInFlight = false
  let pendingExternalRefresh = false
  let refreshSeq = 0
  let snapshotInFlight = false
  let pendingSnapshotLibUUID = ''
  let activeQueryPromise: QueryAssetsPromise | null = null
  let bufferedScanBatches = new Map<string, { assetsById: Map<number, AssetDTO>; missingIds: Set<number> }>()
  let bufferedThumbhashes = new Map<string, Map<number, string>>()
  let bufferedPrewarm: BufferedPrewarm | null = null
  let bufferedThumbhashProgress: BufferedThumbhashProgress | null = null
  let bufferedExportProgress: ExportProgressDTO | null = null

  const shouldBufferFor = (libUUID: string) => !pendingSnapshotLibUUID || !libUUID || libUUID === pendingSnapshotLibUUID

  const cancelActiveQuery = () => {
    const cur = activeQueryPromise
    activeQueryPromise = null
    cur?.cancel?.('superseded')
  }

  const beginSnapshot = (libUUID = deps.getAppState().activeLibrary.uuid) => {
    cancelActiveQuery()
    const seq = ++refreshSeq
    snapshotInFlight = true
    pendingSnapshotLibUUID = libUUID
    bufferedScanBatches.clear()
    bufferedThumbhashes.clear()
    bufferedPrewarm = null
    bufferedThumbhashProgress = null
    bufferedExportProgress = null
    return seq
  }

  const finishSnapshot = (seq: number) => {
    if (seq === refreshSeq) {
      snapshotInFlight = false
      pendingSnapshotLibUUID = ''
      bufferedScanBatches.clear()
      bufferedThumbhashes.clear()
      bufferedPrewarm = null
      bufferedThumbhashProgress = null
      bufferedExportProgress = null
    }
  }

  const runTrackedQuery = (filter: AssetFilterState): QueryAssetsPromise => {
    const req = deps.api.queryAssets(toAssetFilterDTO(filter))
    activeQueryPromise = req
    return req
  }

  const isRestrictedFilter = (filter: AssetFilterState, scope: BaseScope): boolean => {
    return scope.kind === 'tag' || scope.kind === 'collection' || isFilterActive(filter, scope)
  }

  const applyBufferedUpdates = (
    initialAssets: AssetDTO[],
    libUUID: string,
    filter: AssetFilterState,
    scope: BaseScope,
  ): AssetDTO[] => {
    let merged = initialAssets
    const restricted = isRestrictedFilter(filter, scope)
    const preserveOrder = scope.kind === 'collection'
    for (const [batchLibUUID, bucket] of bufferedScanBatches) {
      if (libUUID && batchLibUUID && batchLibUUID !== libUUID) {
        continue
      }
      merged = mergeScanBatchAssets(
        merged,
        Array.from(bucket.assetsById.values()),
        Array.from(bucket.missingIds),
        filter.rootId,
        restricted,
        preserveOrder,
      )
    }
    for (const [batchLibUUID, updatesById] of bufferedThumbhashes) {
      if (libUUID && batchLibUUID && batchLibUUID !== libUUID) {
        continue
      }
      const updates: ThumbhashUpdateDTO[] = []
      for (const [id, thumbhash] of updatesById) {
        updates.push({ id, thumbhash })
      }
      merged = patchAssetThumbhashes(merged, updates)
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
      const prewarm = bufferedPrewarm
      const activeIds = new Set(prewarm.rootIds)
      const prevRoots = next.roots ?? []
      let rootsChanged = false
      const mappedRoots = prevRoots.map((r) => {
        const nextPrewarming = prewarm.active && activeIds.has(r.id)
        if (r.prewarming === nextPrewarming) {
          return r
        }
        rootsChanged = true
        return { ...r, prewarming: nextPrewarming }
      })
      resolvedPrewarm = {
        active: prewarm.active,
        manual: prewarm.manual,
        completed: prewarm.completed,
        total: prewarm.total,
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
    let resolvedExport = next.export ?? EMPTY_EXPORT_PROGRESS
    if (
      bufferedExportProgress &&
      (!next.activeLibrary.uuid ||
        !bufferedExportProgress.libraryUuid ||
        bufferedExportProgress.libraryUuid === next.activeLibrary.uuid)
    ) {
      resolvedExport = bufferedExportProgress
      resolvedState = {
        ...resolvedState,
        export: resolvedExport,
      }
    }
    deps.setAppState(resolvedState)
    deps.setScanProgress(resolvedState.scanProgress ?? EMPTY_SCAN_PROGRESS)
    deps.setPrewarm(resolvedPrewarm)
    deps.setThumbhashProgress(resolvedThumbhash)
    deps.setExportProgress(resolvedExport)
    deps.onSyncAppState?.(resolvedState)
  }

  const commitSnapshotAssets = (
    nextState: AppStateDTO,
    nextAssets: AssetDTO[],
    filter: AssetFilterState,
    scope: BaseScope,
  ) => {
    const mergedAssets = applyBufferedUpdates(nextAssets, nextState.activeLibrary.uuid, filter, scope)
    applyAppStateSnapshot(nextState)
    deps.resetThumbhashOverrides()
    deps.syncConfirmedAssets(mergedAssets)
    deps.setAssets(mergedAssets)
  }

  const resolveScopeAndFilterAgainstState = (
    nextState: AppStateDTO,
    requestedScope: BaseScope,
    requestedFilter: AssetFilterState,
  ): { scope: BaseScope; filter: AssetFilterState } => {
    const validRoots = new Set((nextState.roots ?? EMPTY_ROOTS).map((r) => r.id))
    const validTags = new Set((nextState.tags ?? EMPTY_TAGS).map((t) => t.id))
    const validCollections = new Set((nextState.collections ?? EMPTY_COLLECTIONS).map((c) => c.id))

    let resolvedScope = requestedScope
    let resolvedFilter = requestedFilter
    if (requestedScope.kind === 'root' && !validRoots.has(requestedScope.rootId)) {
      resolvedScope = { kind: 'all' }
      resolvedFilter = createFilterForScope(resolvedScope)
    } else if (requestedScope.kind === 'tag' && !validTags.has(requestedScope.tagId)) {
      resolvedScope = { kind: 'all' }
      resolvedFilter = createFilterForScope(resolvedScope)
    } else if (requestedScope.kind === 'collection' && !validCollections.has(requestedScope.collectionId)) {
      resolvedScope = { kind: 'all' }
      resolvedFilter = createFilterForScope(resolvedScope)
    } else {
      resolvedFilter = sanitizeFilterAgainstCatalog(requestedFilter, validRoots, validTags, validCollections)
    }

    return { scope: resolvedScope, filter: resolvedFilter }
  }

  const resolveStateAndAssets = async (
    seq: number,
    requestedScope: BaseScope,
    requestedFilter: AssetFilterState,
    preflightReq: QueryAssetsPromise | null,
    isViewSwap?: boolean,
  ): Promise<{ nextState: AppStateDTO; nextAssets: AssetDTO[]; scope: BaseScope; filter: AssetFilterState } | null> => {
    let nextState: AppStateDTO
    let preflightRes: PromiseSettledResult<AssetDTO[]> | null = null

    if (preflightReq) {
      const [stateRes, assetsRes] = await Promise.allSettled([deps.api.getAppState(), preflightReq])
      if (stateRes.status === 'rejected') {
        preflightReq.cancel?.('aborted')
        throw stateRes.reason
      }
      nextState = stateRes.value
      preflightRes = assetsRes
    } else {
      nextState = await deps.api.getAppState()
    }

    if (seq !== refreshSeq) {
      preflightReq?.cancel?.('superseded')
      if (isViewSwap) {
        deps.onViewSwapFailed?.()
      }
      return null
    }
    pendingSnapshotLibUUID = nextState.activeLibrary.uuid
    deps.setWailsConnected(true)

    const { scope, filter } = resolveScopeAndFilterAgainstState(nextState, requestedScope, requestedFilter)
    if (preflightRes && scope.kind === requestedScope.kind && areFiltersEqual(filter, requestedFilter)) {
      if (preflightRes.status === 'rejected') {
        throw preflightRes.reason
      }
      if (activeQueryPromise === preflightReq) {
        activeQueryPromise = null
      }
      return { nextState, nextAssets: preflightRes.value, scope, filter }
    }

    preflightReq?.cancel?.('superseded')
    const req = runTrackedQuery(filter)
    const nextAssets = await req
    if (activeQueryPromise === req) {
      activeQueryPromise = null
    }
    if (seq !== refreshSeq) {
      if (isViewSwap) {
        deps.onViewSwapFailed?.()
      }
      return null
    }
    return { nextState, nextAssets, scope, filter }
  }

  const refreshData = async (options: { isViewSwap?: boolean; scope?: BaseScope; filter?: AssetFilterState } = {}) => {
    const seq = beginSnapshot()
    try {
      const requestedScope = options.scope ?? deps.getBaseScope()
      const requestedFilter = options.filter ?? deps.getFilter()
      const preflightReq =
        !deps.getInitialized?.() && !options.scope && !options.filter ? runTrackedQuery(requestedFilter) : null

      const resolved = await resolveStateAndAssets(
        seq,
        requestedScope,
        requestedFilter,
        preflightReq,
        options.isViewSwap,
      )
      if (!resolved) {
        return
      }
      const { nextState, nextAssets, scope, filter } = resolved
      deps.updateBaseScope(scope)
      if (!areFiltersEqual(filter, deps.getFilter())) {
        deps.updateFilter(filter)
      }
      if (!isFilterActive(filter, scope)) {
        deps.clearPreFilterBookmark()
      }
      commitSnapshotAssets(nextState, nextAssets, filter, scope)
    } catch (err) {
      if (seq !== refreshSeq || isCanceledError(err)) {
        if (options.isViewSwap && seq === refreshSeq) {
          deps.onViewSwapFailed?.()
        }
        return
      }
      if (options.isViewSwap) {
        deps.onViewSwapFailed?.()
      }
      if (!deps.api.isWailsRuntime()) {
        deps.setWailsConnected(false)
        return
      }
      deps.reportError(err, { persistent: true })
    } finally {
      if (seq === refreshSeq) {
        deps.setInitialized?.(true)
      }
      finishSnapshot(seq)
    }
  }

  const queryFilteredAssets = async (
    nextFilter: AssetFilterState,
    options: { mode: 'anchor' | 'restore'; restoreBookmark?: GridScrollBookmark | null },
  ): Promise<boolean> => {
    const libUUID = deps.getAppState().activeLibrary.uuid
    const seq = beginSnapshot(libUUID)
    const scope = deps.getBaseScope()
    deps.setQueryLoading(true)
    const req = runTrackedQuery(nextFilter)
    try {
      const nextAssets = await req
      if (activeQueryPromise === req) {
        activeQueryPromise = null
      }
      if (seq !== refreshSeq) {
        return false
      }
      const mergedAssets = applyBufferedUpdates(nextAssets, libUUID, nextFilter, scope)
      if (
        options.mode === 'restore' &&
        deps.getAssets().length === 0 &&
        mergedAssets.length > 0 &&
        options.restoreBookmark
      ) {
        deps.onScheduleMountScrollRestore?.(options.restoreBookmark)
      } else {
        deps.onPrepareFilterTransition?.(options.mode, options.restoreBookmark)
      }
      deps.syncConfirmedAssets(mergedAssets)
      deps.setAssets(mergedAssets)
      return true
    } catch (err) {
      if (activeQueryPromise === req) {
        activeQueryPromise = null
      }
      if (seq !== refreshSeq || isCanceledError(err)) {
        return false
      }
      if (!deps.api.isWailsRuntime()) {
        deps.setWailsConnected(false)
        return false
      }
      deps.reportError(err, { persistent: true })
      return false
    } finally {
      if (seq === refreshSeq) {
        deps.setQueryLoading(false)
      }
      finishSnapshot(seq)
    }
  }

  const refreshAppStateOnly = async () => {
    const libUUID = deps.getAppState().activeLibrary.uuid
    try {
      const nextState = await deps.api.getAppState()
      if (nextState.activeLibrary.uuid !== libUUID) {
        return
      }
      deps.setAppState((prev) => ({
        ...prev,
        formats: nextState.formats ?? EMPTY_FORMATS,
        years: nextState.years ?? EMPTY_YEARS,
      }))
    } catch {
      // Quiet metadata facet refresh should not surface transient errors over an active edit.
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
        void refreshData()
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
        const nextScope: BaseScope = { kind: 'all' }
        const nextFilter = createFilterForScope(nextScope)
        const req = runTrackedQuery(nextFilter)
        const nextAssets = await req
        if (activeQueryPromise === req) {
          activeQueryPromise = null
        }
        if (seq !== refreshSeq) {
          deps.onViewSwapFailed?.()
          return false
        }
        deps.clearPreFilterBookmark()
        deps.updateBaseScope(nextScope)
        deps.updateFilter(nextFilter)
        deps.setWarningsDismissed(false)
        deps.onViewReset?.()
        deps.resetDetailCache()
        commitSnapshotAssets(next, nextAssets, nextFilter, nextScope)
        return true
      } catch (err) {
        if (willChangeCalled) {
          deps.onViewSwapFailed?.()
        }
        if (isCanceledError(err)) {
          return false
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
      const { scope, filter } = resolveScopeAndFilterAgainstState(next, deps.getBaseScope(), deps.getFilter())
      const seq = beginSnapshot(next.activeLibrary.uuid)
      try {
        const req = runTrackedQuery(filter)
        const nextAssets = await req
        if (activeQueryPromise === req) {
          activeQueryPromise = null
        }
        if (seq !== refreshSeq) {
          return false
        }
        deps.updateBaseScope(scope)
        deps.updateFilter(filter)
        commitSnapshotAssets(next, nextAssets, filter, scope)
        return true
      } catch (err) {
        if (isCanceledError(err)) {
          return false
        }
        throw err
      } finally {
        finishSnapshot(seq)
      }
    })
  }

  const applyRemoveRootSnapshot = async (rootID: number, removeFn: (id: number) => Promise<AppStateDTO>) => {
    return await withMutatingSnapshot(async () => {
      const curScope = deps.getBaseScope()
      const nextScope: BaseScope = curScope.kind === 'root' && curScope.rootId === rootID ? { kind: 'all' } : curScope
      const curFilter = deps.getFilter()
      const candidateFilter =
        nextScope !== curScope
          ? createFilterForScope(nextScope)
          : curFilter.rootId === rootID
            ? { ...curFilter, rootId: 0 }
            : curFilter

      const seq = beginSnapshot()
      try {
        const next = await removeFn(rootID)
        if (seq !== refreshSeq) {
          return false
        }
        pendingSnapshotLibUUID = next.activeLibrary.uuid
        const resolved = resolveScopeAndFilterAgainstState(next, nextScope, candidateFilter)
        const req = runTrackedQuery(resolved.filter)
        const nextAssets = await req
        if (activeQueryPromise === req) {
          activeQueryPromise = null
        }
        if (seq !== refreshSeq) {
          return false
        }
        if (resolved.scope.kind !== curScope.kind || !isFilterActive(resolved.filter, resolved.scope)) {
          deps.clearPreFilterBookmark()
        }
        deps.updateBaseScope(resolved.scope)
        deps.updateFilter(resolved.filter)
        deps.onViewReset?.()
        deps.resetDetailCache()
        commitSnapshotAssets(next, nextAssets, resolved.filter, resolved.scope)
        return true
      } catch (err) {
        if (isCanceledError(err)) {
          return false
        }
        throw err
      } finally {
        finishSnapshot(seq)
      }
    })
  }

  return {
    refreshData,
    queryFilteredAssets,
    refreshAppStateOnly,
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
      if (!shouldBufferFor(batch.libraryUuid)) {
        return
      }
      let bucket = bufferedScanBatches.get(batch.libraryUuid)
      if (!bucket) {
        bucket = { assetsById: new Map(), missingIds: new Set() }
        bufferedScanBatches.set(batch.libraryUuid, bucket)
      }
      for (const id of batch.missingIds) {
        bucket.missingIds.add(id)
        const cur = bucket.assetsById.get(id)
        if (cur && cur.status !== 'missing') {
          bucket.assetsById.set(id, { ...cur, status: 'missing' })
        }
      }
      for (const asset of batch.assets) {
        bucket.missingIds.delete(asset.id)
        bucket.assetsById.set(asset.id, asset)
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
    bufferExportProgress: (state: ExportProgressDTO) => {
      if (shouldBufferFor(state.libraryUuid)) {
        bufferedExportProgress = state
      }
    },
    bufferThumbhashes: (batch: BufferedThumbhashBatch) => {
      if (!shouldBufferFor(batch.libraryUuid)) {
        return
      }
      let updatesById = bufferedThumbhashes.get(batch.libraryUuid)
      if (!updatesById) {
        updatesById = new Map()
        bufferedThumbhashes.set(batch.libraryUuid, updatesById)
      }
      for (const update of batch.updates) {
        updatesById.set(update.id, update.thumbhash)
      }
    },
  }
}
