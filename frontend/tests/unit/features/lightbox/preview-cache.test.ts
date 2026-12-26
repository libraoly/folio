import { afterEach, describe, expect, it } from 'vite-plus/test'
import type { AssetDTO } from '@/platform/bindings'
import {
  clearPreviewCache,
  collectNeighborPreviewUrls,
  createPreviewCache,
  evictPreviewDecoded,
  getSharedPreviewCache,
  isPreviewDecoded,
  MAX_DECODED_PREVIEWS,
  MAX_PINNED_PREVIEWS,
  MAX_PREVIEW_PREDECODE_CONCURRENCY,
  markPreviewDecoded,
  releasePreviewBitmaps,
} from '@/features/lightbox/preview-cache'

function makeAsset(id: number, status = 'online'): AssetDTO {
  return {
    id,
    uuid: `uuid-${id}`,
    rev: 1,
    rootId: 1,
    relPath: `IMG_${id}.JPG`,
    filename: `IMG_${id}.JPG`,
    status,
    format: 'jpeg',
    width: 4000,
    height: 3000,
    thumbhash: '',
    rating: 0,
    pickStatus: 'none',
    capturedAt: id * 1000,
    thumbUrl: `/thumbs/lib/uuid-${id}/1/grid`,
    previewUrl: `/thumbs/lib/uuid-${id}/1/preview`,
  }
}

class FakeImage {
  src = ''
  decoding = 'async'
  loading = 'eager'
  complete = false
  naturalWidth = 0
  onload: ((ev: Event) => void) | null = null
  onerror: ((ev: Event) => void) | null = null
  attributes: Record<string, string> = {}

  setAttribute(name: string, value: string) {
    this.attributes[name] = value
    if (name === 'src') {
      this.src = value
    }
  }

  removeAttribute(name: string) {
    delete this.attributes[name]
    if (name === 'src') {
      this.src = ''
    }
  }

  triggerLoad() {
    this.complete = true
    this.naturalWidth = 2560
    this.onload?.(new Event('load'))
  }
}

describe('collectNeighborPreviewUrls', () => {
  it('collects online neighbor preview URLs in [+1, -1, +2] order and skips missing assets', () => {
    const assets = [makeAsset(1), makeAsset(2), makeAsset(3), makeAsset(4, 'missing'), makeAsset(5)]
    expect(collectNeighborPreviewUrls(assets, 1, 3)).toEqual([
      '/thumbs/lib/uuid-3/1/preview?v=3',
      '/thumbs/lib/uuid-1/1/preview?v=3',
    ])
    expect(collectNeighborPreviewUrls(assets, 2, 0)).toEqual([
      '/thumbs/lib/uuid-2/1/preview',
      '/thumbs/lib/uuid-5/1/preview',
    ])
    expect(collectNeighborPreviewUrls(assets, -1, 0)).toEqual([])
  })
})

describe('createPreviewCache', () => {
  it('caps in-flight predecodes to MAX_PREVIEW_PREDECODE_CONCURRENCY and enforces MAX_DECODED_PREVIEWS LRU', () => {
    const created: FakeImage[] = []
    const cache = createPreviewCache({
      createImage: () => {
        const img = new FakeImage()
        created.push(img)
        return img as unknown as HTMLImageElement
      },
    })

    const targets = Array.from({ length: 5 }, (_, i) => `/thumbs/lib/uuid-${i}/1/preview`)
    cache.setPredecodeTargets(targets)
    expect(created).toHaveLength(MAX_PREVIEW_PREDECODE_CONCURRENCY)

    while (created.some((img) => !img.complete && img.src)) {
      const next = created.find((img) => !img.complete && img.src)
      next?.triggerLoad()
    }
    expect(cache.size()).toBe(5)

    for (let i = 5; i < MAX_DECODED_PREVIEWS + 2; i += 1) {
      cache.markDecoded(`/thumbs/lib/uuid-${i}/1/preview`)
    }
    expect(cache.size()).toBe(MAX_DECODED_PREVIEWS)
    expect(cache.isDecoded('/thumbs/lib/uuid-0/1/preview')).toBe(false)
    expect(cache.isDecoded(`/thumbs/lib/uuid-${MAX_DECODED_PREVIEWS + 1}/1/preview`)).toBe(true)
  })
})

describe('shared preview cache', () => {
  afterEach(() => {
    clearPreviewCache()
  })

  it('persists decoded previews across callers until evicted or cleared', () => {
    const url = '/thumbs/lib/uuid-shared/1/preview'
    expect(isPreviewDecoded(url)).toBe(false)

    markPreviewDecoded(url)
    expect(isPreviewDecoded(url)).toBe(true)
    expect(getSharedPreviewCache().isDecoded(url)).toBe(true)

    evictPreviewDecoded(url)
    expect(isPreviewDecoded(url)).toBe(false)

    markPreviewDecoded(url)
    expect(isPreviewDecoded(url)).toBe(true)
    clearPreviewCache()
    expect(isPreviewDecoded(url)).toBe(false)
  })

  it('caps pinned preview bitmaps at MAX_PINNED_PREVIEWS and releases them on releasePreviewBitmaps()', () => {
    const created: FakeImage[] = []
    const cache = createPreviewCache({
      createImage: () => {
        const img = new FakeImage()
        created.push(img)
        return img as unknown as HTMLImageElement
      },
    })

    const targets = Array.from({ length: MAX_PINNED_PREVIEWS + 1 }, (_, i) => `/thumbs/lib/pin-${i}/1/preview`)
    cache.setPredecodeTargets(targets)
    while (created.some((img) => !img.complete && img.src)) {
      created.find((img) => !img.complete && img.src)?.triggerLoad()
    }

    expect(created[0].src).toBe('')
    for (let i = 1; i <= MAX_PINNED_PREVIEWS; i += 1) {
      expect(created[i].src).toContain(`pin-${i}`)
    }
    expect(cache.isDecoded(targets[0])).toBe(true)

    cache.releasePinned()
    for (const img of created) {
      expect(img.src).toBe('')
    }
    expect(cache.isDecoded(targets[1])).toBe(true)

    expect(() => releasePreviewBitmaps()).not.toThrow()
  })
})
