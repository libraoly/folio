import { ChevronLeft, ChevronRight, FolderX } from '@lucide/solid'
import { createEffect, For, onCleanup, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { releaseImageElement } from '@/lib/thumb-cache'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'
import { ProgressRing } from '@/ui'
import type { Point } from './lightbox-zoom'
import { normalizeWheelDelta } from './lightbox-zoom'

interface WebKitGestureEvent extends UIEvent {
  readonly scale: number
  readonly rotation: number
  readonly clientX: number
  readonly clientY: number
}

export interface LightboxStageProps {
  asset: AssetDTO
  thumbUrl: string
  previewUrl: string
  thumbhashDataUrl: string | null
  fittedDimensions: { width: number; height: number } | null
  canZoom: boolean
  isZoomed: boolean
  zoomScale: number
  panOffset: { x: number; y: number }
  zoomLabel: string
  showZoomHud: boolean
  isPanning: boolean
  previewLoaded: boolean
  previewInstant: boolean
  previewFailed: boolean
  showFallback: boolean
  fallbackBlurred: boolean
  fallbackFadingOut: boolean
  fadePreview: boolean
  showLoadingRing: boolean
  chromeHidden: boolean
  canStepPrev: boolean
  canStepNext: boolean
  onPinchStart: (anchorFromCenter: Point) => void
  onPinchMove: (gestureScale: number, anchorFromCenter: Point) => void
  onPinchEnd: () => void
  onWheelZoom: (deltaY: number, deltaMode: number, anchorFromCenter: Point) => void
  onWheelPan: (deltaX: number, deltaY: number, deltaMode: number) => void
  onPointerPanStart: () => { x: number; y: number }
  onPointerPanMove: (startOffset: { x: number; y: number }, dx: number, dy: number) => void
  onPointerPanEnd: (vx?: number, vy?: number) => void
  onStageEl: (el: HTMLDivElement | undefined) => void
  onFrameEl: (el: HTMLDivElement | undefined) => void
  onPreviewImgEl?: (el: HTMLImageElement | undefined, cleared?: HTMLImageElement) => void
  onToggleZoom: (anchorFromCenter?: Point) => void
  onStepPrev: () => void
  onStepNext: () => void
  onPreviewLoad: (src: string, img: HTMLImageElement) => void
  onPreviewError: (src: string) => void
}

const stageClass = css({
  flex: '1',
  minH: '0',
  minW: '0',
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  p: '4',
  overflow: 'hidden',
  userSelect: 'none',
  touchAction: 'none',
  "&[data-zoomed='true']": {
    cursor: 'grab',
  },
  "&[data-panning='true']": {
    cursor: 'grabbing',
  },
  '&:hover [data-stage-nav]': {
    opacity: 1,
  },
  '&:focus-within [data-stage-nav]': {
    opacity: 1,
  },
})

const frameBoxClass = css({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  borderRadius: 'photo',
  overflow: 'hidden',
  transformOrigin: 'center center',
  "&[data-zoomable='true']": {
    cursor: 'zoom-in',
  },
  "&[data-zoomed='true']": {
    cursor: 'grab',
  },
  "&[data-panning='true']": {
    cursor: 'grabbing',
  },
})

const stageImageClass = css({
  position: 'absolute',
  inset: '0',
  w: 'full',
  h: 'full',
  objectFit: 'contain',
  display: 'block',
  userSelect: 'none',
  pointerEvents: 'none',
  opacity: 0,
  transitionProperty: 'opacity',
  transitionDuration: 'instant',
  transitionTimingFunction: 'out',
  "&[data-fade='true']": {
    transitionDuration: 'popover',
  },
  "&[data-loaded='true']": {
    opacity: 1,
  },
  _motionReduce: {
    transitionDuration: 'instant',
  },
})

const fallbackLayerImgClass = css({
  position: 'absolute',
  inset: '0',
  w: 'full',
  h: 'full',
  objectFit: 'contain',
  display: 'block',
  userSelect: 'none',
  pointerEvents: 'none',
  opacity: 1,
  transitionProperty: 'opacity',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  "&[data-fading-out='true']": {
    opacity: 0,
  },
  _motionReduce: {
    transitionDuration: 'instant',
  },
})

const loadingBadgeClass = css({
  position: 'absolute',
  bottom: '4',
  right: '4',
  px: '2.5',
  py: '1.5',
  borderRadius: 'panel',
  bg: 'bg.float',
  border: 'hairline',
  boxShadow: 'float',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  textStyle: 'mono',
  color: 'fg.secondary',
  pointerEvents: 'none',
})

const zoomHudPillClass = css({
  position: 'absolute',
  top: '4',
  right: '4',
  px: '2.5',
  py: '1.5',
  borderRadius: 'panel',
  bg: 'bg.float',
  border: 'hairline',
  boxShadow: 'float',
  textStyle: 'mono',
  color: 'fg.secondary',
  pointerEvents: 'none',
})

const navArrowBtnClass = css({
  position: 'absolute',
  top: '0',
  bottom: '0',
  my: 'auto',
  zIndex: 'sticky',
  w: 'libTrigger',
  h: 'libTrigger',
  borderRadius: 'full',
  bg: 'bg.float',
  border: 'hairline',
  boxShadow: 'float',
  color: 'fg.default',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  opacity: 0,
  transitionProperty: 'opacity, background-color, transform',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  "&[data-side='prev']": {
    left: '4',
  },
  "&[data-side='next']": {
    right: '4',
  },
  "&[data-hidden='true']": {
    display: 'none',
  },
  _hover: {
    bg: 'bg.raised',
  },
  _active: {
    transform: 'scale(0.95)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    opacity: 1,
  },
  _motionReduce: {
    transitionDuration: 'instant',
    _active: {
      transform: 'none',
    },
  },
  _disabled: {
    opacity: 0,
    pointerEvents: 'none',
  },
})

const missingStageCardClass = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '2.5',
  p: '6',
  borderRadius: 'panel',
  bg: 'bg.surface',
  border: 'hairline',
  color: 'fg.secondary',
  textAlign: 'center',
  maxW: 'modalSm',
})

const missingTitleClass = css({
  textStyle: 'control',
  color: 'fg.default',
})

const missingHintClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
})

export function LightboxStage(props: LightboxStageProps) {
  const m = useMessages()
  let stageEl: HTMLDivElement | undefined
  let panPointerId: number | null = null
  let panStartClient = { x: 0, y: 0 }
  let panStartOffset = { x: 0, y: 0 }
  let lastPanSample = { x: 0, y: 0, ts: 0 }
  let panVelocity = { vx: 0, vy: 0 }
  let lastPointerClient: Point | null = null
  let gestureActive = false
  let lastGestureEndTs = -Infinity
  let swipeAccumX = 0
  let lastSwipeWheelTs = -Infinity
  let swipeCooldownUntil = -Infinity

  const anchorFromClient = (clientX?: number, clientY?: number): Point => {
    if (!stageEl) {
      return { x: 0, y: 0 }
    }
    const rect = stageEl.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      return { x: 0, y: 0 }
    }
    const hasCoords =
      typeof clientX === 'number' &&
      typeof clientY === 'number' &&
      Number.isFinite(clientX) &&
      Number.isFinite(clientY) &&
      (clientX !== 0 || clientY !== 0)
    const cx = hasCoords ? clientX : (lastPointerClient?.x ?? rect.left + rect.width / 2)
    const cy = hasCoords ? clientY : (lastPointerClient?.y ?? rect.top + rect.height / 2)
    return {
      x: cx - (rect.left + rect.width / 2),
      y: cy - (rect.top + rect.height / 2),
    }
  }

  const finishPointerPan = (e: PointerEvent & { currentTarget: HTMLDivElement }) => {
    if (panPointerId !== e.pointerId) {
      return
    }
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
    }
    panPointerId = null
    const fresh = performance.now() - lastPanSample.ts <= 80
    props.onPointerPanEnd(fresh ? panVelocity.vx : 0, fresh ? panVelocity.vy : 0)
  }

  createEffect(
    () => props.isZoomed,
    (zoomed) => {
      if (!zoomed && panPointerId !== null) {
        panPointerId = null
        props.onPointerPanEnd()
      }
    },
  )

  createEffect(
    () => props.asset.id,
    () => {
      panPointerId = null
      gestureActive = false
    },
  )

  onSettled(() => {
    const el = stageEl
    if (!el) {
      return
    }

    const handleGestureStart = (e: Event) => {
      e.preventDefault()
      if (!props.canZoom) {
        return
      }
      const ge = e as WebKitGestureEvent
      gestureActive = true
      props.onPinchStart(anchorFromClient(ge.clientX, ge.clientY))
    }

    const handleGestureChange = (e: Event) => {
      e.preventDefault()
      if (!props.canZoom) {
        return
      }
      const ge = e as WebKitGestureEvent
      const anchor = anchorFromClient(ge.clientX, ge.clientY)
      if (!gestureActive) {
        gestureActive = true
        props.onPinchStart(anchor)
      }
      props.onPinchMove(ge.scale, anchor)
    }

    const handleGestureEnd = (e: Event) => {
      e.preventDefault()
      if (!gestureActive) {
        return
      }
      gestureActive = false
      lastGestureEndTs = performance.now()
      props.onPinchEnd()
    }

    const handleWindowBlur = () => {
      if (gestureActive) {
        gestureActive = false
        lastGestureEndTs = performance.now()
        props.onPinchEnd()
      }
      if (panPointerId !== null) {
        panPointerId = null
        props.onPointerPanEnd()
      }
    }

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault()
      if (e.ctrlKey) {
        if (!props.canZoom) {
          return
        }
        // WebKit dispatches both gesture* and ctrlKey+wheel for trackpad pinches; ignore the duplicate stream.
        if (gestureActive || performance.now() - lastGestureEndTs < 80) {
          return
        }
        props.onWheelZoom(e.deltaY, e.deltaMode, anchorFromClient(e.clientX, e.clientY))
        return
      }
      if (props.isZoomed) {
        if (props.canZoom) {
          props.onWheelPan(e.deltaX, e.deltaY, e.deltaMode)
        }
        return
      }
      if (!stageEl) {
        return
      }
      const dx = normalizeWheelDelta(e.deltaX, e.deltaMode, stageEl.clientWidth || 900)
      const dy = normalizeWheelDelta(e.deltaY, e.deltaMode, stageEl.clientHeight || 720)
      if (Math.abs(dx) > Math.abs(dy) * 1.3 && Math.abs(dx) > 0) {
        const now = performance.now()
        if (now - lastSwipeWheelTs > 220) {
          swipeAccumX = 0
        }
        lastSwipeWheelTs = now
        swipeAccumX += dx
        if (now >= swipeCooldownUntil && Math.abs(swipeAccumX) >= 48) {
          if (swipeAccumX > 0 && props.canStepNext) {
            props.onStepNext()
          } else if (swipeAccumX < 0 && props.canStepPrev) {
            props.onStepPrev()
          }
          swipeAccumX = 0
          swipeCooldownUntil = now + 380
        }
      }
    }

    el.addEventListener('gesturestart', handleGestureStart, { passive: false })
    el.addEventListener('gesturechange', handleGestureChange, { passive: false })
    el.addEventListener('gestureend', handleGestureEnd, { passive: false })
    el.addEventListener('wheel', handleWheel, { passive: false })
    window.addEventListener('blur', handleWindowBlur)

    return () => {
      el.removeEventListener('gesturestart', handleGestureStart)
      el.removeEventListener('gesturechange', handleGestureChange)
      el.removeEventListener('gestureend', handleGestureEnd)
      el.removeEventListener('wheel', handleWheel)
      window.removeEventListener('blur', handleWindowBlur)
    }
  })

  return (
    <div
      ref={(el) => {
        stageEl = el
        props.onStageEl(el)
      }}
      class={stageClass}
      data-zoomed={props.isZoomed ? 'true' : 'false'}
      data-panning={props.isPanning ? 'true' : 'false'}
      onDragStart={(e) => e.preventDefault()}
      onDblClick={(e) => {
        if (!props.canZoom || (e.target instanceof HTMLElement && e.target.closest('button'))) {
          return
        }
        props.onToggleZoom(anchorFromClient(e.clientX, e.clientY))
      }}
      onPointerDown={(e) => {
        lastPointerClient = { x: e.clientX, y: e.clientY }
        if (
          !props.canZoom ||
          !props.isZoomed ||
          e.button !== 0 ||
          (e.target instanceof HTMLElement && e.target.closest('button'))
        ) {
          return
        }
        panPointerId = e.pointerId
        panStartClient = { x: e.clientX, y: e.clientY }
        lastPanSample = { x: e.clientX, y: e.clientY, ts: performance.now() }
        panVelocity = { vx: 0, vy: 0 }
        panStartOffset = props.onPointerPanStart()
        e.currentTarget.setPointerCapture?.(e.pointerId)
      }}
      onPointerMove={(e) => {
        lastPointerClient = { x: e.clientX, y: e.clientY }
        if (panPointerId !== e.pointerId || !props.isZoomed) {
          return
        }
        const now = performance.now()
        const dt = now - lastPanSample.ts
        if (dt > 0 && dt < 120) {
          const vx = (e.clientX - lastPanSample.x) / dt
          const vy = (e.clientY - lastPanSample.y) / dt
          panVelocity = {
            vx: panVelocity.vx * 0.35 + vx * 0.65,
            vy: panVelocity.vy * 0.35 + vy * 0.65,
          }
        }
        lastPanSample = { x: e.clientX, y: e.clientY, ts: now }
        props.onPointerPanMove(panStartOffset, e.clientX - panStartClient.x, e.clientY - panStartClient.y)
      }}
      onPointerUp={finishPointerPan}
      onPointerCancel={finishPointerPan}
      onLostPointerCapture={finishPointerPan}
    >
      <Show
        when={props.asset.status === 'online' && !props.previewFailed}
        fallback={
          <div class={missingStageCardClass}>
            <FolderX size={28} />
            <span class={missingTitleClass}>{m().lightbox.originalUnavailable}</span>
            <span class={missingHintClass}>{middleTruncate(props.asset.filename, 40)}</span>
          </div>
        }
      >
        <div
          ref={(el) => props.onFrameEl(el)}
          class={frameBoxClass}
          data-zoomable={props.canZoom && !props.isZoomed ? 'true' : 'false'}
          data-zoomed={props.isZoomed ? 'true' : 'false'}
          data-panning={props.isPanning ? 'true' : 'false'}
          style={{
            width: props.fittedDimensions ? `${props.fittedDimensions.width}px` : '100%',
            height: props.fittedDimensions ? `${props.fittedDimensions.height}px` : '100%',
            'background-image':
              !props.previewInstant && props.thumbhashDataUrl ? `url("${props.thumbhashDataUrl}")` : undefined,
            'background-size': 'cover',
            'background-position': 'center',
            'will-change': props.isZoomed || props.isPanning ? 'transform' : undefined,
            transform:
              props.zoomScale !== 1 || props.panOffset.x !== 0 || props.panOffset.y !== 0
                ? `translate3d(${props.panOffset.x}px, ${props.panOffset.y}px, 0) scale(${props.zoomScale})`
                : undefined,
          }}
        >
          <Show when={props.showFallback && props.thumbUrl}>
            {(src) => {
              let fallbackImgEl: HTMLImageElement | undefined
              onCleanup(() => {
                releaseImageElement(fallbackImgEl)
                fallbackImgEl = undefined
              })
              return (
                <img
                  ref={(el) => {
                    fallbackImgEl = el
                  }}
                  src={src()}
                  alt=""
                  aria-hidden="true"
                  data-lightbox-fallback="true"
                  data-blurred={props.fallbackBlurred ? 'true' : 'false'}
                  data-fading-out={props.fallbackFadingOut ? 'true' : 'false'}
                  class={fallbackLayerImgClass}
                  draggable="false"
                />
              )
            }}
          </Show>

          <For each={props.previewUrl ? [props.previewUrl] : []}>
            {(src) => {
              let previewImgEl: HTMLImageElement | undefined
              let disposed = false
              onCleanup(() => {
                disposed = true
                const stale = previewImgEl
                previewImgEl = undefined
                releaseImageElement(stale)
                props.onPreviewImgEl?.(undefined, stale)
              })
              return (
                <img
                  ref={(el) => {
                    previewImgEl = el
                    props.onPreviewImgEl?.(el)
                  }}
                  src={src}
                  alt={props.asset.filename}
                  data-lightbox-preview="true"
                  data-loaded={props.previewLoaded ? 'true' : 'false'}
                  data-fade={props.fadePreview ? 'true' : 'false'}
                  class={stageImageClass}
                  draggable="false"
                  decoding={props.previewInstant ? 'sync' : 'async'}
                  onLoad={(e) => {
                    if (!disposed) {
                      props.onPreviewLoad(src, e.currentTarget)
                    }
                  }}
                  onError={() => {
                    if (!disposed) {
                      props.onPreviewError(src)
                    }
                  }}
                />
              )
            }}
          </For>
        </div>

        <Show when={!props.previewLoaded && props.showLoadingRing}>
          <div class={loadingBadgeClass} role="status" aria-live="polite">
            <ProgressRing indeterminate size={14} tone="neutral" aria-hidden="true" />
            <span>{m().lightbox.loadingPreview}</span>
          </div>
        </Show>

        <Show when={props.chromeHidden && props.showZoomHud}>
          <div class={zoomHudPillClass} data-zoom-hud="true" aria-hidden="true">
            {props.zoomLabel}
          </div>
        </Show>
      </Show>

      <button
        type="button"
        data-stage-nav="prev"
        data-side="prev"
        data-hidden={props.chromeHidden || props.isZoomed ? 'true' : 'false'}
        disabled={!props.canStepPrev}
        aria-label={m().lightbox.prevPhotoAria}
        class={navArrowBtnClass}
        onClick={() => props.onStepPrev()}
      >
        <ChevronLeft size={18} />
      </button>

      <button
        type="button"
        data-stage-nav="next"
        data-side="next"
        data-hidden={props.chromeHidden || props.isZoomed ? 'true' : 'false'}
        disabled={!props.canStepNext}
        aria-label={m().lightbox.nextPhotoAria}
        class={navArrowBtnClass}
        onClick={() => props.onStepNext()}
      >
        <ChevronRight size={18} />
      </button>
    </div>
  )
}
