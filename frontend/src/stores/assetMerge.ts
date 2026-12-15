import type { AssetDTO, ThumbhashUpdateDTO } from "@/platform/bindings";

export function mergeScanBatchAssets(
  current: readonly AssetDTO[],
  incoming: readonly AssetDTO[],
  missingIds: readonly number[],
  selectedRootId: number,
): AssetDTO[] {
  if (incoming.length === 0 && missingIds.length === 0) {
    return current as AssetDTO[];
  }

  const byId = new Map<number, AssetDTO>();
  for (const asset of current) {
    byId.set(asset.id, asset);
  }

  let changed = false;

  for (const id of missingIds) {
    const existing = byId.get(id);
    if (existing && existing.status !== "missing") {
      byId.set(id, { ...existing, status: "missing" });
      changed = true;
    }
  }

  for (const asset of incoming) {
    if (selectedRootId > 0 && asset.rootId !== selectedRootId) {
      if (byId.delete(asset.id)) {
        changed = true;
      }
      continue;
    }
    byId.set(asset.id, asset);
    changed = true;
  }

  if (!changed) {
    return current as AssetDTO[];
  }

  const merged = Array.from(byId.values());
  merged.sort((a, b) => {
    if (b.capturedAt !== a.capturedAt) {
      return b.capturedAt - a.capturedAt;
    }
    return b.id - a.id;
  });
  return merged;
}

export function patchAssetThumbhashes(
  current: readonly AssetDTO[],
  updates: readonly ThumbhashUpdateDTO[],
): AssetDTO[] {
  if (current.length === 0 || updates.length === 0) {
    return current as AssetDTO[];
  }

  const byId = new Map<number, string>();
  for (const u of updates) {
    if (u.thumbhash) {
      byId.set(u.id, u.thumbhash);
    }
  }
  if (byId.size === 0) {
    return current as AssetDTO[];
  }

  let changed = false;
  const next = current.map((asset) => {
    const hash = byId.get(asset.id);
    if (hash === undefined || hash === asset.thumbhash) {
      return asset;
    }
    changed = true;
    return { ...asset, thumbhash: hash };
  });
  return changed ? next : (current as AssetDTO[]);
}
