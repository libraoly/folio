import { createEffect, createMemo, createSignal } from 'solid-js'
import type { AssetDTO } from '@/stores'
import { getVisibleRowRange, type LayoutRow } from './justified-layout'
import { buildThumbUrl, clearThumbCache, peekThumbDecoded, setPredecodeTargets } from '@/lib/thumb-cache'

const PREDECODE_AHEAD_PX = 1600
const PREDECODE_BEHIND_PX = 800

export function collectPredecodeUrls(
  rows: readonly LayoutRow[],
  assets: readonly { thumbUrl: string }[],
  renderedRange: { start: number; end: number },
  preRange: { start: number; end: number },
  scrollDir: 1 | -1,
  thumbEpoch: number,
): string[] {
  const urls: string[] = []

  const pushRow = (rowIndex: number) => {
    const row = rows[rowIndex]
    if (!row) {
      return
    }
    for (const tile of row.items) {
      const asset = assets[tile.itemIndex]
      if (!asset) {
        continue
      }
      const url = buildThumbUrl(asset.thumbUrl, thumbEpoch)
      if (url) {
        urls.push(url)
      }
    }
  }

  const pushForward = () => {
    const start = Math.max(preRange.start, renderedRange.end)
    for (let r = start; r < preRange.end; r += 1) {
      pushRow(r)
    }
  }

  const pushBackward = () => {
    const end = Math.min(preRange.end, renderedRange.start)
    for (let r = end - 1; r >= preRange.start; r -= 1) {
      pushRow(r)
    }
  }

  if (scrollDir >= 0) {
    pushForward()
    pushBackward()
  } else {
    pushBackward()
    pushForward()
  }

  return urls
}

export interface RowRange {
  start: number
  end: number
}

export interface GridPredecodeDeps {
  getRows: () => LayoutRow[]
  getAssets: () => readonly AssetDTO[]
  getScrollTop: () => number
  getViewportHeight: () => number
  getScrollDir: () => 1 | -1
  isFastScrolling: () => boolean
  isLightboxOpen: () => boolean
  getThumbEpoch: () => number
  getRetryFailedEpoch: () => number
  getViewportRowRange: () => RowRange
  getRenderedRowRange: () => RowRange
  rowRangeEquals: (a: RowRange, b: RowRange) => boolean
}

export function useGridPredecode(deps: GridPredecodeDeps) {
  const [settledVersion, setSettledVersion] = createSignal(0)
  const failedUrls = new Set<string>()
  let viewportPendingCached = false

  createEffect(
    () => deps.getThumbEpoch(),
    () => {
      clearThumbCache()
      failedUrls.clear()
      setSettledVersion((v) => v + 1)
    },
    { defer: true },
  )

  createEffect(
    () => deps.getRetryFailedEpoch(),
    () => {
      failedUrls.clear()
      setSettledVersion((v) => v + 1)
    },
    { defer: true },
  )

  const viewportHasColdPending = createMemo(() => {
    settledVersion()
    if (deps.isFastScrolling()) {
      viewportPendingCached = true
      return true
    }
    const vp = deps.getViewportRowRange()
    const rows = deps.getRows()
    const assets = deps.getAssets()
    const epoch = deps.getThumbEpoch()
    for (let r = vp.start; r < vp.end; r += 1) {
      const row = rows[r]
      if (!row) {
        continue
      }
      for (const tile of row.items) {
        const asset = assets[tile.itemIndex]
        if (!asset) {
          continue
        }
        const url = buildThumbUrl(asset.thumbUrl, epoch)
        if (!url) {
          continue
        }
        if (!peekThumbDecoded(url) && !failedUrls.has(url)) {
          viewportPendingCached = true
          return true
        }
      }
    }
    viewportPendingCached = false
    return false
  })

  const handleThumbSettled = (url: string, ok: boolean) => {
    if (!url) {
      return
    }
    if (ok) {
      failedUrls.delete(url)
    } else {
      failedUrls.add(url)
    }
    if (viewportPendingCached) {
      setSettledVersion((v) => v + 1)
    }
  }

  const predecodeRowRange = createMemo(
    () => {
      const dir = deps.getScrollDir()
      const aheadTop = dir < 0 ? PREDECODE_AHEAD_PX : PREDECODE_BEHIND_PX
      const aheadBottom = dir > 0 ? PREDECODE_AHEAD_PX : PREDECODE_BEHIND_PX
      return getVisibleRowRange(deps.getRows(), deps.getScrollTop(), deps.getViewportHeight(), aheadTop, aheadBottom)
    },
    { equals: deps.rowRangeEquals },
  )

  const predecodeEnabled = createMemo(
    () => !deps.isLightboxOpen() && !deps.isFastScrolling() && !viewportHasColdPending(),
  )

  const predecodeInput = createMemo(
    () => {
      if (!predecodeEnabled()) {
        return null
      }
      return {
        rows: deps.getRows(),
        assets: deps.getAssets(),
        renderedRange: deps.getRenderedRowRange(),
        preRange: predecodeRowRange(),
        dir: deps.getScrollDir(),
        epoch: deps.getThumbEpoch(),
      }
    },
    {
      equals: (a, b) =>
        a === b ||
        (a !== null &&
          b !== null &&
          a.rows === b.rows &&
          a.assets === b.assets &&
          deps.rowRangeEquals(a.renderedRange, b.renderedRange) &&
          deps.rowRangeEquals(a.preRange, b.preRange) &&
          a.dir === b.dir &&
          a.epoch === b.epoch),
    },
  )

  createEffect(predecodeInput, (input) => {
    if (!input) {
      setPredecodeTargets([])
      return
    }
    setPredecodeTargets(
      collectPredecodeUrls(input.rows, input.assets, input.renderedRange, input.preRange, input.dir, input.epoch),
    )
  })

  return {
    viewportHasColdPending,
    handleThumbSettled,
    clearFailedUrls: () => failedUrls.clear(),
  }
}
