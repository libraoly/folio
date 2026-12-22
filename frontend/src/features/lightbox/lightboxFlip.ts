import { prefersReducedMotion } from '@/lib/media'
import type { AssetDTO } from '@/platform/bindings'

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

export function createLightboxFlipController(deps: LightboxFlipControllerDeps) {
  let activeFlipAnim: Animation | null = null
  let isClosing = false

  const cancelActiveFlip = () => {
    if (activeFlipAnim) {
      activeFlipAnim.cancel()
      activeFlipAnim = null
    }
  }

  const animateOpen = () => {
    const initialAsset = deps.getActiveAsset()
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
      return
    }
    const destRect = frameEl.getBoundingClientRect()
    if (destRect.width <= 0 || destRect.height <= 0) {
      return
    }
    const dx = sourceRect.left + sourceRect.width / 2 - (destRect.left + destRect.width / 2)
    const dy = sourceRect.top + sourceRect.height / 2 - (destRect.top + destRect.height / 2)
    const sx = sourceRect.width / destRect.width
    const sy = sourceRect.height / destRect.height
    activeFlipAnim = frameEl.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transform: 'translate(0, 0) scale(1)' }],
      {
        duration: 220,
        easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
        fill: 'none',
      },
    )
  }

  const finishClose = () => {
    cancelActiveFlip()
    deps.onClose()
  }

  const requestClose = () => {
    if (isClosing) {
      return
    }
    isClosing = true
    cancelActiveFlip()

    const asset = deps.getActiveAsset()
    if (asset) {
      deps.ensureGridAssetVisible?.(asset.id)
    }

    const frameEl = deps.getFrameEl()
    const rootEl = deps.getRootEl()
    const destRect = asset ? (deps.getGridTileRect?.(asset.uuid) ?? null) : null
    if (!asset || !destRect || destRect.width <= 0 || prefersReducedMotion() || !frameEl || !rootEl) {
      finishClose()
      return
    }

    const sourceRect = frameEl.getBoundingClientRect()
    if (sourceRect.width <= 0 || sourceRect.height <= 0 || typeof frameEl.animate !== 'function') {
      finishClose()
      return
    }

    const dx = destRect.left + destRect.width / 2 - (sourceRect.left + sourceRect.width / 2)
    const dy = destRect.top + destRect.height / 2 - (sourceRect.top + sourceRect.height / 2)
    const sx = destRect.width / sourceRect.width
    const sy = destRect.height / sourceRect.height

    if (typeof rootEl.animate === 'function') {
      rootEl.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: 180,
        easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
        fill: 'forwards',
      })
    }

    const pan = deps.getPanOffset()
    const closeAnim = frameEl.animate(
      [
        { transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${deps.getZoomScale()})` },
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
      ],
      {
        duration: 180,
        easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
        fill: 'forwards',
      },
    )
    activeFlipAnim = closeAnim

    const fallbackTimer = window.setTimeout(() => {
      finishClose()
    }, 240)
    void closeAnim.finished.finally(() => {
      window.clearTimeout(fallbackTimer)
      finishClose()
    })
  }

  return {
    animateOpen,
    requestClose,
    cancelActiveFlip,
  }
}
