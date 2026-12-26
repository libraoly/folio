import { createSignal } from 'solid-js'
import type { JustifiedLayoutResult } from './justified-layout'

const PROGRAMMATIC_SCROLL_GUARD_MS = 50
const RENDER_OVERSCAN_IDLE_PX = 600
const RENDER_OVERSCAN_TRAILING_PX = 300
const RENDER_OVERSCAN_MEDIUM_PX = 1100
const RENDER_OVERSCAN_FAST_LEADING_PX = 250
export const RENDER_OVERSCAN_FAST_TRAILING_PX = 150
export { RENDER_OVERSCAN_IDLE_PX, RENDER_OVERSCAN_TRAILING_PX }
const MEDIUM_SCROLL_VELOCITY_PX_S = 800
const FAST_SCROLL_ENTER_PX_S = 3500
const FAST_SCROLL_EXIT_PX_S = 450
const SCROLL_SETTLE_MS = 100

export interface GridScrollDeps {
  getScrollEl: () => HTMLDivElement | undefined
  getViewportHeight: () => number
  getLayout: () => JustifiedLayoutResult
  getTopInset: () => number
  getBottomInset?: () => number
  onScrolledChange?: (scrolled: boolean) => void
  onInterruptReflow: () => void
  isDragging?: () => boolean
}

export function useGridScroll(deps: GridScrollDeps) {
  const [scrollTop, setScrollTop] = createSignal(0)
  const [scrollDir, setScrollDir] = createSignal<1 | -1>(1)
  const [isScrolling, setIsScrolling] = createSignal(false)
  const [isFastScrolling, setIsFastScrolling] = createSignal(false)
  const [leadingOverscan, setLeadingOverscan] = createSignal(RENDER_OVERSCAN_IDLE_PX)

  let programmaticScrollTop: number | null = null
  let programmaticScrollTimer: ReturnType<typeof setTimeout> | undefined
  let lastScrollTop = 0
  let lastScrollTime = 0
  let prevCommittedScrollTop = 0
  let lastScrolled = false
  let scrollSettleTimer: ReturnType<typeof setTimeout> | undefined

  const clearProgrammaticScrollGuard = () => {
    if (programmaticScrollTimer !== undefined) {
      clearTimeout(programmaticScrollTimer)
      programmaticScrollTimer = undefined
    }
    programmaticScrollTop = null
  }

  const syncScrolledState = (nextTop: number) => {
    const nextScrolled = nextTop > 2
    if (nextScrolled !== lastScrolled) {
      lastScrolled = nextScrolled
      deps.onScrolledChange?.(nextScrolled)
    }
  }

  const resetScrollActivity = () => {
    if (scrollSettleTimer !== undefined) {
      clearTimeout(scrollSettleTimer)
      scrollSettleTimer = undefined
    }
    setIsScrolling(false)
    setIsFastScrolling(false)
    setLeadingOverscan(RENDER_OVERSCAN_IDLE_PX)
  }

  const scheduleScrollSettle = () => {
    if (scrollSettleTimer !== undefined) {
      clearTimeout(scrollSettleTimer)
    }
    scrollSettleTimer = setTimeout(() => {
      scrollSettleTimer = undefined
      resetScrollActivity()
    }, SCROLL_SETTLE_MS)
  }

  const commitScrollTop = (nextTop: number) => {
    if (nextTop > prevCommittedScrollTop + 2) {
      setScrollDir(1)
    } else if (nextTop < prevCommittedScrollTop - 2) {
      setScrollDir(-1)
    }
    prevCommittedScrollTop = nextTop
    lastScrollTop = nextTop
    setScrollTop(nextTop)
    syncScrolledState(nextTop)
  }

  const applyProgrammaticScroll = (targetTop: number): number => {
    const scrollEl = deps.getScrollEl()
    if (!scrollEl) {
      commitScrollTop(targetTop)
      return targetTop
    }
    clearProgrammaticScrollGuard()
    scrollEl.scrollTop = targetTop
    const actualTop = scrollEl.scrollTop
    programmaticScrollTop = actualTop
    commitScrollTop(actualTop)
    programmaticScrollTimer = setTimeout(() => {
      programmaticScrollTimer = undefined
      programmaticScrollTop = null
    }, PROGRAMMATIC_SCROLL_GUARD_MS)
    return actualTop
  }

  const handleScroll = () => {
    const scrollEl = deps.getScrollEl()
    if (!scrollEl) {
      return
    }
    const currentTop = scrollEl.scrollTop
    if (programmaticScrollTop !== null && Math.abs(currentTop - programmaticScrollTop) <= 2) {
      clearProgrammaticScrollGuard()
      lastScrollTop = currentTop
      syncScrolledState(currentTop)
      return
    }
    clearProgrammaticScrollGuard()

    const now = performance.now()
    const absDelta = Math.abs(currentTop - lastScrollTop)

    if (absDelta > 2 && !deps.isDragging?.()) {
      deps.onInterruptReflow()
    }

    if (absDelta > 0) {
      const dt = lastScrollTime > 0 ? Math.min(100, Math.max(8, now - lastScrollTime)) : 100
      const velocity = (absDelta / dt) * 1000
      const vh = deps.getViewportHeight()
      const isJump = absDelta >= Math.max(480, vh * 0.9)

      setIsScrolling(true)
      if (velocity >= FAST_SCROLL_ENTER_PX_S || isJump) {
        setIsFastScrolling(true)
        setLeadingOverscan(RENDER_OVERSCAN_FAST_LEADING_PX)
      } else if (isFastScrolling() && velocity <= FAST_SCROLL_EXIT_PX_S && absDelta < 48) {
        setIsFastScrolling(false)
        setLeadingOverscan(
          velocity >= MEDIUM_SCROLL_VELOCITY_PX_S ? RENDER_OVERSCAN_MEDIUM_PX : RENDER_OVERSCAN_IDLE_PX,
        )
      } else if (!isFastScrolling() && velocity >= MEDIUM_SCROLL_VELOCITY_PX_S) {
        setLeadingOverscan(RENDER_OVERSCAN_MEDIUM_PX)
      }
      scheduleScrollSettle()
    }

    lastScrollTime = now
    commitScrollTop(currentTop)
  }

  const ensureRowVisible = (targetId: number) => {
    const scrollEl = deps.getScrollEl()
    if (!scrollEl) {
      return
    }
    const curLayout = deps.getLayout()
    const rowIdx = curLayout.rowIndexById.get(targetId)
    const targetRow = rowIdx !== undefined ? curLayout.rows[rowIdx] : undefined
    if (!targetRow) {
      return
    }
    const topClearance = deps.getTopInset() + 12
    const bottomClearance = 12 + (deps.getBottomInset?.() ?? 0)
    const viewTop = scrollEl.scrollTop
    const viewHeight = scrollEl.clientHeight
    if (viewHeight <= 0) {
      return
    }
    if (targetRow.top - topClearance < viewTop) {
      scrollEl.scrollTop = Math.max(0, targetRow.top - topClearance)
      commitScrollTop(scrollEl.scrollTop)
    } else if (targetRow.top + targetRow.height + bottomClearance > viewTop + viewHeight) {
      scrollEl.scrollTop = targetRow.top + targetRow.height + bottomClearance - viewHeight
      commitScrollTop(scrollEl.scrollTop)
    }
  }

  const prepareForViewSwapScrollReset = () => {
    resetScrollActivity()
    lastScrollTime = 0
    prevCommittedScrollTop = 0
    setScrollDir(1)
    return applyProgrammaticScroll(0)
  }

  const cleanup = () => {
    clearProgrammaticScrollGuard()
    if (scrollSettleTimer !== undefined) {
      clearTimeout(scrollSettleTimer)
      scrollSettleTimer = undefined
    }
  }

  return {
    scrollTop,
    scrollDir,
    isScrolling,
    isFastScrolling,
    leadingOverscan,
    resetScrollActivity,
    commitScrollTop,
    applyProgrammaticScroll,
    handleScroll,
    ensureRowVisible,
    prepareForViewSwapScrollReset,
    cleanup,
  }
}
