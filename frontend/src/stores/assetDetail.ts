import { createSignal, createStore } from 'solid-js'
import { errorMessage } from '@/lib/error'
import type { AssetDTO, AssetDetailDTO, AssetMetadataPatchDTO, ExifOverridePatchDTO } from '@/platform/bindings'
import { patchAssetInList } from './assetMerge'

export interface AssetDetailControllerDeps {
  api: {
    isWailsRuntime: () => boolean
    getAssetDetail: (assetID: number) => Promise<AssetDetailDTO>
    updateAssetMetadata: (assetID: number, patch: AssetMetadataPatchDTO) => Promise<AssetDetailDTO>
    updateAssetExifOverride: (assetID: number, patch: ExifOverridePatchDTO) => Promise<AssetDetailDTO>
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
    syncConfirmedAssets,
    handleIncomingScanAssets,
    loadAssetDetail,
    runOptimisticTriage,
    updateAssetTextMetadata,
    updateAssetExifOverride,
  }
}
