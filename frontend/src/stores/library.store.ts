import { createContext, createMemo, createSignal, createStore, useContext, type Accessor } from 'solid-js'
import { errorMessage } from '@/lib/error'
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
  listAssets,
  listAssetsByTag,
  openLibraryDialog,
  prewarmRootThumbs,
  purgeMissingAssets,
  purgeThumbCache,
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
  type AssetMetadataPatchDTO,
  type AssetTriageRestoreEntryDTO,
  type BatchAssetTagsRequestDTO,
  type BatchAssetTagsResultDTO,
  type BatchTriageRequestDTO,
  type BatchTriageResultDTO,
  type ExifOverridePatchDTO,
  type FolioEventHandlers,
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
} from '@/platform/bindings'
import { isWailsRuntime } from '@/platform/runtime'
import { createAssetDetailController } from './assetDetail'
import { patchAssetsBatch, removeAssetsByIds } from './assetMerge'
import { subscribeLibraryEvents, type ScanOutcomeState } from './libraryEvents'
import {
  createLibrarySnapshotCoordinator,
  EMPTY_APP_STATE,
  EMPTY_LIBRARIES,
  EMPTY_PREWARM,
  EMPTY_ROOTS,
  EMPTY_SCAN_PROGRESS,
  EMPTY_TAGS,
  EMPTY_THUMBHASH,
  EMPTY_WARNINGS,
} from './librarySnapshot'

export { EMPTY_APP_STATE }

export interface BatchNotice {
  seq: number
  message: string
  onUndo?: () => void
}

export interface LibraryStoreApi {
  isWailsRuntime: () => boolean
  getAppState: () => Promise<AppStateDTO>
  listAssets: (rootID: number) => Promise<AssetDTO[]>
  listAssetsByTag: (tagID: number) => Promise<AssetDTO[]>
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
  listAssets,
  listAssetsByTag,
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
  selectedTagId: Accessor<number>
  thumbEpoch: Accessor<number>
  retryFailedEpoch: Accessor<number>
  busy: Accessor<boolean>
  addingRoot: Accessor<boolean>
  errorNotice: Accessor<string | null>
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
  refreshData: (rootID?: number) => Promise<void>
  selectRoot: (rootID: number) => void
  selectTag: (tagID: number) => void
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
  const [selectedRootId, setSelectedRootId] = createSignal(0)
  const [selectedTagId, setSelectedTagId] = createSignal(0)
  const [thumbEpoch, setThumbEpoch] = createSignal(0)
  const [retryFailedEpoch, setRetryFailedEpoch] = createSignal(0)
  const [busy, setBusy] = createSignal(false)
  const [addingRoot, setAddingRoot] = createSignal(false)
  const [warningsDismissed, setWarningsDismissed] = createSignal(false)
  const [errorNotice, setErrorNotice] = createSignal<string | null>(null)
  const [batchNotice, setBatchNotice] = createSignal<BatchNotice | null>(null)
  let batchNoticeSeq = 0

  const emitBatchNotice = (message: string, onUndo?: () => void) => {
    batchNoticeSeq += 1
    setBatchNotice({ seq: batchNoticeSeq, message, onUndo })
  }

  const activeLibrary = createMemo(() => appState().activeLibrary, {
    equals: (a, b) => a.uuid === b.uuid && a.name === b.name && a.dir === b.dir && a.active === b.active,
  })
  const activeLibraryUUID = createMemo(() => activeLibrary().uuid)
  const viewKey = createMemo(() => `${activeLibraryUUID()}:${selectedRootId()}:${selectedTagId()}`)
  const isScanning = createMemo(() => appState().scanning)
  const totalOnline = createMemo(() => appState().totalOnline)
  const totalMissing = createMemo(() => appState().totalMissing)
  const activeRoots = createMemo(() => appState().roots ?? EMPTY_ROOTS)
  const tags = createMemo(() => appState().tags ?? EMPTY_TAGS)
  const hasRoots = createMemo(() => activeRoots().length > 0)
  const registeredLibraries = createMemo(() => appState().libraries ?? EMPTY_LIBRARIES)
  const activeWarnings = createMemo(() =>
    warningsDismissed() ? EMPTY_WARNINGS : (appState().warnings ?? EMPTY_WARNINGS),
  )

  const currentViewTitle = createMemo(() => {
    const tid = selectedTagId()
    if (tid > 0) {
      const tag = tags().find((t) => t.id === tid)
      return tag?.name || 'Tag'
    }
    const rid = selectedRootId()
    if (rid === 0) {
      return 'All Photos'
    }
    const found = activeRoots().find((r) => r.id === rid)
    return found?.label || 'Folder'
  })

  const currentViewScanning = createMemo(() => {
    if (selectedTagId() > 0) {
      return false
    }
    const rid = selectedRootId()
    if (rid === 0) {
      return isScanning()
    }
    return activeRoots().some((r) => r.id === rid && r.scanning)
  })

  let actionInFlight = false
  let currentSelectedRootId = 0
  let currentSelectedTagId = 0

  const updateSelectedRootId = (nextId: number) => {
    currentSelectedRootId = nextId
    setSelectedRootId(nextId)
  }

  const updateSelectedTagId = (nextId: number) => {
    currentSelectedTagId = nextId
    setSelectedTagId(nextId)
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
    getSelectedTagId: () => currentSelectedTagId,
    updateSelectedTagId,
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
      getSelectedTagId: () => currentSelectedTagId,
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

  const applyRating = (assetIDs: readonly number[], rating: number) => {
    if (rating < 0 || rating > 5) {
      return
    }
    detail.runBatchTriage(assetIDs, { rating }, (prevEntries) => {
      const label =
        rating === 0
          ? `Cleared rating on ${prevEntries.length} photos`
          : `Rated ${prevEntries.length} photos ${rating}★`
      emitBatchNotice(label, () => detail.restoreBatchTriage(prevEntries))
    })
  }

  const applyPickStatus = (assetIDs: readonly number[], pickStatus: 'none' | 'pick' | 'reject') => {
    detail.runBatchTriage(assetIDs, { pickStatus }, (prevEntries) => {
      const verb = pickStatus === 'pick' ? 'Picked' : pickStatus === 'reject' ? 'Rejected' : 'Cleared flag on'
      emitBatchNotice(`${verb} ${prevEntries.length} photos`, () => detail.restoreBatchTriage(prevEntries))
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
    selectedTagId,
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
    refreshData: (rootID?: number) => snapshot.refreshData(rootID),
    selectRoot: (rootID: number) => {
      if (rootID === currentSelectedRootId && currentSelectedTagId === 0) {
        return
      }
      deps.onViewWillChange?.()
      updateSelectedTagId(0)
      updateSelectedRootId(rootID)
      deps.onViewReset?.()
      void snapshot.refreshData(rootID, { isViewSwap: true, tagID: 0 })
    },
    selectTag: (tagID: number) => {
      if (tagID <= 0) {
        return
      }
      if (tagID === currentSelectedTagId && currentSelectedRootId === 0) {
        return
      }
      deps.onViewWillChange?.()
      updateSelectedRootId(0)
      updateSelectedTagId(tagID)
      deps.onViewReset?.()
      void snapshot.refreshData(0, { isViewSwap: true, tagID })
    },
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
    updateAssetExifOverride: detail.updateAssetExifOverride,
    createTag: async (name: string) => {
      setErrorNotice(null)
      try {
        const created = await api.createTag(name)
        const nextTags = await api.getAppState().then((s) => s.tags ?? EMPTY_TAGS)
        setAppState((prev) => ({ ...prev, tags: nextTags }))
        return created
      } catch (err) {
        setErrorNotice(errorMessage(err))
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
        setErrorNotice(errorMessage(err))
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
        if (currentSelectedTagId === tagID) {
          deps.onViewWillChange?.()
          updateSelectedTagId(0)
          updateSelectedRootId(0)
          deps.onViewReset?.()
          void snapshot.refreshData(0, { isViewSwap: true, tagID: 0 })
        }
        return true
      } catch (err) {
        setErrorNotice(errorMessage(err))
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
        setErrorNotice(errorMessage(err))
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

        if (currentSelectedTagId > 0) {
          const removedActive = removed.find((d) => d.tagId === currentSelectedTagId)
          if (removedActive && (removedActive.assetIds?.length ?? 0) > 0) {
            setAssets((prev) => removeAssetsByIds(prev, new Set(removedActive.assetIds ?? [])))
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
          emitBatchNotice(`Updated tags on ${uniqueIds.length} photos`, () => {
            void (async () => {
              try {
                const restoredTags = await api.restoreAssetTags(ops)
                if (activeLibraryUUID() !== libUUID) {
                  return
                }
                setAppState((prev) => ({ ...prev, tags: restoredTags }))
                detail.syncDetailTagDeltas(undoAdded, undoRemoved)
                if (currentSelectedTagId > 0) {
                  void snapshot.refreshData(0, { tagID: currentSelectedTagId })
                }
              } catch (err) {
                setErrorNotice(errorMessage(err))
              }
            })()
          })
        }

        return res
      } catch (err) {
        setErrorNotice(errorMessage(err))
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
          const updatedById = new Map(relocated.map((a) => [a.id, a]))
          setAssets((prev) => patchAssetsBatch(prev, updatedById))
          detail.invalidateDetails(relocated.map((a) => a.id))
          setRetryFailedEpoch((n) => n + 1)
        }
        if (relocated.length > 0 && unmatchedCount > 0) {
          emitBatchNotice(`Relocated ${relocated.length} photos (${unmatchedCount} unmatched)`)
        } else if (relocated.length > 0) {
          emitBatchNotice(`Relocated ${relocated.length} ${relocated.length === 1 ? 'photo' : 'photos'}`)
        } else {
          emitBatchNotice('No matching files found for selected missing photos')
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
          emitBatchNotice(`Removed ${purged.length} missing ${purged.length === 1 ? 'entry' : 'entries'} from library`)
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
