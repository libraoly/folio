import { cleanup } from '@solidjs/testing-library'
import { afterEach, vi } from 'vite-plus/test'
import type { AssetDTO } from '@/stores'
import { clearThumbCache } from '@/lib/thumb-cache'

export function makeAsset(id: number, width = 3000, height = 2000): AssetDTO {
  return {
    id,
    uuid: `asset-${id}`,
    rootId: 1,
    filename: `IMG_${id}.JPG`,
    relPath: `IMG_${id}.JPG`,
    format: 'jpeg',
    width,
    height,
    capturedAt: 1700000000 + id,
    rating: 0,
    pickStatus: 'none',
    status: 'online',
    rev: 1,
    thumbhash: '',
    thumbUrl: `/thumbs/${id}.jpg`,
    previewUrl: `/thumbs/${id}_preview.jpg`,
  }
}

export function installPhotoGridTestCleanup() {
  afterEach(() => {
    clearThumbCache()
    vi.useRealTimers()
    cleanup()
  })
}

export function setupScrollMetrics(
  scrollEl: HTMLDivElement,
  width = 900,
  height = 720,
  rootEl?: HTMLDivElement,
  rootWidth = 1120,
) {
  if (rootEl) {
    Object.defineProperty(rootEl, 'clientWidth', { configurable: true, value: rootWidth })
  }
  Object.defineProperty(scrollEl, 'clientWidth', { configurable: true, value: width })
  Object.defineProperty(scrollEl, 'offsetWidth', { configurable: true, value: width })
  Object.defineProperty(scrollEl, 'clientHeight', { configurable: true, value: height })
}

export function parseTileXY(el: HTMLElement) {
  const m = el.style.transform.match(/translate(?:3d)?\(([-\d.]+)px,\s*([-\d.]+)px/)
  return {
    left: m ? Number(m[1]) : 0,
    top: m ? Number(m[2]) : 0,
  }
}
