import type { AssetDTO } from '@/platform/bindings'

export const FILMSTRIP_THUMB_HEIGHT = 48
export const FILMSTRIP_GAP = 6
export const FILMSTRIP_PADDING_X = 16
export const MIN_FILMSTRIP_ITEM_WIDTH = 32
export const MAX_FILMSTRIP_ITEM_WIDTH = 96

export interface FilmstripLayoutItem {
  asset: AssetDTO
  index: number
  left: number
  width: number
  centerX: number
}

export interface FilmstripLayout {
  items: FilmstripLayoutItem[]
  totalWidth: number
  indexById: Map<number, number>
}

export interface VisibleFilmstripRange {
  start: number
  end: number
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

export function computeFilmstripItemWidth(width: number, height: number): number {
  const aspect = width > 0 && height > 0 ? width / height : 1.5
  return Math.round(clamp(FILMSTRIP_THUMB_HEIGHT * aspect, MIN_FILMSTRIP_ITEM_WIDTH, MAX_FILMSTRIP_ITEM_WIDTH))
}

export function computeFilmstripLayout(assets: readonly AssetDTO[]): FilmstripLayout {
  const items: FilmstripLayoutItem[] = []
  const indexById = new Map<number, number>()
  let cursorX = FILMSTRIP_PADDING_X

  for (let i = 0; i < assets.length; i += 1) {
    const asset = assets[i]
    const width = computeFilmstripItemWidth(asset.width, asset.height)
    const left = cursorX
    items.push({
      asset,
      index: i,
      left,
      width,
      centerX: left + width / 2,
    })
    indexById.set(asset.id, i)
    cursorX += width + (i < assets.length - 1 ? FILMSTRIP_GAP : 0)
  }

  const totalWidth = assets.length > 0 ? cursorX + FILMSTRIP_PADDING_X : 0
  return { items, totalWidth, indexById }
}

export function findVisibleFilmstripRange(
  items: readonly FilmstripLayoutItem[],
  scrollLeft: number,
  viewportWidth: number,
  overscanPx = 240,
): VisibleFilmstripRange {
  if (items.length === 0) {
    return { start: 0, end: -1 }
  }

  const minX = Math.max(0, scrollLeft - overscanPx)
  const maxX = Math.max(minX, scrollLeft + Math.max(0, viewportWidth) + overscanPx)

  let lo = 0
  let hi = items.length - 1
  let start = items.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (items[mid].left + items[mid].width >= minX) {
      start = mid
      hi = mid - 1
    } else {
      lo = mid + 1
    }
  }

  lo = start
  hi = items.length - 1
  let end = start - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (items[mid].left <= maxX) {
      end = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }

  if (end < start) {
    return { start: 0, end: -1 }
  }
  return { start, end }
}

export function computeFilmstripScrollTarget(
  item: Pick<FilmstripLayoutItem, 'centerX'>,
  viewportWidth: number,
  totalWidth: number,
): number {
  const maxScroll = Math.max(0, totalWidth - Math.max(0, viewportWidth))
  return clamp(Math.round(item.centerX - Math.max(0, viewportWidth) / 2), 0, maxScroll)
}
