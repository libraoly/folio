import { createSignal, createStore } from 'solid-js'
import type {
  AssetDTO,
  AssetDetailDTO,
  AssetMetadataPatchDTO,
  AssetTriageRestoreEntryDTO,
  BatchTriageRequestDTO,
  BatchTriageResultDTO,
  ExifOverridePatchDTO,
  TagDeltaDTO,
} from '@/platform/bindings'
import { patchAssetInList, patchAssetsTriageBatch, restoreAssetsTriageBatch } from './asset-merge'

export interface AssetDetailControllerDeps {
  api: {
    isWailsRuntime: () => boolean
    getAssetDetail: (assetID: number) => Promise<AssetDetailDTO>
    updateAssetMetadata: (assetID: number, patch: AssetMetadataPatchDTO) => Promise<AssetDetailDTO>
    updateAssetExifOverride: (assetID: number, patch: ExifOverridePatchDTO) => Promise<AssetDetailDTO>
    batchUpdateTriage: (req: BatchTriageRequestDTO) => Promise<BatchTriageResultDTO>
    restoreAssetsTriage: (entries: AssetTriageRestoreEntryDTO[]) => Promise<void>
  }
  getAssets: () => AssetDTO[]
  setAssets: (updater: AssetDTO[] | ((prev: AssetDTO[]) => AssetDTO[])) => void
  isOrderPreserved?: () => boolean
  activeLibraryUUID: () => string
  reportError: (err: unknown, options?: { persistent?: boolean }) => void
}

const MAX_CACHED_DETAILS = 128

function sameAssetSummaryRow(a: AssetDTO, b: AssetDTO): boolean {
  return (
    a.id === b.id &&
    a.uuid === b.uuid &&
    a.rev === b.rev &&
    a.status === b.status &&
    a.thumbhash === b.thumbhash &&
    a.rating === b.rating &&
    a.pickStatus === b.pickStatus &&
    a.capturedAt === b.capturedAt &&
    a.width === b.width &&
    a.height === b.height &&
    a.relPath === b.relPath &&
    a.filename === b.filename &&
    a.format === b.format &&
    a.rootId === b.rootId
  )
}

export function createAssetDetailController(deps: AssetDetailControllerDeps) {
  const [detailById, setDetailById] = createStore<Record<number, AssetDetailDTO>>({})
  const [detailLoadingId, setDetailLoadingId] = createSignal<number | null>(null)
  const preserveOrder = () => Boolean(deps.isOrderPreserved?.())

  let detailReqSeq = 0
  const assetWriteChain = new Map<number, Promise<void>>()
  const assetWriteVersion = new Map<number, number>()
  const confirmedAssetState = new Map<number, AssetDTO>()
  const detailLruOrder = new Set<number>()

  const touchDetailLru = (assetID: number) => {
    detailLruOrder.delete(assetID)
    detailLruOrder.add(assetID)
  }

  const putDetailInDraft = (draft: Record<number, AssetDetailDTO>, assetID: number, detail: AssetDetailDTO) => {
    draft[assetID] = detail
    touchDetailLru(assetID)
    while (detailLruOrder.size > MAX_CACHED_DETAILS) {
      const oldest = detailLruOrder.values().next().value
      if (oldest === undefined) {
        break
      }
      detailLruOrder.delete(oldest)
      delete draft[oldest]
    }
  }

  const resetDetailCache = () => {
    detailReqSeq += 1
    setDetailLoadingId(null)
    confirmedAssetState.clear()
    detailLruOrder.clear()
    setDetailById((draft) => {
      for (const key of Object.keys(draft)) {
        delete draft[Number(key)]
      }
    })
  }

  const invalidateDetails = (assetIDs: readonly number[]) => {
    if (assetIDs.length === 0) {
      return
    }
    setDetailById((draft) => {
      for (const id of assetIDs) {
        detailLruOrder.delete(id)
        delete draft[id]
      }
    })
  }

  const renameTagInCachedDetails = (tagID: number, nextName: string) => {
    setDetailById((draft) => {
      for (const key of Object.keys(draft)) {
        const id = Number(key)
        const tags = draft[id]?.tags
        if (!tags || tags.length === 0) {
          continue
        }
        let changed = false
        const nextTags = tags.map((t) => {
          if (t.id !== tagID) {
            return t
          }
          changed = true
          return { ...t, name: nextName }
        })
        if (changed) {
          nextTags.sort(
            (a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.name.localeCompare(b.name),
          )
          draft[id].tags = nextTags
        }
      }
    })
  }

  const removeTagInCachedDetails = (tagID: number) => {
    setDetailById((draft) => {
      for (const key of Object.keys(draft)) {
        const id = Number(key)
        const tags = draft[id]?.tags
        if (!tags || !tags.some((t) => t.id === tagID)) {
          continue
        }
        draft[id].tags = tags.filter((t) => t.id !== tagID)
      }
    })
  }

  const syncDetailTagDeltas = (added: readonly TagDeltaDTO[], removed: readonly TagDeltaDTO[]) => {
    if (added.length === 0 && removed.length === 0) {
      return
    }
    setDetailById((draft) => {
      for (const delta of added) {
        for (const aid of delta.assetIds ?? []) {
          const cur = draft[aid]
          if (!cur) {
            continue
          }
          const existing = cur.tags ?? []
          if (existing.some((t) => t.id === delta.tagId)) {
            continue
          }
          const nextTags = [...existing, { id: delta.tagId, name: delta.name }].sort(
            (a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.name.localeCompare(b.name),
          )
          cur.tags = nextTags
        }
      }
      for (const delta of removed) {
        for (const aid of delta.assetIds ?? []) {
          const cur = draft[aid]
          if (!cur || !cur.tags) {
            continue
          }
          if (!cur.tags.some((t) => t.id === delta.tagId)) {
            continue
          }
          cur.tags = cur.tags.filter((t) => t.id !== delta.tagId)
        }
      }
    })
  }

  const renameCollectionInCachedDetails = (collectionID: number, nextTitle: string) => {
    setDetailById((draft) => {
      for (const key of Object.keys(draft)) {
        const id = Number(key)
        const cols = draft[id]?.collections
        if (!cols || cols.length === 0) {
          continue
        }
        let changed = false
        const nextCols = cols.map((c) => {
          if (c.id !== collectionID || c.title === nextTitle) {
            return c
          }
          changed = true
          return { ...c, title: nextTitle }
        })
        if (changed) {
          draft[id].collections = nextCols
        }
      }
    })
  }

  const removeCollectionInCachedDetails = (collectionID: number) => {
    setDetailById((draft) => {
      for (const key of Object.keys(draft)) {
        const id = Number(key)
        const cols = draft[id]?.collections
        if (!cols || !cols.some((c) => c.id === collectionID)) {
          continue
        }
        draft[id].collections = cols.filter((c) => c.id !== collectionID)
      }
    })
  }

  const syncDetailCollectionMembership = (
    collectionID: number,
    title: string,
    addedIds: readonly number[],
    removedIds: readonly number[],
  ) => {
    if (addedIds.length === 0 && removedIds.length === 0) {
      return
    }
    setDetailById((draft) => {
      for (const aid of addedIds) {
        const cur = draft[aid]
        if (!cur) {
          continue
        }
        const existing = cur.collections ?? []
        if (existing.some((c) => c.id === collectionID)) {
          continue
        }
        cur.collections = [...existing, { id: collectionID, title }]
      }
      for (const aid of removedIds) {
        const cur = draft[aid]
        if (!cur || !cur.collections) {
          continue
        }
        if (!cur.collections.some((c) => c.id === collectionID)) {
          continue
        }
        cur.collections = cur.collections.filter((c) => c.id !== collectionID)
      }
    })
  }

  const syncConfirmedAssets = (list: readonly AssetDTO[]) => {
    const nextById = new Map<number, AssetDTO>()
    for (const item of list) {
      nextById.set(item.id, item)
      const prev = confirmedAssetState.get(item.id)
      if (!prev || !sameAssetSummaryRow(prev, item)) {
        confirmedAssetState.set(item.id, item)
      }
    }
    if (confirmedAssetState.size > list.length) {
      for (const id of confirmedAssetState.keys()) {
        if (!nextById.has(id)) {
          confirmedAssetState.delete(id)
        }
      }
    }
    let hasStaleDetail = false
    for (const id of detailLruOrder) {
      const latest = nextById.get(id)
      const cached = detailById[id]
      if (cached && (!latest || cached.asset.rev !== latest.rev)) {
        hasStaleDetail = true
        break
      }
    }
    if (!hasStaleDetail) {
      return
    }
    setDetailById((draft) => {
      for (const key of Object.keys(draft)) {
        const id = Number(key)
        const latest = nextById.get(id)
        if (!latest || draft[id].asset.rev !== latest.rev) {
          detailLruOrder.delete(id)
          delete draft[id]
        }
      }
    })
  }

  const handleIncomingScanAssets = (incoming: readonly AssetDTO[]) => {
    if (incoming.length === 0) {
      return
    }
    setDetailById((draft) => {
      for (const asset of incoming) {
        const cached = draft[asset.id]
        if (cached && cached.asset.rev !== asset.rev) {
          detailLruOrder.delete(asset.id)
          delete draft[asset.id]
        }
        const confirmed = confirmedAssetState.get(asset.id)
        if (confirmed && confirmed.rev !== asset.rev) {
          confirmedAssetState.set(asset.id, asset)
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

  const enqueueBatchWrite = (assetIDs: readonly number[], task: () => Promise<void>): Promise<void> => {
    const priors = assetIDs.map((id) => assetWriteChain.get(id) ?? Promise.resolve())
    const next = Promise.all(priors.map((p) => p.catch(() => undefined))).then(task)
    const tracked = next.finally(() => {
      for (const id of assetIDs) {
        if (assetWriteChain.get(id) === tracked) {
          assetWriteChain.delete(id)
        }
      }
    })
    for (const id of assetIDs) {
      assetWriteChain.set(id, tracked)
    }
    return tracked
  }

  const loadAssetDetail = async (
    assetID: number,
    options: { force?: boolean } = {},
  ): Promise<AssetDetailDTO | null> => {
    if (!deps.api.isWailsRuntime() || assetID <= 0) {
      return null
    }
    const curAsset = deps.getAssets().find((a) => a.id === assetID)
    const cached = detailById[assetID]
    if (!options.force && cached && (!curAsset || cached.asset.rev === curAsset.rev)) {
      touchDetailLru(assetID)
      return cached
    }

    const seq = ++detailReqSeq
    const libUUID = deps.activeLibraryUUID()
    setDetailLoadingId(assetID)
    try {
      const detail = await deps.api.getAssetDetail(assetID)
      if (seq !== detailReqSeq && detailLoadingId() === assetID) {
        return detail
      }
      if (deps.activeLibraryUUID() !== libUUID) {
        return null
      }
      confirmedAssetState.set(assetID, detail.asset)
      const versionPending = (assetWriteVersion.get(assetID) ?? 0) > 0
      const currentRow = deps.getAssets().find((a) => a.id === assetID)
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
        putDetailInDraft(draft, assetID, resolvedDetail)
      })
      if (!versionPending && (!currentRow || !sameAssetSummaryRow(currentRow, detail.asset))) {
        deps.setAssets((prev) => patchAssetInList(prev, detail.asset, preserveOrder()))
      }
      return resolvedDetail
    } catch (err) {
      if (seq === detailReqSeq) {
        deps.reportError(err)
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
    deps.setAssets((prev) => {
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
      return patchAssetInList(prev, optimistic, preserveOrder())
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
          draft[assetID].asset.rating = nextAsset.rating
          draft[assetID].asset.pickStatus = nextAsset.pickStatus
        }
      })
    }

    if (!deps.api.isWailsRuntime()) {
      return
    }
    const libUUID = deps.activeLibraryUUID()
    void enqueueAssetWrite(assetID, async () => {
      try {
        const updated = await deps.api.updateAssetMetadata(assetID, {
          rating: patch.rating,
          pickStatus: patch.pickStatus,
        })
        if (deps.activeLibraryUUID() !== libUUID) {
          return
        }
        confirmedAssetState.set(assetID, updated.asset)
        if (assetWriteVersion.get(assetID) === nextVer) {
          assetWriteVersion.delete(assetID)
          deps.setAssets((prev) => patchAssetInList(prev, updated.asset, preserveOrder()))
          setDetailById((draft) => {
            putDetailInDraft(draft, assetID, updated)
          })
        }
      } catch (err) {
        if (deps.activeLibraryUUID() !== libUUID) {
          return
        }
        deps.reportError(err)
        if (assetWriteVersion.get(assetID) === nextVer) {
          assetWriteVersion.delete(assetID)
          const fallback = confirmedAssetState.get(assetID)
          if (fallback) {
            deps.setAssets((prev) => patchAssetInList(prev, fallback, preserveOrder()))
            if (detailById[assetID]) {
              setDetailById((draft) => {
                if (draft[assetID]) {
                  draft[assetID].asset = fallback
                }
              })
            }
          }
        }
      }
    })
  }

  const runBatchTriage = (
    assetIDs: readonly number[],
    patch: { rating?: number; pickStatus?: 'none' | 'pick' | 'reject' },
    onBatchSuccess?: (prevEntries: AssetTriageRestoreEntryDTO[]) => void,
  ) => {
    const uniqueIds = Array.from(new Set(assetIDs.filter((id) => id > 0)))
    if (uniqueIds.length === 0) {
      return
    }
    if (uniqueIds.length === 1) {
      runOptimisticTriage(uniqueIds[0], patch)
      return
    }

    const targetSet = new Set(uniqueIds)
    const prevEntries: AssetTriageRestoreEntryDTO[] = []
    const changedIds: number[] = []
    const changedSet = new Set<number>()
    const nextAssetMap = new Map<number, AssetDTO>()

    for (const cur of deps.getAssets()) {
      if (!targetSet.has(cur.id)) {
        continue
      }
      if (!confirmedAssetState.has(cur.id)) {
        confirmedAssetState.set(cur.id, cur)
      }
      const nextRating = patch.rating ?? cur.rating
      const nextPick = patch.pickStatus ?? cur.pickStatus
      if (nextRating === cur.rating && nextPick === cur.pickStatus) {
        continue
      }
      prevEntries.push({
        assetId: cur.id,
        rating: cur.rating,
        pickStatus: cur.pickStatus,
      })
      changedIds.push(cur.id)
      changedSet.add(cur.id)
      nextAssetMap.set(cur.id, {
        ...cur,
        rating: nextRating,
        pickStatus: nextPick,
      })
    }

    if (changedIds.length === 0) {
      return
    }

    deps.setAssets((prev) => patchAssetsTriageBatch(prev, changedSet, patch))
    setDetailById((draft) => {
      for (const id of changedIds) {
        const nextAsset = nextAssetMap.get(id)
        if (draft[id] && nextAsset) {
          draft[id].asset.rating = nextAsset.rating
          draft[id].asset.pickStatus = nextAsset.pickStatus
        }
      }
    })

    const versionMap = new Map<number, number>()
    for (const id of changedIds) {
      const nextVer = (assetWriteVersion.get(id) ?? 0) + 1
      assetWriteVersion.set(id, nextVer)
      versionMap.set(id, nextVer)
    }

    if (!deps.api.isWailsRuntime()) {
      for (const [id, nextAsset] of nextAssetMap) {
        confirmedAssetState.set(id, nextAsset)
        if (assetWriteVersion.get(id) === versionMap.get(id)) {
          assetWriteVersion.delete(id)
        }
      }
      onBatchSuccess?.(prevEntries)
      return
    }

    const libUUID = deps.activeLibraryUUID()
    void enqueueBatchWrite(changedIds, async () => {
      try {
        await deps.api.batchUpdateTriage({
          assetIds: changedIds,
          rating: patch.rating,
          pickStatus: patch.pickStatus,
        })
        if (deps.activeLibraryUUID() !== libUUID) {
          return
        }
        for (const [id, nextAsset] of nextAssetMap) {
          confirmedAssetState.set(id, nextAsset)
          if (assetWriteVersion.get(id) === versionMap.get(id)) {
            assetWriteVersion.delete(id)
          }
        }
        onBatchSuccess?.(prevEntries)
      } catch (err) {
        if (deps.activeLibraryUUID() !== libUUID) {
          return
        }
        deps.reportError(err)
        const rollbackMap = new Map<number, { rating: number; pickStatus: string }>()
        for (const id of changedIds) {
          if (assetWriteVersion.get(id) === versionMap.get(id)) {
            assetWriteVersion.delete(id)
            const fallback = confirmedAssetState.get(id)
            if (fallback) {
              rollbackMap.set(id, { rating: fallback.rating, pickStatus: fallback.pickStatus })
            }
          }
        }
        if (rollbackMap.size > 0) {
          deps.setAssets((prev) => restoreAssetsTriageBatch(prev, rollbackMap))
          setDetailById((draft) => {
            for (const [id, vals] of rollbackMap) {
              if (draft[id]) {
                draft[id].asset.rating = vals.rating
                draft[id].asset.pickStatus = vals.pickStatus
              }
            }
          })
        }
      }
    })
  }

  const restoreBatchTriage = (entries: readonly AssetTriageRestoreEntryDTO[]) => {
    if (entries.length === 0) {
      return
    }
    const restoreMap = new Map<number, { rating: number; pickStatus: string }>()
    const targetIds: number[] = []
    for (const e of entries) {
      if (e.assetId > 0) {
        restoreMap.set(e.assetId, { rating: e.rating, pickStatus: e.pickStatus })
        targetIds.push(e.assetId)
      }
    }
    if (targetIds.length === 0) {
      return
    }

    const versionMap = new Map<number, number>()
    const nextAssetMap = new Map<number, AssetDTO>()
    for (const cur of deps.getAssets()) {
      const target = restoreMap.get(cur.id)
      if (!target) {
        continue
      }
      if (!confirmedAssetState.has(cur.id)) {
        confirmedAssetState.set(cur.id, cur)
      }
      nextAssetMap.set(cur.id, { ...cur, rating: target.rating, pickStatus: target.pickStatus })
    }

    for (const id of targetIds) {
      const nextVer = (assetWriteVersion.get(id) ?? 0) + 1
      assetWriteVersion.set(id, nextVer)
      versionMap.set(id, nextVer)
    }

    deps.setAssets((prev) => restoreAssetsTriageBatch(prev, restoreMap))
    setDetailById((draft) => {
      for (const [id, target] of restoreMap) {
        if (draft[id]) {
          draft[id].asset.rating = target.rating
          draft[id].asset.pickStatus = target.pickStatus
        }
      }
    })

    if (!deps.api.isWailsRuntime()) {
      for (const [id, nextAsset] of nextAssetMap) {
        confirmedAssetState.set(id, nextAsset)
        if (assetWriteVersion.get(id) === versionMap.get(id)) {
          assetWriteVersion.delete(id)
        }
      }
      return
    }

    const libUUID = deps.activeLibraryUUID()
    void enqueueBatchWrite(targetIds, async () => {
      try {
        await deps.api.restoreAssetsTriage([...entries])
        if (deps.activeLibraryUUID() !== libUUID) {
          return
        }
        for (const [id, nextAsset] of nextAssetMap) {
          confirmedAssetState.set(id, nextAsset)
          if (assetWriteVersion.get(id) === versionMap.get(id)) {
            assetWriteVersion.delete(id)
          }
        }
      } catch (err) {
        if (deps.activeLibraryUUID() !== libUUID) {
          return
        }
        deps.reportError(err)
        const rollbackMap = new Map<number, { rating: number; pickStatus: string }>()
        for (const id of targetIds) {
          if (assetWriteVersion.get(id) === versionMap.get(id)) {
            assetWriteVersion.delete(id)
            const fallback = confirmedAssetState.get(id)
            if (fallback) {
              rollbackMap.set(id, { rating: fallback.rating, pickStatus: fallback.pickStatus })
            }
          }
        }
        if (rollbackMap.size > 0) {
          deps.setAssets((prev) => restoreAssetsTriageBatch(prev, rollbackMap))
        }
      }
    })
  }

  const runAssetDetailWrite = async (assetID: number, writeFn: () => Promise<AssetDetailDTO>): Promise<boolean> => {
    if (!deps.api.isWailsRuntime() || assetID <= 0) {
      return false
    }
    const libUUID = deps.activeLibraryUUID()
    let ok = false
    await enqueueAssetWrite(assetID, async () => {
      try {
        const updated = await writeFn()
        if (deps.activeLibraryUUID() !== libUUID) {
          return
        }
        confirmedAssetState.set(assetID, updated.asset)
        setDetailById((draft) => {
          putDetailInDraft(draft, assetID, updated)
        })
        deps.setAssets((prev) => patchAssetInList(prev, updated.asset, preserveOrder()))
        ok = true
      } catch (err) {
        if (deps.activeLibraryUUID() === libUUID) {
          deps.reportError(err)
        }
      }
    })
    return ok
  }

  const updateAssetTextMetadata = (assetID: number, patch: { title?: string; caption?: string; alt?: string }) =>
    runAssetDetailWrite(assetID, () => deps.api.updateAssetMetadata(assetID, patch))

  const updateAssetExifOverride = (assetID: number, patch: ExifOverridePatchDTO) =>
    runAssetDetailWrite(assetID, () => deps.api.updateAssetExifOverride(assetID, patch))

  return {
    detailById,
    detailLoadingId,
    resetDetailCache,
    invalidateDetails,
    renameTagInCachedDetails,
    removeTagInCachedDetails,
    syncDetailTagDeltas,
    renameCollectionInCachedDetails,
    removeCollectionInCachedDetails,
    syncDetailCollectionMembership,
    syncConfirmedAssets,
    handleIncomingScanAssets,
    loadAssetDetail,
    runOptimisticTriage,
    runBatchTriage,
    restoreBatchTriage,
    updateAssetTextMetadata,
    updateAssetExifOverride,
  }
}
