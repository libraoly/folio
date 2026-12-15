import type { AssetDTO } from "../api/folio";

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
