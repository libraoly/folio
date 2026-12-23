import { ChevronLeft, ChevronRight, FolderX } from '@lucide/solid'
import { For, onCleanup, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { abortImageLoad } from '@/features/grid/thumbCache'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO } from '@/platform/bindings'
import { ProgressRing } from '@/ui'

export interface LightboxStageProps {
  asset: AssetDTO
  thumbUrl: string
  previewUrl: string
  thumbhashDataUrl: string | null
  fittedDimensions: { width: number; height: number } | null
  zoomMode: 'fit' | 'actual'
  zoomScale: number
  panOffset: { x: number; y: number }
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
  clampPan: (x: number, y: number) => { x: number; y: number }
  setPanOffset: (offset: { x: number; y: number }) => void
  setIsPanning: (panning: boolean) => void
  onStageEl: (el: HTMLDivElement | undefined) => void
  onFrameEl: (el: HTMLDivElement | undefined) => void
  onPreviewImgEl?: (el: HTMLImageElement | undefined, cleared?: HTMLImageElement) => void
  onToggleZoom: () => void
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
  willChange: 'transform',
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
  filter: 'auto',
  blur: 'none',
  transitionProperty: 'opacity, filter',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  "&[data-blurred='true']": {
    blur: 'icon',
  },
  "&[data-fading-out='true']": {
    opacity: 0,
  },
  _motionReduce: {
    transitionProperty: 'opacity',
    transitionDuration: 'instant',
    "&[data-blurred='true']": {
      blur: 'none',
    },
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
  let panPointerId: number | null = null
  let panStartClient = { x: 0, y: 0 }
  let panStartOffset = { x: 0, y: 0 }

  return (
    <div
      ref={(el) => props.onStageEl(el)}
      class={stageClass}
      onDblClick={(e) => {
        if (e.target instanceof HTMLElement && e.target.closest('button')) {
          return
        }
        props.onToggleZoom()
      }}
    >
      <Show
        when={props.asset.status === 'online' && !props.previewFailed}
        fallback={
          <div class={missingStageCardClass}>
            <FolderX size={28} />
            <span class={missingTitleClass}>Original file unavailable</span>
            <span class={missingHintClass}>{middleTruncate(props.asset.filename, 40)}</span>
          </div>
        }
      >
        <div
          ref={(el) => props.onFrameEl(el)}
          class={frameBoxClass}
          data-zoomable={props.zoomMode === 'fit' ? 'true' : 'false'}
          data-zoomed={props.zoomMode === 'actual' ? 'true' : 'false'}
          data-panning={props.isPanning ? 'true' : 'false'}
          style={{
            width: props.fittedDimensions ? `${props.fittedDimensions.width}px` : '100%',
            height: props.fittedDimensions ? `${props.fittedDimensions.height}px` : '100%',
            'background-image':
              !props.previewInstant && props.thumbhashDataUrl ? `url("${props.thumbhashDataUrl}")` : undefined,
            'background-size': 'cover',
            'background-position': 'center',
            transform:
              props.zoomMode === 'actual'
                ? `translate3d(${props.panOffset.x}px, ${props.panOffset.y}px, 0) scale(${props.zoomScale})`
                : undefined,
          }}
          onPointerDown={(e) => {
            if (props.zoomMode !== 'actual' || e.button !== 0) {
              return
            }
            panPointerId = e.pointerId
            panStartClient = { x: e.clientX, y: e.clientY }
            panStartOffset = props.panOffset
            props.setIsPanning(true)
            e.currentTarget.setPointerCapture?.(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (panPointerId !== e.pointerId || props.zoomMode !== 'actual') {
              return
            }
            const next = props.clampPan(
              panStartOffset.x + (e.clientX - panStartClient.x),
              panStartOffset.y + (e.clientY - panStartClient.y),
            )
            props.setPanOffset(next)
          }}
          onPointerUp={(e) => {
            if (panPointerId === e.pointerId) {
              panPointerId = null
              props.setIsPanning(false)
            }
          }}
          onPointerCancel={(e) => {
            if (panPointerId === e.pointerId) {
              panPointerId = null
              props.setIsPanning(false)
            }
          }}
        >
          <Show when={props.showFallback && props.thumbUrl}>
            {(src) => (
              <img
                src={src()}
                alt=""
                aria-hidden="true"
                data-lightbox-fallback="true"
                data-blurred={props.fallbackBlurred ? 'true' : 'false'}
                data-fading-out={props.fallbackFadingOut ? 'true' : 'false'}
                class={fallbackLayerImgClass}
                draggable={false}
              />
            )}
          </Show>

          <For each={props.previewUrl ? [props.previewUrl] : []}>
            {(src) => {
              let previewImgEl: HTMLImageElement | undefined
              onCleanup(() => {
                const stale = previewImgEl
                previewImgEl = undefined
                abortImageLoad(stale)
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
                  draggable={false}
                  decoding={props.previewInstant ? 'sync' : 'async'}
                  onLoad={(e) => props.onPreviewLoad(src, e.currentTarget)}
                  onError={() => props.onPreviewError(src)}
                />
              )
            }}
          </For>
        </div>

        <Show when={!props.previewLoaded && props.showLoadingRing}>
          <div class={loadingBadgeClass} role="status" aria-live="polite">
            <ProgressRing indeterminate size={14} tone="neutral" aria-hidden="true" />
            <span>Loading 2560px</span>
          </div>
        </Show>
      </Show>

      <button
        type="button"
        data-stage-nav="prev"
        data-side="prev"
        data-hidden={props.chromeHidden || props.zoomMode === 'actual' ? 'true' : 'false'}
        disabled={!props.canStepPrev}
        aria-label="Previous photo"
        class={navArrowBtnClass}
        onClick={() => props.onStepPrev()}
      >
        <ChevronLeft size={18} />
      </button>

      <button
        type="button"
        data-stage-nav="next"
        data-side="next"
        data-hidden={props.chromeHidden || props.zoomMode === 'actual' ? 'true' : 'false'}
        disabled={!props.canStepNext}
        aria-label="Next photo"
        class={navArrowBtnClass}
        onClick={() => props.onStepNext()}
      >
        <ChevronRight size={18} />
      </button>
    </div>
  )
}
