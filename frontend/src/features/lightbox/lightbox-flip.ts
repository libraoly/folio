import { untrack } from 'solid-js'
import { prefersReducedMotion } from '@/lib/media'
import type { AssetDTO } from '@/platform/bindings'

const OPEN_FLIP_DURATION_MS = 220
const CLOSE_FLIP_DURATION_MS = 180
const FLIP_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'

export interface LightboxFlipControllerDeps {
  getRootEl: () => HTMLDivElement | undefined
  getFrameEl: () => HTMLDivElement | undefined
  getActiveAsset: () => AssetDTO | null
  getPanOffset: () => { x: number; y: number }
  getZoomScale: () => number
  getGridTileRect?: (uuid: string) => DOMRect | null
  ensureGridAssetVisible?: (assetId: number) => void
  onClose: () => void
}

function ignoreAbortError(anim: Animation): void {
  void anim.finished?.catch((err: unknown) => {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return
    }
    throw err
  })
}

export function createLightboxFlipController(deps: LightboxFlipControllerDeps) {
  let activeFlipAnim: Animation | null = null
  let rootAnim: Animation | null = null
  let closeFallbackTimer: number | null = null
  let closeSeq = 0
  let isClosing = false
  let closeFinished = false

  const cancelActiveFlip = () => {
    closeSeq += 1
    isClosing = false
    closeFinished = false
    if (activeFlipAnim) {
      activeFlipAnim.cancel()
      activeFlipAnim = null
    }
    if (rootAnim) {
      rootAnim.cancel()
      rootAnim = null
    }
    if (closeFallbackTimer !== null) {
      window.clearTimeout(closeFallbackTimer)
      closeFallbackTimer = null
    }
    const rootEl = deps.getRootEl()
    if (rootEl) {
      rootEl.style.pointerEvents = ''
    }
  }

  const animateOpen = (onSettled?: () => void): boolean => {
    const initialAsset = untrack(deps.getActiveAsset)
    const frameEl = deps.getFrameEl()
    const sourceRect = initialAsset ? (deps.getGridTileRect?.(initialAsset.uuid) ?? null) : null
    if (
      !initialAsset ||
      !sourceRect ||
      sourceRect.width <= 0 ||
      !frameEl ||
      prefersReducedMotion() ||
      typeof frameEl.animate !== 'function'
    ) {
      return false
    }
    const destRect = frameEl.getBoundingClientRect()
    if (destRect.width <= 0 || destRect.height <= 0) {
      return false
    }
    const dx = sourceRect.left + sourceRect.width / 2 - (destRect.left + destRect.width / 2)
    const dy = sourceRect.top + sourceRect.height / 2 - (destRect.top + destRect.height / 2)
    const sx = sourceRect.width / destRect.width
    const sy = sourceRect.height / destRect.height

    cancelActiveFlip()
    const anim = frameEl.animate(
      [
        { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
        { transform: 'translate3d(0px, 0px, 0) scale(1, 1)' },
      ],
      {
        duration: OPEN_FLIP_DURATION_MS,
        easing: FLIP_EASING,
        fill: 'none',
      },
    )
    activeFlipAnim = anim
    ignoreAbortError(anim)

    let settled = false
    const settle = () => {
      if (activeFlipAnim === anim) {
        activeFlipAnim = null
      }
      if (!settled) {
        settled = true
        onSettled?.()
      }
    }
    anim.onfinish = settle
    anim.oncancel = settle
    return true
  }

  const finishClose = () => {
    if (closeFinished) {
      return
    }
    closeFinished = true
    cancelActiveFlip()
    deps.onClose()
  }

  const requestClose = () => {
    if (isClosing) {
      finishClose()
      return
    }

    const asset = untrack(deps.getActiveAsset)
    const frameEl = deps.getFrameEl()
    const rootEl = deps.getRootEl()
    const wasOpenFlipping = activeFlipAnim !== null
    const visualRect = frameEl?.getBoundingClientRect() ?? null

    cancelActiveFlip()
    const seq = ++closeSeq
    isClosing = true

    if (asset) {
      deps.ensureGridAssetVisible?.(asset.id)
    }

    const destRect = asset ? (deps.getGridTileRect?.(asset.uuid) ?? null) : null
    if (!asset || !destRect || destRect.width <= 0 || prefersReducedMotion() || !frameEl || !rootEl) {
      finishClose()
      return
    }

    const restRect = frameEl.getBoundingClientRect()
    if (restRect.width <= 0 || restRect.height <= 0 || typeof frameEl.animate !== 'function') {
      finishClose()
      return
    }

    const pan = untrack(deps.getPanOffset)
    const scale = untrack(deps.getZoomScale)
    const baseW = restRect.width / scale
    const baseH = restRect.height / scale
    const baseCx = restRect.left + restRect.width / 2 - pan.x
    const baseCy = restRect.top + restRect.height / 2 - pan.y

    let startTransform = `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale}, ${scale})`
    if (wasOpenFlipping && visualRect && visualRect.width > 0 && visualRect.height > 0 && scale === 1) {
      const startDx = visualRect.left + visualRect.width / 2 - baseCx
      const startDy = visualRect.top + visualRect.height / 2 - baseCy
      const startSx = visualRect.width / baseW
      const startSy = visualRect.height / baseH
      startTransform = `translate3d(${startDx}px, ${startDy}px, 0) scale(${startSx}, ${startSy})`
    }

    const endDx = destRect.left + destRect.width / 2 - baseCx
    const endDy = destRect.top + destRect.height / 2 - baseCy
    const endSx = destRect.width / baseW
    const endSy = destRect.height / baseH
    const endTransform = `translate3d(${endDx}px, ${endDy}px, 0) scale(${endSx}, ${endSy})`

    rootEl.style.pointerEvents = 'none'

    if (typeof rootEl.animate === 'function') {
      rootAnim = rootEl.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: CLOSE_FLIP_DURATION_MS,
        easing: FLIP_EASING,
        fill: 'forwards',
      })
      ignoreAbortError(rootAnim)
    }

    const closeAnim = frameEl.animate([{ transform: startTransform }, { transform: endTransform }], {
      duration: CLOSE_FLIP_DURATION_MS,
      easing: FLIP_EASING,
      fill: 'forwards',
    })
    activeFlipAnim = closeAnim
    ignoreAbortError(closeAnim)

    closeFallbackTimer = window.setTimeout(() => {
      closeFallbackTimer = null
      if (seq === closeSeq) {
        finishClose()
      }
    }, CLOSE_FLIP_DURATION_MS + 60)
    void closeAnim.finished?.finally(() => {
      if (seq === closeSeq) {
        finishClose()
      }
    })
  }

  return {
    animateOpen,
    requestClose,
    cancelActiveFlip,
  }
}
