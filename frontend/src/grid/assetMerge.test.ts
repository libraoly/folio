import { describe, expect, it } from "vite-plus/test";
import type { AssetDTO } from "../api/folio";
import { mergeScanBatchAssets } from "./assetMerge";

function makeAsset(id: number, rootId: number, capturedAt: number, status = "online"): AssetDTO {
  return {
    id,
    uuid: `uuid-${id}`,
    rev: 1,
    rootId,
    relPath: `img_${id}.jpg`,
    filename: `img_${id}.jpg`,
    status,
    format: "jpeg",
    width: 100,
    height: 100,
    thumbhash: "",
    rating: 0,
    pickStatus: "none",
    capturedAt,
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
  };
}

describe("mergeScanBatchAssets", () => {
  it("merges incoming assets in capturedAt DESC, id DESC order and deduplicates updates", () => {
    const existing = [makeAsset(1, 1, 100), makeAsset(2, 1, 300)];
    const incoming = [makeAsset(3, 1, 200), makeAsset(1, 1, 400)];

    const merged = mergeScanBatchAssets(existing, incoming, [], 0);
    expect(merged.map((a) => a.id)).toEqual([1, 2, 3]);
    expect(merged[0].capturedAt).toBe(400);
  });

  it("marks missingIds as missing and drops assets relinked out of selectedRootId", () => {
    const existing = [makeAsset(1, 1, 300), makeAsset(2, 1, 200)];
    const relinkedOut = makeAsset(2, 2, 200);

    const merged = mergeScanBatchAssets(existing, [relinkedOut], [1], 1);
    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe(1);
    expect(merged[0].status).toBe("missing");
  });

  it("returns original reference when batch makes no effective changes", () => {
    const existing = [makeAsset(1, 1, 100)];
    const merged = mergeScanBatchAssets(existing, [], [], 0);
    expect(merged).toBe(existing);
  });
});
