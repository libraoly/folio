import { createEffect, createMemo, createSignal, onCleanup, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { buildThumbUrl, releaseImageElement } from '@/lib/thumb-cache'
import type { AssetDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'

const LOUPE_SIZE_PX = 184
const DEFAULT_MAGNIFICATION = 2.5
const MIN_MAGNIFICATION = 1.5
const MAX_MAGNIFICATION = 4

export interface OpticalLoupeProps {
  enabled: boolean
  assets: readonly AssetDTO[]
  thumbEpoch: number
}

interface LoupeTarget {
  asset: AssetDTO
  rect: { left: number; top: number; width: number; height: number }
}

const lensClass = css({
  position: 'fixed',
  top: '0',
  left: '0',
  w: 'loupe',
  h: 'loupe',
  borderRadius: 'full',
  border: 'floatTop',
  boxShadow: 'float',
  bg: 'bg.canvas',
  overflow: 'hidden',
  pointerEvents: 'none',
  zIndex: 'toast',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
})

const centerDotClass = css({
  position: 'relative',
  w: 'loupeDot',
  h: 'loupeDot',
  borderRadius: 'full',
  bg: 'accent.default',
  opacity: 0.72,
  pointerEvents: 'none',
})

function isTextInputFocused(): boolean {
  if (typeof document === 'undefined') {
    return false
  }
  const el = document.activeElement
  if (!(el instanceof HTMLElement)) {
    return false
  }
  if (el.isContentEditable) {
    return true
  }
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n))
}

export function OpticalLoupe(props: OpticalLoupeProps) {
  const m = useMessages()
  const [lHeld, setLHeld] = createSignal(false)
  const [pointer, setPointer] = createSignal<{ x: number; y: number }>({ x: -1, y: -1 })
  const [magnification, setMagnification] = createSignal(DEFAULT_MAGNIFICATION)
  const [target, setTarget] = createSignal<LoupeTarget | null>(null)
  const [naturalSize, setNaturalSize] = createSignal<{ w: number; h: number }>({ w: 0, h: 0 })
  let hiddenProbeImg: HTMLImageElement | undefined

  const assetMap = createMemo(() => {
    const map = new Map<number, AssetDTO>()
    for (const a of props.assets) {
      map.set(a.id, a)
    }
    return map
  })

  const resolveTargetAt = (x: number, y: number): LoupeTarget | null => {
    if (typeof document === 'undefined' || x < 0 || y < 0) {
      return null
    }
    const el = document.elementFromPoint(x, y)
    if (!(el instanceof HTMLElement)) {
      return null
    }

    const tileEl = el.closest<HTMLElement>('[data-photo-tile="true"][data-asset-id]')
    if (tileEl) {
      const id = Number(tileEl.dataset.assetId)
      const asset = assetMap().get(id)
      if (!asset || asset.status !== 'online') {
        return null
      }
      const img = tileEl.querySelector<HTMLImageElement>('img:not([aria-hidden="true"])') ?? tileEl
      const r = img.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) {
        return null
      }
      return {
        asset,
        rect: { left: r.left, top: r.top, width: r.width, height: r.height },
      }
    }

    const lbPreview = el.closest<HTMLElement>('[data-lightbox-preview="true"], [data-lightbox-stage-frame="true"]')
    const lbRoot = el.closest<HTMLElement>('[data-lightbox-active-asset-id]')
    if (lbRoot && (lbPreview || el.closest('[data-zoomed]'))) {
      const id = Number(lbRoot.dataset.lightboxActiveAssetId)
      const asset = assetMap().get(id)
      const previewNode = lbRoot.querySelector<HTMLElement>('[data-lightbox-preview="true"]')
      if (!asset || asset.status !== 'online' || !previewNode) {
        return null
      }
      const r = previewNode.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) {
        return null
      }
      return {
        asset,
        rect: { left: r.left, top: r.top, width: r.width, height: r.height },
      }
    }

    return null
  }

  createEffect(
    () => props.enabled,
    (enabled) => {
      if (!enabled && lHeld()) {
        setLHeld(false)
        setTarget(null)
      }
    },
  )

  onSettled(() => {
    if (typeof window === 'undefined') {
      return
    }
    const handlePointerMove = (e: PointerEvent) => {
      const pt = { x: e.clientX, y: e.clientY }
      setPointer(pt)
      if (lHeld() && props.enabled) {
        setTarget(resolveTargetAt(pt.x, pt.y))
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!props.enabled || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) {
        return
      }
      if (e.code !== 'KeyL' || isTextInputFocused()) {
        return
      }
      setLHeld(true)
      const pt = pointer()
      setTarget(resolveTargetAt(pt.x, pt.y))
    }
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyL') {
        setLHeld(false)
        setTarget(null)
      }
    }
    const handleWheel = (e: WheelEvent) => {
      if (!lHeld() || !props.enabled || !target()) {
        return
      }
      e.preventDefault()
      setMagnification((cur) =>
        clamp(Number((cur + (e.deltaY < 0 ? 0.25 : -0.25)).toFixed(2)), MIN_MAGNIFICATION, MAX_MAGNIFICATION),
      )
    }
    const handleBlur = () => {
      setLHeld(false)
      setTarget(null)
    }

    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('wheel', handleWheel, { passive: false })
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('wheel', handleWheel)
      window.removeEventListener('blur', handleBlur)
    }
  })

  const previewUrl = createMemo(() => {
    const t = target()
    if (!t) {
      return ''
    }
    return buildThumbUrl(t.asset.previewUrl || t.asset.thumbUrl, props.thumbEpoch)
  })

  createEffect(
    () => previewUrl(),
    (url) => {
      releaseImageElement(hiddenProbeImg)
      hiddenProbeImg = undefined
      if (!url || typeof Image === 'undefined') {
        setNaturalSize({ w: 0, h: 0 })
        return
      }
      const probe = new Image()
      hiddenProbeImg = probe
      probe.decoding = 'async'
      probe.onload = () => {
        if (hiddenProbeImg === probe) {
          setNaturalSize({ w: probe.naturalWidth, h: probe.naturalHeight })
        }
      }
      probe.src = url
    },
  )

  onCleanup(() => {
    releaseImageElement(hiddenProbeImg)
    hiddenProbeImg = undefined
  })

  const lensGeometry = createMemo(() => {
    const t = target()
    const pt = pointer()
    if (!lHeld() || !props.enabled || !t || pt.x < 0 || pt.y < 0) {
      return null
    }
    const relX = clamp((pt.x - t.rect.left) / t.rect.width, 0, 1)
    const relY = clamp((pt.y - t.rect.top) / t.rect.height, 0, 1)
    const mag = magnification()
    const nat = naturalSize()
    const baseW = nat.w > 0 ? Math.max(t.rect.width * mag, nat.w) : t.rect.width * mag
    const baseH = nat.h > 0 ? Math.max(t.rect.height * mag, nat.h) : t.rect.height * mag
    const half = LOUPE_SIZE_PX / 2
    const bgX = half - relX * baseW
    const bgY = half - relY * baseH
    const left = clamp(
      pt.x - half,
      8,
      Math.max(8, (typeof window !== 'undefined' ? window.innerWidth : 1200) - LOUPE_SIZE_PX - 8),
    )
    const top = clamp(
      pt.y - half,
      8,
      Math.max(8, (typeof window !== 'undefined' ? window.innerHeight : 800) - LOUPE_SIZE_PX - 8),
    )

    return {
      left,
      top,
      bgSize: `${Math.round(baseW)}px ${Math.round(baseH)}px`,
      bgPos: `${Math.round(bgX)}px ${Math.round(bgY)}px`,
    }
  })

  const loupeState = createMemo(() => {
    const geom = lensGeometry()
    const url = previewUrl()
    return geom && url ? { geom, url } : null
  })

  return (
    <Show when={loupeState()}>
      {(state) => (
        <div
          aria-label={m().lightbox.loupeAria}
          data-optical-loupe="true"
          class={lensClass}
          style={{
            transform: `translate3d(${state().geom.left}px, ${state().geom.top}px, 0)`,
            'background-image': `url("${state().url}")`,
            'background-repeat': 'no-repeat',
            'background-size': state().geom.bgSize,
            'background-position': state().geom.bgPos,
          }}
        >
          <span class={centerDotClass} aria-hidden="true" />
        </div>
      )}
    </Show>
  )
}
