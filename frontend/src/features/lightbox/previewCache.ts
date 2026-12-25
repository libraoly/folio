import { buildThumbUrl, createThumbCache, type ThumbCache, type ThumbCacheOptions } from '@/features/grid/thumbCache'
import type { AssetDTO } from '@/platform/bindings'

export const MAX_DECODED_PREVIEWS = 16
export const MAX_PINNED_PREVIEWS = 4
export const MAX_PREVIEW_PREDECODE_CONCURRENCY = 2

export function collectNeighborPreviewUrls(
  assets: readonly AssetDTO[],
  activeIndex: number,
  thumbEpoch: number,
): string[] {
  if (activeIndex < 0 || activeIndex >= assets.length) {
    return []
  }
  const offsets = [1, -1, 2]
  const seen = new Set<string>()
  const urls: string[] = []

  for (const offset of offsets) {
    const candidate = assets[activeIndex + offset]
    if (!candidate || candidate.status !== 'online' || !candidate.previewUrl) {
      continue
    }
    const url = buildThumbUrl(candidate.previewUrl, thumbEpoch)
    if (!url || seen.has(url)) {
      continue
    }
    seen.add(url)
    urls.push(url)
  }

  return urls
}

export function createPreviewCache(options: ThumbCacheOptions = {}): ThumbCache {
  return createThumbCache({
    maxEntries: options.maxEntries ?? MAX_DECODED_PREVIEWS,
    maxPinned: options.maxPinned ?? MAX_PINNED_PREVIEWS,
    maxConcurrency: options.maxConcurrency ?? MAX_PREVIEW_PREDECODE_CONCURRENCY,
    createImage: options.createImage,
  })
}

const defaultPreviewCache = createPreviewCache()

export function getSharedPreviewCache(): ThumbCache {
  return defaultPreviewCache
}

export function isPreviewDecoded(url: string): boolean {
  return defaultPreviewCache.isDecoded(url)
}

export function markPreviewDecoded(url: string): void {
  defaultPreviewCache.markDecoded(url)
}

export function evictPreviewDecoded(url: string): void {
  defaultPreviewCache.evict(url)
}

export function setPreviewPredecodeTargets(urls: readonly string[]): void {
  defaultPreviewCache.setPredecodeTargets(urls)
}

export function releasePreviewBitmaps(): void {
  defaultPreviewCache.releasePinned()
}

export function clearPreviewCache(): void {
  defaultPreviewCache.clear()
}
