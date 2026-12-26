import type { AssetDTO, ThumbhashUpdateDTO } from '@/platform/bindings'

export function compareAssetsByCaptureDesc(a: AssetDTO, b: AssetDTO): number {
  const aHas = a.capturedAt !== 0
  const bHas = b.capturedAt !== 0
  if (aHas !== bHas) {
    return aHas ? -1 : 1
  }
  if (a.capturedAt !== b.capturedAt) {
    return b.capturedAt - a.capturedAt
  }
  return b.id - a.id
}

export function patchAssetInList(current: readonly AssetDTO[], updated: AssetDTO, preserveOrder = false): AssetDTO[] {
  const idx = current.findIndex((item) => item.id === updated.id)
  if (idx === -1) {
    return current as AssetDTO[]
  }
  const prev = current[idx]
  const next = current.slice()
  next[idx] = updated
  if (!preserveOrder && prev.capturedAt !== updated.capturedAt) {
    next.sort(compareAssetsByCaptureDesc)
  }
  return next
}

export function patchAssetsBatch(
  current: readonly AssetDTO[],
  updatedById: ReadonlyMap<number, AssetDTO>,
  preserveOrder = false,
): AssetDTO[] {
  if (current.length === 0 || updatedById.size === 0) {
    return current as AssetDTO[]
  }
  let changed = false
  let sortNeeded = false
  const next = current.map((asset) => {
    const upd = updatedById.get(asset.id)
    if (!upd) {
      return asset
    }
    changed = true
    if (!preserveOrder && upd.capturedAt !== asset.capturedAt) {
      sortNeeded = true
    }
    return upd
  })
  if (!changed) {
    return current as AssetDTO[]
  }
  if (sortNeeded) {
    next.sort(compareAssetsByCaptureDesc)
  }
  return next
}

export function patchAssetsTriageBatch(
  current: readonly AssetDTO[],
  targetIds: ReadonlySet<number>,
  patch: { rating?: number; pickStatus?: string },
): AssetDTO[] {
  if (current.length === 0 || targetIds.size === 0) {
    return current as AssetDTO[]
  }
  let changed = false
  const next = current.map((asset) => {
    if (!targetIds.has(asset.id)) {
      return asset
    }
    const nextRating = patch.rating ?? asset.rating
    const nextPick = patch.pickStatus ?? asset.pickStatus
    if (nextRating === asset.rating && nextPick === asset.pickStatus) {
      return asset
    }
    changed = true
    return {
      ...asset,
      rating: nextRating,
      pickStatus: nextPick,
    }
  })
  return changed ? next : (current as AssetDTO[])
}

export function restoreAssetsTriageBatch(
  current: readonly AssetDTO[],
  entries: ReadonlyMap<number, { rating: number; pickStatus: string }>,
): AssetDTO[] {
  if (current.length === 0 || entries.size === 0) {
    return current as AssetDTO[]
  }
  let changed = false
  const next = current.map((asset) => {
    const target = entries.get(asset.id)
    if (!target || (asset.rating === target.rating && asset.pickStatus === target.pickStatus)) {
      return asset
    }
    changed = true
    return {
      ...asset,
      rating: target.rating,
      pickStatus: target.pickStatus,
    }
  })
  return changed ? next : (current as AssetDTO[])
}

export function removeAssetsByIds(current: readonly AssetDTO[], removeIds: ReadonlySet<number>): AssetDTO[] {
  if (current.length === 0 || removeIds.size === 0) {
    return current as AssetDTO[]
  }
  let changed = false
  const next: AssetDTO[] = []
  for (const asset of current) {
    if (removeIds.has(asset.id)) {
      changed = true
      continue
    }
    next.push(asset)
  }
  return changed ? next : (current as AssetDTO[])
}

export function mergeScanBatchAssets(
  current: readonly AssetDTO[],
  incoming: readonly AssetDTO[],
  missingIds: readonly number[],
  selectedRootId: number,
  restrictedView = false,
  preserveOrder = false,
): AssetDTO[] {
  if (incoming.length === 0 && missingIds.length === 0) {
    return current as AssetDTO[]
  }

  if (preserveOrder) {
    const missingSet = new Set(missingIds)
    const incomingById = new Map(incoming.map((a) => [a.id, a]))
    let changed = false
    const next = current.map((asset) => {
      const upd = incomingById.get(asset.id)
      if (upd) {
        changed = true
        return upd
      }
      if (missingSet.has(asset.id) && asset.status !== 'missing') {
        changed = true
        return { ...asset, status: 'missing' }
      }
      return asset
    })
    return changed ? next : (current as AssetDTO[])
  }

  const indexById = new Map<number, number>()
  for (let i = 0; i < current.length; i += 1) {
    indexById.set(current[i].id, i)
  }

  let needsFullRebuild = false
  for (const asset of incoming) {
    const existingIdx = indexById.get(asset.id)
    if (!restrictedView && selectedRootId > 0 && asset.rootId !== selectedRootId) {
      if (existingIdx !== undefined) {
        needsFullRebuild = true
        break
      }
      continue
    }
    if (existingIdx === undefined) {
      if (!restrictedView) {
        needsFullRebuild = true
        break
      }
      continue
    }
    if (current[existingIdx].capturedAt !== asset.capturedAt) {
      needsFullRebuild = true
      break
    }
  }

  if (!needsFullRebuild) {
    let next: AssetDTO[] | null = null
    for (const id of missingIds) {
      const idx = indexById.get(id)
      if (idx === undefined) {
        continue
      }
      const existing = (next ?? current)[idx]
      if (existing.status !== 'missing') {
        next ??= current.slice()
        next[idx] = { ...existing, status: 'missing' }
      }
    }
    for (const asset of incoming) {
      if (!restrictedView && selectedRootId > 0 && asset.rootId !== selectedRootId) {
        continue
      }
      const idx = indexById.get(asset.id)
      if (idx !== undefined) {
        next ??= current.slice()
        next[idx] = asset
      }
    }
    return next ?? (current as AssetDTO[])
  }

  const byId = new Map<number, AssetDTO>()
  for (const asset of current) {
    byId.set(asset.id, asset)
  }

  let changed = false

  for (const id of missingIds) {
    const existing = byId.get(id)
    if (existing && existing.status !== 'missing') {
      byId.set(id, { ...existing, status: 'missing' })
      changed = true
    }
  }

  for (const asset of incoming) {
    if (restrictedView) {
      if (byId.has(asset.id)) {
        byId.set(asset.id, asset)
        changed = true
      }
      continue
    }
    if (selectedRootId > 0 && asset.rootId !== selectedRootId) {
      if (byId.delete(asset.id)) {
        changed = true
      }
      continue
    }
    byId.set(asset.id, asset)
    changed = true
  }

  if (!changed) {
    return current as AssetDTO[]
  }

  const merged = Array.from(byId.values())
  merged.sort(compareAssetsByCaptureDesc)
  return merged
}

export function patchAssetThumbhashes(
  current: readonly AssetDTO[],
  updates: readonly ThumbhashUpdateDTO[],
): AssetDTO[] {
  if (current.length === 0 || updates.length === 0) {
    return current as AssetDTO[]
  }

  const byId = new Map<number, string>()
  for (const u of updates) {
    if (u.thumbhash) {
      byId.set(u.id, u.thumbhash)
    }
  }
  if (byId.size === 0) {
    return current as AssetDTO[]
  }

  let changed = false
  const next = current.map((asset) => {
    const hash = byId.get(asset.id)
    if (hash === undefined || hash === asset.thumbhash) {
      return asset
    }
    changed = true
    return { ...asset, thumbhash: hash }
  })
  return changed ? next : (current as AssetDTO[])
}
