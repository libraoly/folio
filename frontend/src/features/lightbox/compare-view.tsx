import { Ban, Columns2, Flag, Maximize2, Minimize2, MoveHorizontal, SplitSquareHorizontal, X } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, onCleanup, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { buildThumbUrl, releaseImageElement } from '@/lib/thumb-cache'
import { decodeThumbHashDataURL } from '@/lib/thumbhash'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO, HapticPattern } from '@/platform/bindings'
import { useAppLocale, useMessages } from '@/stores'
import { Button, StarRating } from '@/ui'
import {
  clampPanOffset,
  computeZoomMetrics,
  FIT_TRANSFORM,
  formatZoomLabel,
  isZoomedScale,
  normalizeWheelDelta,
  zoomAtAnchor,
  type Point,
  type ZoomTransform,
} from './lightbox-zoom'

export interface CompareViewProps {
  assets: readonly AssetDTO[]
  thumbEpoch: number
  showTrafficLightInset?: boolean
  windowFocused?: boolean
  onSetRating: (assetId: number, rating: number) => void
  onSetPickStatus: (assetId: number, pickStatus: 'none' | 'pick' | 'reject') => void
  onHapticDetent?: (pattern: HapticPattern) => void
  onClose: () => void
}

type CompareMode = 'split' | 'curtain'

const overlayClass = css({
  position: 'fixed',
  inset: '0',
  zIndex: 'lightbox',
  bg: 'bg.canvas',
  color: 'fg.default',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
})

const topBarClass = css({
  h: 'topbarLightbox',
  flexShrink: 0,
  px: '3',
  bg: 'bg.canvas',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  userSelect: 'none',
  '& > *': {
    transitionProperty: 'opacity',
    transitionDuration: 'press',
    transitionTimingFunction: 'out',
  },
  "&[data-window-focused='false'] > *": {
    opacity: 0.6,
  },
})

const splitStageClass = css({
  flex: '1',
  minH: '0',
  minW: '0',
  p: '3',
  display: 'grid',
  gap: '2',
  overflow: 'hidden',
  touchAction: 'none',
})

const paneCardClass = css({
  position: 'relative',
  minW: '0',
  minH: '0',
  borderRadius: 'control',
  bg: 'bg.surface',
  border: 'subtle',
  overflow: 'hidden',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  "&[data-focused='true']": {
    borderColor: 'accent.default',
  },
})

const paneFooterClass = css({
  position: 'absolute',
  bottom: '2',
  left: '2',
  right: '2',
  px: '2',
  py: '1',
  borderRadius: 'control',
  bg: 'bg.chrome',
  backdropFilter: 'auto',
  backdropBlur: 'badge',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  pointerEvents: 'auto',
  _reducedTransparency: {
    backdropFilter: 'none',
    bg: 'bg.float',
  },
})

const curtainStageClass = css({
  position: 'relative',
  flex: '1',
  minH: '0',
  minW: '0',
  m: '3',
  borderRadius: 'control',
  bg: 'bg.surface',
  overflow: 'hidden',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  userSelect: 'none',
  touchAction: 'none',
})

const curtainDividerClass = css({
  position: 'absolute',
  top: '0',
  bottom: '0',
  w: 'accentBarW',
  bg: 'overlay.white',
  boxShadow: 'float',
  transform: 'translateX(-50%)',
  pointerEvents: 'none',
  zIndex: 'sticky',
})

const curtainHandleBtnClass = css({
  position: 'absolute',
  top: '0',
  bottom: '0',
  my: 'auto',
  w: 'curtainHandle',
  h: 'curtainHandle',
  transform: 'translateX(-50%)',
  borderRadius: 'full',
  bg: 'bg.float',
  border: 'floatTop',
  boxShadow: 'float',
  color: 'fg.default',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'ew-resize',
  zIndex: 'batch',
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
})

const imgContainClass = css({
  position: 'relative',
  maxW: 'full',
  maxH: 'full',
  w: 'full',
  h: 'full',
  objectFit: 'contain',
  display: 'block',
  pointerEvents: 'none',
  userSelect: 'none',
})

function ComparePaneImage(props: {
  asset: AssetDTO
  thumbEpoch: number
  transform: ZoomTransform
  clipRightPct?: number
  absoluteFill?: boolean
}) {
  const [loaded, setLoaded] = createSignal(false)
  let imgEl: HTMLImageElement | undefined
  let thumbEl: HTMLImageElement | undefined

  const previewUrl = createMemo(() => buildThumbUrl(props.asset.previewUrl || props.asset.thumbUrl, props.thumbEpoch))
  const thumbUrl = createMemo(() => buildThumbUrl(props.asset.thumbUrl, props.thumbEpoch))
  const placeholderUrl = createMemo(() => decodeThumbHashDataURL(props.asset.thumbhash))

  createEffect(
    () => props.asset.id,
    () => {
      setLoaded(false)
    },
  )

  onCleanup(() => {
    releaseImageElement(imgEl)
    releaseImageElement(thumbEl)
    imgEl = undefined
    thumbEl = undefined
  })

  const clipStyle = () => (props.clipRightPct !== undefined ? `inset(0 ${props.clipRightPct}% 0 0)` : undefined)

  return (
    <div
      style={{
        position: props.absoluteFill ? 'absolute' : 'relative',
        inset: props.absoluteFill ? '0' : undefined,
        width: '100%',
        height: '100%',
        display: 'flex',
        'align-items': 'center',
        'justify-content': 'center',
        'clip-path': clipStyle(),
        transform:
          props.transform.scale !== 1 || props.transform.x !== 0 || props.transform.y !== 0
            ? `translate3d(${props.transform.x}px, ${props.transform.y}px, 0) scale(${props.transform.scale})`
            : undefined,
        'transform-origin': 'center center',
        'background-image': !loaded() && placeholderUrl() ? `url("${placeholderUrl()}")` : undefined,
        'background-size': 'contain',
        'background-repeat': 'no-repeat',
        'background-position': 'center',
      }}
    >
      <Show when={!loaded() && thumbUrl()}>
        {(src) => (
          <img
            ref={(el) => {
              thumbEl = el
            }}
            src={src()}
            alt=""
            aria-hidden="true"
            draggable="false"
            class={imgContainClass}
            style={{ position: 'absolute', inset: '0' }}
          />
        )}
      </Show>
      <Show when={previewUrl()}>
        {(src) => (
          <img
            ref={(el) => {
              imgEl = el
            }}
            src={src()}
            alt={props.asset.filename}
            draggable="false"
            class={imgContainClass}
            style={{ opacity: loaded() ? 1 : 0 }}
            onLoad={() => setLoaded(true)}
          />
        )}
      </Show>
    </div>
  )
}

export function CompareView(props: CompareViewProps) {
  const locale = useAppLocale()
  const m = useMessages()
  const [mode, setMode] = createSignal<CompareMode>('split')
  const [focusedIndex, setFocusedIndex] = createSignal(0)
  const [curtainPct, setCurtainPct] = createSignal(50)
  const [zoomTransform, setZoomTransform] = createSignal<ZoomTransform>(FIT_TRANSFORM)
  const [stageSize, setStageSize] = createSignal({ width: 960, height: 640 })

  let stageEl: HTMLDivElement | undefined
  let curtainEl: HTMLDivElement | undefined
  let draggingCurtain = false
  let panPointerId: number | null = null
  let panStartClient = { x: 0, y: 0 }
  let panStartOffset = { x: 0, y: 0 }
  let lastCenterDetentSide: -1 | 0 | 1 = 0
  let gestureActive = false
  let lastGestureEndTs = -Infinity
  let pinchBaseScale = 1

  const canCurtain = createMemo(() => props.assets.length === 2)
  const effectiveMode = createMemo<CompareMode>(() => (mode() === 'curtain' && canCurtain() ? 'curtain' : 'split'))
  const focusedAsset = createMemo(
    () => props.assets[Math.min(focusedIndex(), Math.max(0, props.assets.length - 1))] ?? null,
  )

  const paneBounds = createMemo(() => {
    const stage = stageSize()
    const count = Math.max(1, props.assets.length)
    const cols = effectiveMode() === 'curtain' ? 1 : count === 2 ? 2 : count <= 4 ? 2 : 2
    const rows = effectiveMode() === 'curtain' ? 1 : count <= 2 ? 1 : 2
    return {
      width: Math.max(200, stage.width / cols),
      height: Math.max(200, stage.height / rows),
    }
  })

  const zoomMetrics = createMemo(() => {
    const asset = focusedAsset()
    return computeZoomMetrics(
      asset ? { width: asset.width || 1600, height: asset.height || 1200 } : null,
      paneBounds(),
      null,
    )
  })
  const isZoomed = createMemo(() => isZoomedScale(zoomTransform().scale))

  const toggleZoom = () => {
    if (isZoomed()) {
      setZoomTransform(FIT_TRANSFORM)
      props.onHapticDetent?.('alignment')
      return
    }
    const targetScale = zoomMetrics().toggleScale
    setZoomTransform({ scale: targetScale, x: 0, y: 0 })
  }

  const updateCurtainFromClientX = (clientX: number) => {
    if (!curtainEl) {
      return
    }
    const r = curtainEl.getBoundingClientRect()
    if (r.width <= 0) {
      return
    }
    let pct = Math.max(2, Math.min(98, ((clientX - r.left) / r.width) * 100))
    const side: -1 | 0 | 1 = pct < 49 ? -1 : pct > 51 ? 1 : 0
    if (side === 0 || (lastCenterDetentSide !== 0 && side !== lastCenterDetentSide)) {
      if (lastCenterDetentSide !== 0) {
        props.onHapticDetent?.('alignment')
      }
      if (Math.abs(pct - 50) <= 1.5) {
        pct = 50
      }
    }
    lastCenterDetentSide = side
    setCurtainPct(pct)
  }

  onSettled(() => {
    const cleanups: Array<() => void> = []
    const el = stageEl
    if (el && typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver((entries) => {
        for (const entry of entries) {
          if (entry.contentRect.width > 0 && entry.contentRect.height > 0) {
            setStageSize({ width: entry.contentRect.width, height: entry.contentRect.height })
          }
        }
      })
      obs.observe(el)
      cleanups.push(() => obs.disconnect())
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (isZoomed()) {
          setZoomTransform(FIT_TRANSFORM)
          props.onHapticDetent?.('alignment')
        } else {
          props.onClose()
        }
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return
      }
      if (e.code === 'KeyW' && canCurtain()) {
        e.preventDefault()
        setMode((cur) => (cur === 'curtain' ? 'split' : 'curtain'))
        return
      }
      if (e.code === 'KeyZ') {
        e.preventDefault()
        toggleZoom()
        return
      }
      const asset = focusedAsset()
      if (!asset) {
        return
      }
      if (e.code === 'KeyP') {
        e.preventDefault()
        props.onSetPickStatus(asset.id, asset.pickStatus === 'pick' ? 'none' : 'pick')
      } else if (e.code === 'KeyX') {
        e.preventDefault()
        props.onSetPickStatus(asset.id, asset.pickStatus === 'reject' ? 'none' : 'reject')
      } else if (e.code === 'KeyU') {
        e.preventDefault()
        props.onSetPickStatus(asset.id, 'none')
      } else if (e.key >= '0' && e.key <= '5') {
        e.preventDefault()
        props.onSetRating(asset.id, Number(e.key))
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setFocusedIndex((i) => (i + 1) % props.assets.length)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setFocusedIndex((i) => (i - 1 + props.assets.length) % props.assets.length)
      }
    }

    const handleGestureStart = (e: Event) => {
      e.preventDefault()
      gestureActive = true
      pinchBaseScale = zoomTransform().scale
    }
    const handleGestureChange = (e: Event) => {
      e.preventDefault()
      const ge = e as unknown as { scale: number }
      const nextScale = Math.max(1, Math.min(zoomMetrics().maxScale, pinchBaseScale * ge.scale))
      setZoomTransform(zoomAtAnchor(zoomTransform(), nextScale, { x: 0, y: 0 }, paneBounds(), paneBounds()))
    }
    const handleGestureEnd = (e: Event) => {
      e.preventDefault()
      gestureActive = false
      lastGestureEndTs = performance.now()
    }
    if (el) {
      el.addEventListener('gesturestart', handleGestureStart, { passive: false })
      el.addEventListener('gesturechange', handleGestureChange, { passive: false })
      el.addEventListener('gestureend', handleGestureEnd, { passive: false })
      cleanups.push(() => {
        el.removeEventListener('gesturestart', handleGestureStart)
        el.removeEventListener('gesturechange', handleGestureChange)
        el.removeEventListener('gestureend', handleGestureEnd)
      })
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true })
    cleanups.push(() => window.removeEventListener('keydown', handleKeyDown, { capture: true }))

    return () => {
      for (const cleanup of cleanups) {
        cleanup()
      }
    }
  })

  const gridTemplateColumns = () =>
    props.assets.length <= 2 ? 'repeat(2, minmax(0, 1fr))' : 'repeat(2, minmax(0, 1fr))'
  const gridTemplateRows = () => (props.assets.length <= 2 ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))')

  const handleStageWheel = (e: WheelEvent) => {
    e.preventDefault()
    if (e.ctrlKey) {
      if (gestureActive || performance.now() - lastGestureEndTs < 80) {
        return
      }
      const cur = zoomTransform()
      const factor = Math.exp(-normalizeWheelDelta(e.deltaY, e.deltaMode, 720) * 0.004)
      const nextScale = Math.max(1, Math.min(zoomMetrics().maxScale, cur.scale * factor))
      const anchor: Point = { x: 0, y: 0 }
      const next = zoomAtAnchor(cur, nextScale <= 1.02 ? 1 : nextScale, anchor, paneBounds(), paneBounds())
      if (isZoomedScale(cur.scale) && !isZoomedScale(next.scale)) {
        props.onHapticDetent?.('alignment')
      }
      setZoomTransform(next)
      return
    }
    if (!isZoomed()) {
      return
    }
    const cur = zoomTransform()
    const dx = normalizeWheelDelta(e.deltaX, e.deltaMode, paneBounds().width)
    const dy = normalizeWheelDelta(e.deltaY, e.deltaMode, paneBounds().height)
    const clamped = clampPanOffset(cur.x - dx, cur.y - dy, cur.scale, paneBounds(), paneBounds())
    setZoomTransform({ scale: cur.scale, x: clamped.x, y: clamped.y })
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={m().lightbox.compareTitle(props.assets.length)}
      data-compare-view="true"
      class={overlayClass}
    >
      <header
        data-window-focused={props.windowFocused === false ? 'false' : 'true'}
        style={{ '--wails-draggable': 'drag' }}
        class={topBarClass}
      >
        <div class={css({ display: 'flex', alignItems: 'center', gap: '2.5', minW: '0' })}>
          <Show when={props.showTrafficLightInset}>
            <div class={css({ w: 'trafficLights', h: 'controlSm', flexShrink: 0 })} />
          </Show>
          <span class={css({ textStyle: 'control', color: 'fg.default' })}>
            {m().lightbox.compareTitle(props.assets.length)}
          </span>
          <Show when={focusedAsset()}>
            {(asset) => (
              <span class={css({ textStyle: 'mono', color: 'fg.secondary' })}>
                {middleTruncate(asset().filename, 30)}
              </span>
            )}
          </Show>
        </div>

        <div
          style={{ '--wails-draggable': 'no-drag' }}
          class={css({ display: 'flex', alignItems: 'center', gap: '1.5' })}
        >
          <Show when={canCurtain()}>
            <Button
              variant={effectiveMode() === 'split' ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={effectiveMode() === 'split' ? 'true' : 'false'}
              onClick={() => setMode('split')}
            >
              <Columns2 size={13} />
              <span>{m().lightbox.sideBySide}</span>
            </Button>
            <Button
              variant={effectiveMode() === 'curtain' ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={effectiveMode() === 'curtain' ? 'true' : 'false'}
              onClick={() => setMode('curtain')}
            >
              <SplitSquareHorizontal size={13} />
              <span>{m().lightbox.curtain} (W)</span>
            </Button>
          </Show>

          <Button variant="ghost" size="sm" onClick={toggleZoom}>
            <Show when={!isZoomed()} fallback={<Minimize2 size={13} />}>
              <Maximize2 size={13} />
            </Show>
            <span class={css({ textStyle: 'mono', minW: 'zoomReadout', textAlign: 'right' })}>
              {formatZoomLabel(zoomTransform().scale, zoomMetrics(), locale())}
            </span>
          </Button>

          <Button variant="ghost" size="iconSm" aria-label={m().lightbox.closeCompare} onClick={() => props.onClose()}>
            <X size={15} />
          </Button>
        </div>
      </header>

      <Show
        when={effectiveMode() === 'curtain' && props.assets.length === 2}
        fallback={
          <div
            ref={(el) => {
              stageEl = el
            }}
            class={splitStageClass}
            style={{
              'grid-template-columns': gridTemplateColumns(),
              'grid-template-rows': gridTemplateRows(),
            }}
            onWheel={handleStageWheel}
            onPointerDown={(e) => {
              if (!isZoomed() || e.button !== 0 || (e.target instanceof HTMLElement && e.target.closest('button'))) {
                return
              }
              panPointerId = e.pointerId
              panStartClient = { x: e.clientX, y: e.clientY }
              panStartOffset = { x: zoomTransform().x, y: zoomTransform().y }
              e.currentTarget.setPointerCapture?.(e.pointerId)
            }}
            onPointerMove={(e) => {
              if (panPointerId !== e.pointerId || !isZoomed()) {
                return
              }
              const cur = zoomTransform()
              const clamped = clampPanOffset(
                panStartOffset.x + (e.clientX - panStartClient.x),
                panStartOffset.y + (e.clientY - panStartClient.y),
                cur.scale,
                paneBounds(),
                paneBounds(),
              )
              setZoomTransform({ scale: cur.scale, x: clamped.x, y: clamped.y })
            }}
            onPointerUp={(e) => {
              if (panPointerId === e.pointerId) {
                panPointerId = null
              }
            }}
            onPointerCancel={() => {
              panPointerId = null
            }}
          >
            <For each={props.assets}>
              {(asset, index) => (
                <div
                  data-compare-pane={index()}
                  data-focused={focusedIndex() === index() ? 'true' : 'false'}
                  class={paneCardClass}
                  onClick={() => setFocusedIndex(index())}
                  onDblClick={toggleZoom}
                >
                  <ComparePaneImage asset={asset} thumbEpoch={props.thumbEpoch} transform={zoomTransform()} />
                  <div class={paneFooterClass} onClick={(e) => e.stopPropagation()}>
                    <span
                      class={css({
                        textStyle: 'meta',
                        color: 'fg.default',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        minW: '0',
                      })}
                    >
                      {middleTruncate(asset.filename, 28)}
                    </span>
                    <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '1', flexShrink: 0 })}>
                      <StarRating
                        value={asset.rating}
                        onChange={(r) => props.onSetRating(asset.id, r)}
                        label={m().common.rating}
                      />
                      <Button
                        variant="ghost"
                        size="iconXs"
                        aria-label={m().batch.pick}
                        data-active={asset.pickStatus === 'pick' ? 'true' : 'false'}
                        onClick={() => props.onSetPickStatus(asset.id, asset.pickStatus === 'pick' ? 'none' : 'pick')}
                      >
                        <Flag size={12} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="iconXs"
                        aria-label={m().batch.reject}
                        data-active={asset.pickStatus === 'reject' ? 'true' : 'false'}
                        onClick={() =>
                          props.onSetPickStatus(asset.id, asset.pickStatus === 'reject' ? 'none' : 'reject')
                        }
                      >
                        <Ban size={12} />
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </For>
          </div>
        }
      >
        <div
          ref={(el) => {
            curtainEl = el
            stageEl = el
          }}
          class={curtainStageClass}
          onWheel={handleStageWheel}
          onPointerMove={(e) => {
            if (draggingCurtain) {
              updateCurtainFromClientX(e.clientX)
            }
          }}
          onPointerUp={() => {
            draggingCurtain = false
          }}
          onPointerCancel={() => {
            draggingCurtain = false
          }}
        >
          <ComparePaneImage
            asset={props.assets[1]}
            thumbEpoch={props.thumbEpoch}
            transform={zoomTransform()}
            absoluteFill
          />
          <ComparePaneImage
            asset={props.assets[0]}
            thumbEpoch={props.thumbEpoch}
            transform={zoomTransform()}
            clipRightPct={100 - curtainPct()}
            absoluteFill
          />

          <div class={curtainDividerClass} style={{ left: `${curtainPct()}%` }} aria-hidden="true" />
          <button
            type="button"
            role="slider"
            aria-label={m().lightbox.curtainSliderAria}
            aria-valuemin={2}
            aria-valuemax={98}
            aria-valuenow={Math.round(curtainPct())}
            class={curtainHandleBtnClass}
            style={{ left: `${curtainPct()}%` }}
            onPointerDown={(e) => {
              e.preventDefault()
              draggingCurtain = true
              e.currentTarget.setPointerCapture?.(e.pointerId)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault()
                setCurtainPct((p) => Math.max(2, p - 4))
              } else if (e.key === 'ArrowRight') {
                e.preventDefault()
                setCurtainPct((p) => Math.min(98, p + 4))
              }
            }}
          >
            <MoveHorizontal size={14} />
          </button>
        </div>
      </Show>
    </div>
  )
}
