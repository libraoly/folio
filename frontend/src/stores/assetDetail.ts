import { createSignal, createStore } from 'solid-js'
import { errorMessage } from '@/lib/error'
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
import { patchAssetInList, patchAssetsTriageBatch, restoreAssetsTriageBatch } from './assetMerge'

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
  activeLibraryUUID: () => string
  setErrorNotice: (msg: string | null) => void
}

export function createAssetDetailController(deps: AssetDetailControllerDeps) {
  const [detailById, setDetailById] = createStore<Record<number, AssetDetailDTO>>({})
  const [detailLoadingId, setDetailLoadingId] = createSignal<number | null>(null)

  let detailReqSeq = 0
  const assetWriteChain = new Map<number, Promise<void>>()
  const assetWriteVersion = new Map<number, number>()
  const confirmedAssetState = new Map<number, AssetDTO>()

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

  const invalidateDetails = (assetIDs: readonly number[]) => {
    if (assetIDs.length === 0) {
      return
    }
    setDetailById((draft) => {
      for (const id of assetIDs) {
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
          draft[id] = { ...draft[id], tags: nextTags }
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
        draft[id] = { ...draft[id], tags: tags.filter((t) => t.id !== tagID) }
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
          draft[aid] = { ...cur, tags: nextTags }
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
          draft[aid] = { ...cur, tags: cur.tags.filter((t) => t.id !== delta.tagId) }
        }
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

  const handleIncomingScanAssets = (incoming: readonly AssetDTO[]) => {
    if (incoming.length === 0) {
      return
    }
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
        draft[assetID] = resolvedDetail
      })
      if (!versionPending) {
        deps.setAssets((prev) => patchAssetInList(prev, detail.asset))
      }
      return resolvedDetail
    } catch (err) {
      if (seq === detailReqSeq) {
        deps.setErrorNotice(errorMessage(err))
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
          deps.setAssets((prev) => patchAssetInList(prev, updated.asset))
          setDetailById((draft) => {
            draft[assetID] = updated
          })
        }
      } catch (err) {
        if (deps.activeLibraryUUID() !== libUUID) {
          return
        }
        deps.setErrorNotice(errorMessage(err))
        if (assetWriteVersion.get(assetID) === nextVer) {
          assetWriteVersion.delete(assetID)
          const fallback = confirmedAssetState.get(assetID)
          if (fallback) {
            deps.setAssets((prev) => patchAssetInList(prev, fallback))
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
          draft[id] = {
            ...draft[id],
            asset: {
              ...draft[id].asset,
              rating: nextAsset.rating,
              pickStatus: nextAsset.pickStatus,
            },
          }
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
        deps.setErrorNotice(errorMessage(err))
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
                draft[id] = {
                  ...draft[id],
                  asset: {
                    ...draft[id].asset,
                    rating: vals.rating,
                    pickStatus: vals.pickStatus,
                  },
                }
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
          draft[id] = {
            ...draft[id],
            asset: {
              ...draft[id].asset,
              rating: target.rating,
              pickStatus: target.pickStatus,
            },
          }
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
        deps.setErrorNotice(errorMessage(err))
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
          draft[assetID] = updated
        })
        deps.setAssets((prev) => patchAssetInList(prev, updated.asset))
        ok = true
      } catch (err) {
        if (deps.activeLibraryUUID() === libUUID) {
          deps.setErrorNotice(errorMessage(err))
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
