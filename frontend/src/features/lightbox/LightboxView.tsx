import {
  ArrowLeft,
  Ban,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Flag,
  FolderX,
  Maximize2,
  Minimize2,
  PanelRight,
} from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, onCleanup, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { abortImageLoad, buildThumbUrl } from '@/features/grid/thumbCache'
import { decodeThumbHashDataURL } from '@/features/grid/thumbhash'
import { InspectorPanel, type TextMetadataPatch } from '@/features/inspector'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO, AssetDetailDTO, ExifOverridePatchDTO } from '@/platform/bindings'
import { Badge, Button, ProgressRing, StarRating } from '@/ui'
import { Filmstrip } from './Filmstrip'
import { collectNeighborPreviewUrls, createPreviewCache } from './previewCache'

export interface LightboxViewProps {
  assets: readonly AssetDTO[]
  activeAssetId: number
  thumbEpoch: number
  chromeHidden: boolean
  inspectorOpen: boolean
  compactInspector: boolean
  showTrafficLightInset?: boolean
  detail: AssetDetailDTO | null
  detailLoading: boolean
  getGridTileRect?: (uuid: string) => DOMRect | null
  ensureGridAssetVisible?: (assetId: number) => void
  onSelectAsset: (assetId: number) => void
  onClose: () => void
  onToggleChrome: () => void
  onToggleInspector: () => void
  onCloseInspector: () => void
  onLoadDetail: (assetId: number) => void
  onSetRating: (assetId: number, rating: number) => void
  onSetPickStatus: (assetId: number, pickStatus: 'none' | 'pick' | 'reject') => void
  onUpdateTextMetadata: (assetId: number, patch: TextMetadataPatch) => Promise<boolean | void>
  onUpdateExifOverride: (assetId: number, patch: ExifOverridePatchDTO) => Promise<boolean | void>
}

const overlayClass = css({
  position: 'fixed',
  inset: '0',
  zIndex: 'modal',
  bg: 'bg.canvas',
  color: 'fg.default',
  display: 'flex',
  flexDirection: 'row',
  overflow: 'hidden',
})

const mainColumnClass = css({
  flex: '1',
  minW: '0',
  minH: '0',
  display: 'flex',
  flexDirection: 'column',
  position: 'relative',
})

const topBarClass = css({
  h: 'topbarLightbox',
  flexShrink: 0,
  px: '3',
  bg: 'bg.surface',
  borderBottom: 'hairline',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  "&[data-hidden='true']": {
    display: 'none',
  },
})

const trafficLightsSpacerClass = css({
  w: 'trafficLights',
  h: 'controlSm',
  flexShrink: 0,
})

const topLeftClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2.5',
  minW: '0',
  flex: '1',
})

const filenameClass = css({
  textStyle: 'control',
  color: 'fg.default',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const counterClass = css({
  textStyle: 'mono',
  color: 'fg.secondary',
  flexShrink: 0,
})

const topRightClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  flexShrink: 0,
})

const triageQuickGroupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  pr: '1',
  borderRight: 'hairline',
})

const flagPillBtnClass = css({
  h: 'controlSm',
  w: 'controlSm',
  borderRadius: 'control',
  border: 'none',
  bg: 'transparent',
  color: 'fg.secondary',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  transitionProperty: 'background-color, color',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.fill',
    color: 'fg.default',
  },
  "&[data-tone='pick'][data-active='true']": {
    bg: 'status.pickSoft',
    color: 'status.pick',
  },
  "&[data-tone='reject'][data-active='true']": {
    bg: 'status.rejectSoft',
    color: 'status.reject',
  },
})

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
  w: 'full',
  h: 'full',
  objectFit: 'contain',
  display: 'block',
  userSelect: 'none',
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

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  if (target.isContentEditable) {
    return true
  }
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function LightboxView(props: LightboxViewProps) {
  let rootEl: HTMLDivElement | undefined
  let stageEl: HTMLDivElement | undefined
  let frameEl: HTMLDivElement | undefined
  let activeFlipAnim: Animation | null = null
  let isClosing = false

  const previewCache = createPreviewCache()
  const [stageSize, setStageSize] = createSignal({ width: 0, height: 0 })
  const [previewLoaded, setPreviewLoaded] = createSignal(false)
  const [previewFailed, setPreviewFailed] = createSignal(false)
  const [showLoadingRing, setShowLoadingRing] = createSignal(false)
  const [zoomMode, setZoomMode] = createSignal<'fit' | 'actual'>('fit')
  const [naturalSize, setNaturalSize] = createSignal<{ w: number; h: number } | null>(null)
  const [panOffset, setPanOffset] = createSignal({ x: 0, y: 0 })
  const [isPanning, setIsPanning] = createSignal(false)
  const [chromeInstant, setChromeInstant] = createSignal(false)

  createEffect(
    () => props.chromeHidden,
    () => {
      setChromeInstant(true)
      const rafId = window.requestAnimationFrame(() => setChromeInstant(false))
      return () => window.cancelAnimationFrame(rafId)
    },
    { defer: true },
  )

  let panPointerId: number | null = null
  let panStartClient = { x: 0, y: 0 }
  let panStartOffset = { x: 0, y: 0 }

  const activeIndex = createMemo(() => props.assets.findIndex((a) => a.id === props.activeAssetId))
  const activeAsset = createMemo<AssetDTO | null>(() => {
    const idx = activeIndex()
    return idx >= 0 ? props.assets[idx] : null
  })

  const thumbUrl = createMemo(() => {
    const asset = activeAsset()
    if (!asset || asset.status !== 'online' || !asset.thumbUrl) {
      return ''
    }
    return buildThumbUrl(asset.thumbUrl, props.thumbEpoch)
  })

  const previewUrl = createMemo(() => {
    const asset = activeAsset()
    if (!asset || asset.status !== 'online' || !asset.previewUrl) {
      return ''
    }
    return buildThumbUrl(asset.previewUrl, props.thumbEpoch)
  })

  const thumbhashDataUrl = createMemo(() => {
    const asset = activeAsset()
    return asset ? decodeThumbHashDataURL(asset.thumbhash) : null
  })

  const fittedDimensions = createMemo(() => {
    const asset = activeAsset()
    const stage = stageSize()
    if (!asset || stage.width <= 0 || stage.height <= 0) {
      return null
    }
    const maxW = Math.max(120, stage.width - 32)
    const maxH = Math.max(120, stage.height - 32)
    const intrinsicW = naturalSize()?.w ?? (asset.width > 0 ? asset.width : maxW)
    const intrinsicH = naturalSize()?.h ?? (asset.height > 0 ? asset.height : maxH)
    const scale = Math.min(maxW / intrinsicW, maxH / intrinsicH, 1)
    return {
      width: Math.max(1, Math.round(intrinsicW * scale)),
      height: Math.max(1, Math.round(intrinsicH * scale)),
    }
  })

  const zoomScale = createMemo(() => {
    if (zoomMode() !== 'actual') {
      return 1
    }
    const asset = activeAsset()
    const fitted = fittedDimensions()
    if (!asset || !fitted) {
      return 2
    }
    const fullW = asset.width > 0 ? asset.width : naturalSize()?.w || fitted.width * 2
    const ratio = fullW / Math.max(1, fitted.width)
    return ratio > 1.15 ? ratio : 2
  })

  const canStepPrev = () => activeIndex() > 0
  const canStepNext = () => {
    const idx = activeIndex()
    return idx >= 0 && idx < props.assets.length - 1
  }

  const stepPrev = () => {
    const idx = activeIndex()
    if (idx > 0) {
      props.onSelectAsset(props.assets[idx - 1].id)
    }
  }

  const stepNext = () => {
    const idx = activeIndex()
    if (idx >= 0 && idx < props.assets.length - 1) {
      props.onSelectAsset(props.assets[idx + 1].id)
    }
  }

  const clampPan = (x: number, y: number) => {
    const fitted = fittedDimensions()
    const stage = stageSize()
    const scale = zoomScale()
    if (!fitted || stage.width <= 0 || stage.height <= 0 || scale <= 1) {
      return { x: 0, y: 0 }
    }
    const maxX = Math.max(0, (fitted.width * scale - stage.width) / 2)
    const maxY = Math.max(0, (fitted.height * scale - stage.height) / 2)
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    }
  }

  const toggleZoom = () => {
    if (zoomMode() === 'fit') {
      setPanOffset({ x: 0, y: 0 })
      setZoomMode('actual')
    } else {
      setZoomMode('fit')
      setPanOffset({ x: 0, y: 0 })
    }
  }

  const finishClose = () => {
    activeFlipAnim?.cancel()
    activeFlipAnim = null
    props.onClose()
  }

  const requestClose = () => {
    if (isClosing) {
      return
    }
    isClosing = true
    activeFlipAnim?.cancel()
    activeFlipAnim = null

    const asset = activeAsset()
    if (asset) {
      props.ensureGridAssetVisible?.(asset.id)
    }

    const destRect = asset ? (props.getGridTileRect?.(asset.uuid) ?? null) : null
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

    const closeAnim = frameEl.animate(
      [
        { transform: `translate3d(${panOffset().x}px, ${panOffset().y}px, 0) scale(${zoomScale()})` },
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

  createEffect(
    () => ({ id: activeAsset()?.id ?? null, url: previewUrl(), status: activeAsset()?.status ?? 'missing' }),
    (next) => {
      if (activeFlipAnim) {
        activeFlipAnim.cancel()
        activeFlipAnim = null
      }
      setPreviewFailed(false)
      setZoomMode('fit')
      setPanOffset({ x: 0, y: 0 })
      setNaturalSize(null)
      setShowLoadingRing(false)

      if (!next.url || next.status !== 'online') {
        setPreviewLoaded(false)
        return
      }

      const cached = previewCache.isDecoded(next.url)
      setPreviewLoaded(cached)

      const ringTimer = cached
        ? null
        : window.setTimeout(() => {
            setShowLoadingRing(true)
          }, 180)

      const predecodeTimer = cached
        ? window.setTimeout(() => {
            previewCache.setPredecodeTargets(collectNeighborPreviewUrls(props.assets, activeIndex(), props.thumbEpoch))
          }, 80)
        : null

      return () => {
        if (ringTimer !== null) {
          window.clearTimeout(ringTimer)
        }
        if (predecodeTimer !== null) {
          window.clearTimeout(predecodeTimer)
        }
      }
    },
  )

  onSettled(() => {
    const syncStage = () => {
      if (stageEl && stageEl.clientWidth > 0 && stageEl.clientHeight > 0) {
        setStageSize({ width: stageEl.clientWidth, height: stageEl.clientHeight })
      }
    }
    syncStage()

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncStage()
          })
        : null
    if (stageEl) {
      observer?.observe(stageEl)
    }

    const initialAsset = activeAsset()
    const sourceRect = initialAsset ? (props.getGridTileRect?.(initialAsset.uuid) ?? null) : null
    if (
      initialAsset &&
      sourceRect &&
      sourceRect.width > 0 &&
      frameEl &&
      !prefersReducedMotion() &&
      typeof frameEl.animate === 'function'
    ) {
      const destRect = frameEl.getBoundingClientRect()
      if (destRect.width > 0 && destRect.height > 0) {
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
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) {
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        requestClose()
        return
      }
      if (isEditableElement(e.target)) {
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return
      }
      if (e.key === 'Tab') {
        e.preventDefault()
        props.onToggleChrome()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        stepPrev()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        stepNext()
      } else if (e.code === 'KeyZ') {
        e.preventDefault()
        toggleZoom()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      observer?.disconnect()
      activeFlipAnim?.cancel()
      activeFlipAnim = null
      previewCache.clear()
    }
  })

  return (
    <div
      ref={(el) => {
        rootEl = el
      }}
      role="dialog"
      data-lightbox="true"
      aria-modal="true"
      aria-label={activeAsset()?.filename ?? 'Lightbox'}
      class={overlayClass}
    >
      <div class={mainColumnClass}>
        <Show when={activeAsset()}>
          {(asset) => (
            <>
              <header
                class={topBarClass}
                data-hidden={props.chromeHidden ? 'true' : 'false'}
                inert={props.chromeHidden}
              >
                <div class={topLeftClass}>
                  <Show when={props.showTrafficLightInset}>
                    <div data-traffic-lights-spacer="true" class={trafficLightsSpacerClass} />
                  </Show>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label="Back to grid"
                    title="Back to grid (Esc)"
                    onClick={requestClose}
                  >
                    <ArrowLeft size={14} />
                    <span>Back</span>
                  </Button>

                  <span class={filenameClass} title={asset().filename}>
                    {middleTruncate(asset().filename, 36)}
                  </span>

                  <span class={counterClass}>
                    {activeIndex() + 1} / {props.assets.length}
                  </span>

                  <Show when={asset().width > 0 && asset().height > 0}>
                    <span class={counterClass}>
                      {asset().width} × {asset().height}
                    </span>
                  </Show>

                  <Badge tone="neutral" pad="sm">
                    2560px sRGB
                  </Badge>
                </div>

                <div class={topRightClass}>
                  <div class={triageQuickGroupClass}>
                    <StarRating
                      value={asset().rating}
                      onChange={(rating) => props.onSetRating(asset().id, rating)}
                      label="Lightbox rating"
                    />
                    <button
                      type="button"
                      class={flagPillBtnClass}
                      data-tone="pick"
                      data-active={asset().pickStatus === 'pick' ? 'true' : 'false'}
                      aria-label="Pick photo"
                      aria-pressed={asset().pickStatus === 'pick' ? 'true' : 'false'}
                      title="Pick (P)"
                      onClick={() => props.onSetPickStatus(asset().id, asset().pickStatus === 'pick' ? 'none' : 'pick')}
                    >
                      <Flag size={13} />
                    </button>
                    <button
                      type="button"
                      class={flagPillBtnClass}
                      data-tone="reject"
                      data-active={asset().pickStatus === 'reject' ? 'true' : 'false'}
                      aria-label="Reject photo"
                      aria-pressed={asset().pickStatus === 'reject' ? 'true' : 'false'}
                      title="Reject (X)"
                      onClick={() =>
                        props.onSetPickStatus(asset().id, asset().pickStatus === 'reject' ? 'none' : 'reject')
                      }
                    >
                      <Ban size={13} />
                    </button>
                  </div>

                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={zoomMode() === 'fit' ? 'Zoom to 100%' : 'Zoom to fit'}
                    aria-pressed={zoomMode() === 'actual' ? 'true' : 'false'}
                    title="Zoom Fit / 100% (Z)"
                    onClick={toggleZoom}
                  >
                    <Show when={zoomMode() === 'fit'} fallback={<Minimize2 size={13} />}>
                      <Maximize2 size={13} />
                    </Show>
                    <span>{zoomMode() === 'fit' ? 'Fit' : '100%'}</span>
                  </Button>

                  <Button
                    variant="ghost"
                    size="iconSm"
                    aria-label="Toggle chrome"
                    aria-pressed={!props.chromeHidden ? 'true' : 'false'}
                    title="Hide chrome (Tab)"
                    onClick={() => props.onToggleChrome()}
                  >
                    <Show when={props.chromeHidden} fallback={<EyeOff size={14} />}>
                      <Eye size={14} />
                    </Show>
                  </Button>

                  <Button
                    variant="ghost"
                    size="iconSm"
                    aria-label="Toggle inspector"
                    aria-pressed={props.inspectorOpen ? 'true' : 'false'}
                    title="Toggle inspector (I)"
                    onClick={() => props.onToggleInspector()}
                  >
                    <PanelRight size={14} />
                  </Button>
                </div>
              </header>

              <div
                ref={(el) => {
                  stageEl = el
                }}
                class={stageClass}
                onDblClick={(e) => {
                  if (e.target instanceof HTMLElement && e.target.closest('button')) {
                    return
                  }
                  toggleZoom()
                }}
              >
                <Show
                  when={asset().status === 'online' && !previewFailed()}
                  fallback={
                    <div class={missingStageCardClass}>
                      <FolderX size={28} />
                      <span class={missingTitleClass}>Original file unavailable</span>
                      <span class={missingHintClass}>{middleTruncate(asset().filename, 40)}</span>
                    </div>
                  }
                >
                  <div
                    ref={(el) => {
                      frameEl = el
                    }}
                    class={frameBoxClass}
                    data-zoomable={zoomMode() === 'fit' ? 'true' : 'false'}
                    data-zoomed={zoomMode() === 'actual' ? 'true' : 'false'}
                    data-panning={isPanning() ? 'true' : 'false'}
                    style={{
                      width: fittedDimensions() ? `${fittedDimensions()!.width}px` : '100%',
                      height: fittedDimensions() ? `${fittedDimensions()!.height}px` : '100%',
                      'background-image': thumbhashDataUrl() ? `url("${thumbhashDataUrl()}")` : undefined,
                      'background-size': 'cover',
                      'background-position': 'center',
                      transform:
                        zoomMode() === 'actual'
                          ? `translate3d(${panOffset().x}px, ${panOffset().y}px, 0) scale(${zoomScale()})`
                          : undefined,
                    }}
                    onPointerDown={(e) => {
                      if (zoomMode() !== 'actual' || e.button !== 0) {
                        return
                      }
                      panPointerId = e.pointerId
                      panStartClient = { x: e.clientX, y: e.clientY }
                      panStartOffset = panOffset()
                      setIsPanning(true)
                      e.currentTarget.setPointerCapture?.(e.pointerId)
                    }}
                    onPointerMove={(e) => {
                      if (panPointerId !== e.pointerId || zoomMode() !== 'actual') {
                        return
                      }
                      const next = clampPan(
                        panStartOffset.x + (e.clientX - panStartClient.x),
                        panStartOffset.y + (e.clientY - panStartClient.y),
                      )
                      setPanOffset(next)
                    }}
                    onPointerUp={(e) => {
                      if (panPointerId === e.pointerId) {
                        panPointerId = null
                        setIsPanning(false)
                      }
                    }}
                    onPointerCancel={(e) => {
                      if (panPointerId === e.pointerId) {
                        panPointerId = null
                        setIsPanning(false)
                      }
                    }}
                  >
                    <Show when={!previewLoaded() && thumbUrl()}>
                      {(src) => (
                        <img
                          src={src()}
                          alt=""
                          aria-hidden="true"
                          data-lightbox-fallback="true"
                          class={fallbackLayerImgClass}
                          draggable={false}
                        />
                      )}
                    </Show>

                    <For each={previewUrl() ? [previewUrl()] : []}>
                      {(src) => {
                        let previewImgEl: HTMLImageElement | undefined
                        onCleanup(() => abortImageLoad(previewImgEl))
                        return (
                          <img
                            ref={(el) => {
                              previewImgEl = el
                            }}
                            src={src}
                            alt={asset().filename}
                            data-lightbox-preview="true"
                            class={stageImageClass}
                            draggable={false}
                            decoding="async"
                            onLoad={(e) => {
                              if (previewUrl() !== src) {
                                return
                              }
                              const img = e.currentTarget
                              if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                                setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight })
                              }
                              previewCache.markDecoded(src)
                              setPreviewLoaded(true)
                              setShowLoadingRing(false)
                              previewCache.setPredecodeTargets(
                                collectNeighborPreviewUrls(props.assets, activeIndex(), props.thumbEpoch),
                              )
                            }}
                            onError={() => {
                              if (previewUrl() !== src) {
                                return
                              }
                              setShowLoadingRing(false)
                              if (!thumbUrl()) {
                                setPreviewFailed(true)
                              }
                            }}
                          />
                        )
                      }}
                    </For>
                  </div>

                  <Show when={!previewLoaded() && showLoadingRing()}>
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
                  data-hidden={props.chromeHidden || zoomMode() === 'actual' ? 'true' : 'false'}
                  disabled={!canStepPrev()}
                  aria-label="Previous photo"
                  class={navArrowBtnClass}
                  onClick={stepPrev}
                >
                  <ChevronLeft size={18} />
                </button>

                <button
                  type="button"
                  data-stage-nav="next"
                  data-side="next"
                  data-hidden={props.chromeHidden || zoomMode() === 'actual' ? 'true' : 'false'}
                  disabled={!canStepNext()}
                  aria-label="Next photo"
                  class={navArrowBtnClass}
                  onClick={stepNext}
                >
                  <ChevronRight size={18} />
                </button>
              </div>

              <Filmstrip
                assets={props.assets}
                activeAssetId={asset().id}
                thumbEpoch={props.thumbEpoch}
                hidden={props.chromeHidden}
                onSelectAsset={props.onSelectAsset}
              />
            </>
          )}
        </Show>
      </div>

      <InspectorPanel
        open={props.inspectorOpen && !props.chromeHidden}
        compact={props.compactInspector}
        instant={chromeInstant()}
        mode="lightbox"
        asset={activeAsset()}
        detail={props.detail}
        detailLoading={props.detailLoading}
        onLoadDetail={props.onLoadDetail}
        onClose={props.onCloseInspector}
        onSetRating={props.onSetRating}
        onSetPickStatus={props.onSetPickStatus}
        onUpdateTextMetadata={props.onUpdateTextMetadata}
        onUpdateExifOverride={props.onUpdateExifOverride}
      />
    </div>
  )
}
