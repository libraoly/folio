import { describe, test } from 'vite-plus/test'
import type { AssetDTO } from '@/platform/bindings'
import { mergeScanBatchAssets, patchAssetsBatch } from '@/stores/asset-merge'

function makeBenchAssets(count: number): AssetDTO[] {
  const out: AssetDTO[] = []
  for (let i = 0; i < count; i += 1) {
    const id = i + 1
    out.push({
      id,
      uuid: `01950000-0000-7000-8000-${String(id).padStart(12, '0')}`,
      rev: 1,
      rootId: (i % 4) + 1,
      relPath: `2026/IMG_${String(id).padStart(5, '0')}.JPG`,
      filename: `IMG_${String(id).padStart(5, '0')}.JPG`,
      status: 'online',
      format: 'jpeg',
      width: 4000,
      height: 3000,
      thumbhash: 'dGh1bWJoYXNo',
      rating: 0,
      pickStatus: 'none',
      capturedAt: 1700000000000 - id * 1000,
      thumbUrl: `/thumbs/lib/01950000-0000-7000-8000-${String(id).padStart(12, '0')}/1/grid`,
      previewUrl: `/thumbs/lib/01950000-0000-7000-8000-${String(id).padStart(12, '0')}/1/preview`,
    })
  }
  return out
}

const base10k = makeBenchAssets(10000)
const batchUpdates = base10k.slice(100, 300).map((asset) => ({ ...asset, rating: 4 }))
const batchMap = new Map(batchUpdates.map((asset) => [asset.id, asset]))

describe('asset-merge & assetById Map (10k)', () => {
  test('patchAssetsBatch & mergeScanBatchAssets 10k', async ({ bench }) => {
    await bench('patchAssetsBatch 200 updates in 10k assets', () => {
      patchAssetsBatch(base10k, batchMap)
    }).run()

    await bench('mergeScanBatchAssets 200 updates in 10k assets', () => {
      mergeScanBatchAssets(base10k, batchUpdates, [], 0)
    }).run()

    await bench('build assetById Map (10k)', () => {
      const m = new Map<number, AssetDTO>()
      for (const a of base10k) {
        m.set(a.id, a)
      }
    }).run()
  })
})
