import { createEffect, createMemo, createSignal, onSettled, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { buildThumbUrl } from '@/features/grid/thumbCache'
import { decodeThumbHashDataURL } from '@/features/grid/thumbhash'
import { InspectorPanel, type TextMetadataPatch } from '@/features/inspector'
import { prefersReducedMotion } from '@/lib/media'
import type {
  AssetDTO,
  AssetDetailDTO,
  BatchAssetTagsResultDTO,
  ExifOverridePatchDTO,
  SelectionTagStateDTO,
  TagDTO,
} from '@/platform/bindings'
import { Filmstrip } from './Filmstrip'
import { createLightboxFlipController } from './lightboxFlip'
import { LightboxStage } from './LightboxStage'
import { LightboxTopBar } from './LightboxTopBar'
import { collectNeighborPreviewUrls, getSharedPreviewCache } from './previewCache'

type PreviewLoadState = 'instant' | 'pending' | 'fallback' | 'fading' | 'failed'

const FALLBACK_SOFTEN_DELAY_MS = 80
const LOADING_RING_DELAY_MS = 180
const PREVIEW_FADE_SETTLE_MS = 160
const NEIGHBOR_PREDECODE_DELAY_MS = 80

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
  allTags?: readonly TagDTO[]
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
  onGetSelectionTags?: (assetIds: readonly number[]) => Promise<SelectionTagStateDTO[]>
  onBatchUpdateTags?: (
    assetIds: readonly number[],
    addNames: readonly string[],
    removeTagIds: readonly number[],
  ) => Promise<BatchAssetTagsResultDTO | null>
  onRelocateMissing?: (assetIds: readonly number[]) => void
  onPurgeMissing?: (assetIds: readonly number[]) => void
  onUpdateTextMetadata: (assetId: number, patch: TextMetadataPatch) => Promise<boolean | void>
  onUpdateExifOverride: (assetId: number, patch: ExifOverridePatchDTO) => Promise<boolean | void>
}

const overlayClass = css({
  position: 'fixed',
  inset: '0',
  zIndex: 'lightbox',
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

function hasOverlayAboveLightbox(): boolean {
  return Boolean(
    document.querySelector(
      "[role='dialog']:not([data-lightbox='true']):not([data-closed]), [role='alertdialog']:not([data-closed]), [role='menu']:not([data-closed])",
    ),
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
  let previewImgEl: HTMLImageElement | undefined
  let openFlipHandled = false
  let openFlipActive = false
  let pendingNeighborPredecode = false
  let softenTimer: number | null = null
  let ringTimer: number | null = null
  let fadeSettleTimer: number | null = null
  let predecodeTimer: number | null = null

  const previewCache = getSharedPreviewCache()
  const [stageSize, setStageSize] = createSignal(
    { width: 0, height: 0 },
    { equals: (a, b) => a.width === b.width && a.height === b.height },
  )
  const [zoomMode, setZoomMode] = createSignal<'fit' | 'actual'>('fit')
  const [naturalSize, setNaturalSize] = createSignal<{ w: number; h: number } | null>(null)
  const [panOffset, setPanOffset] = createSignal({ x: 0, y: 0 })
  const [isPanning, setIsPanning] = createSignal(false)
  const [chromeInstant, setChromeInstant] = createSignal(false)
  const [showLoadingRing, setShowLoadingRing] = createSignal(false)

  const clearPreviewTimers = () => {
    if (softenTimer !== null) {
      window.clearTimeout(softenTimer)
      softenTimer = null
    }
    if (ringTimer !== null) {
      window.clearTimeout(ringTimer)
      ringTimer = null
    }
    if (fadeSettleTimer !== null) {
      window.clearTimeout(fadeSettleTimer)
      fadeSettleTimer = null
    }
    if (predecodeTimer !== null) {
      window.clearTimeout(predecodeTimer)
      predecodeTimer = null
    }
  }

  createEffect(
    () => props.chromeHidden,
    () => {
      setChromeInstant(true)
      const rafId = window.requestAnimationFrame(() => setChromeInstant(false))
      return () => window.cancelAnimationFrame(rafId)
    },
    { defer: true },
  )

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

  const resolveInitialPreviewState = (url: string, status: string): PreviewLoadState => {
    if (url && status === 'online' && previewCache.isDecoded(url)) {
      return 'instant'
    }
    return 'pending'
  }

  const [previewState, setPreviewState] = createSignal<PreviewLoadState>(
    untrack(() => resolveInitialPreviewState(previewUrl(), activeAsset()?.status ?? 'missing')),
  )

  const previewLoaded = () => previewState() === 'instant' || previewState() === 'fading'
  const previewInstant = () => previewState() === 'instant'
  const previewFailed = () => previewState() === 'failed'
  const showFallback = () =>
    previewState() === 'pending' || previewState() === 'fallback' || previewState() === 'fading'
  const fallbackBlurred = () => previewState() === 'fallback' || previewState() === 'fading'
  const fallbackFadingOut = () => previewState() === 'fading'
  const fadePreview = () => previewState() === 'fallback' || previewState() === 'fading'

  const fittedDimensions = createMemo(
    () => {
      const asset = activeAsset()
      const stage = stageSize()
      if (!asset || stage.width <= 0 || stage.height <= 0) {
        return null
      }
      const maxW = Math.max(120, stage.width - 32)
      const maxH = Math.max(120, stage.height - 32)
      const nat = naturalSize()
      const hasAssetDims = asset.width > 0 && asset.height > 0
      let intrinsicW = hasAssetDims ? asset.width : (nat?.w ?? maxW)
      let intrinsicH = hasAssetDims ? asset.height : (nat?.h ?? maxH)
      if (hasAssetDims && nat && nat.w > 0 && nat.h > 0) {
        const assetAspect = asset.width / asset.height
        const naturalAspect = nat.w / nat.h
        if (Math.abs(assetAspect - naturalAspect) / naturalAspect > 0.02) {
          intrinsicW = nat.w
          intrinsicH = nat.h
        }
      }
      const scale = Math.min(maxW / intrinsicW, maxH / intrinsicH, 1)
      return {
        width: Math.max(1, Math.round(intrinsicW * scale)),
        height: Math.max(1, Math.round(intrinsicH * scale)),
      }
    },
    {
      equals: (a, b) => a === b || (a !== null && b !== null && a.width === b.width && a.height === b.height),
    },
  )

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
    setPanOffset({ x: 0, y: 0 })
    setZoomMode((mode) => (mode === 'fit' ? 'actual' : 'fit'))
  }

  const flip = createLightboxFlipController({
    getRootEl: () => rootEl,
    getFrameEl: () => frameEl,
    getActiveAsset: activeAsset,
    getPanOffset: panOffset,
    getZoomScale: zoomScale,
    getGridTileRect: (uuid) => props.getGridTileRect?.(uuid) ?? null,
    ensureGridAssetVisible: (id) => props.ensureGridAssetVisible?.(id),
    onClose: () => props.onClose(),
  })

  const scheduleNeighborPredecode = (delayMs: number) => {
    if (predecodeTimer !== null) {
      window.clearTimeout(predecodeTimer)
      predecodeTimer = null
    }
    if (openFlipActive) {
      pendingNeighborPredecode = true
      return
    }
    const run = () => {
      predecodeTimer = null
      if (openFlipActive) {
        pendingNeighborPredecode = true
        return
      }
      previewCache.setPredecodeTargets(collectNeighborPreviewUrls(props.assets, activeIndex(), props.thumbEpoch))
    }
    if (delayMs <= 0) {
      run()
    } else {
      predecodeTimer = window.setTimeout(run, delayMs)
    }
  }

  const commitPreviewDecoded = (src: string, img: HTMLImageElement) => {
    if (previewUrl() !== src) {
      return
    }
    if (softenTimer !== null) {
      window.clearTimeout(softenTimer)
      softenTimer = null
    }
    if (ringTimer !== null) {
      window.clearTimeout(ringTimer)
      ringTimer = null
    }
    if (fadeSettleTimer !== null) {
      window.clearTimeout(fadeSettleTimer)
      fadeSettleTimer = null
    }
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight })
    }
    previewCache.markDecoded(src)
    setShowLoadingRing(false)

    const cur = untrack(previewState)
    const isPng = activeAsset()?.format.toLowerCase() === 'png'
    if (cur === 'fallback' && !isPng && !prefersReducedMotion()) {
      setPreviewState('fading')
      fadeSettleTimer = window.setTimeout(() => {
        fadeSettleTimer = null
        if (untrack(previewState) === 'fading') {
          setPreviewState('instant')
        }
      }, PREVIEW_FADE_SETTLE_MS)
    } else {
      setPreviewState('instant')
    }

    scheduleNeighborPredecode(0)
  }

  const handlePreviewError = (src: string) => {
    if (previewUrl() !== src) {
      return
    }
    if (softenTimer !== null) {
      window.clearTimeout(softenTimer)
      softenTimer = null
    }
    if (ringTimer !== null) {
      window.clearTimeout(ringTimer)
      ringTimer = null
    }
    if (fadeSettleTimer !== null) {
      window.clearTimeout(fadeSettleTimer)
      fadeSettleTimer = null
    }
    setShowLoadingRing(false)
    previewCache.evict(src)
    if (!thumbUrl()) {
      setPreviewState('failed')
    } else {
      setPreviewState('pending')
    }
  }

  const handlePreviewLoad = (src: string, img: HTMLImageElement) => {
    if (previewUrl() !== src) {
      return
    }
    if (untrack(previewState) === 'instant' || typeof img.decode !== 'function') {
      commitPreviewDecoded(src, img)
      return
    }
    void img.decode().then(
      () => commitPreviewDecoded(src, img),
      () => {
        if (previewUrl() !== src) {
          return
        }
        if (img.naturalWidth > 0) {
          commitPreviewDecoded(src, img)
        } else {
          handlePreviewError(src)
        }
      },
    )
  }

  const activePreviewTarget = createMemo(
    () => ({
      id: activeAsset()?.id ?? null,
      url: previewUrl(),
      status: activeAsset()?.status ?? 'missing',
    }),
    { equals: (a, b) => a.id === b.id && a.url === b.url && a.status === b.status },
  )

  createEffect(activePreviewTarget, (next, prev) => {
    clearPreviewTimers()
    pendingNeighborPredecode = false
    if (prev !== undefined) {
      openFlipHandled = true
      openFlipActive = false
      flip.cancelActiveFlip()
    }
    setZoomMode('fit')
    setPanOffset({ x: 0, y: 0 })
    setNaturalSize(null)
    setShowLoadingRing(false)

    if (!next.url || next.status !== 'online') {
      setPreviewState('pending')
      return clearPreviewTimers
    }

    const domReady =
      Boolean(previewImgEl) &&
      previewImgEl?.getAttribute('src') === next.url &&
      Boolean(previewImgEl?.complete) &&
      (previewImgEl?.naturalWidth ?? 0) > 0
    const cached = previewCache.isDecoded(next.url) || domReady
    if (cached) {
      previewCache.markDecoded(next.url)
      setPreviewState('instant')
      scheduleNeighborPredecode(NEIGHBOR_PREDECODE_DELAY_MS)
      return clearPreviewTimers
    }

    setPreviewState('pending')
    softenTimer = window.setTimeout(() => {
      softenTimer = null
      if (untrack(previewState) === 'pending') {
        setPreviewState('fallback')
      }
    }, FALLBACK_SOFTEN_DELAY_MS)

    ringTimer = window.setTimeout(() => {
      ringTimer = null
      setShowLoadingRing(true)
    }, LOADING_RING_DELAY_MS)

    return clearPreviewTimers
  })

  const stageReadyForFlip = createMemo(
    () => stageSize().width > 0 && stageSize().height > 0 && fittedDimensions() !== null,
  )

  createEffect(
    () => stageReadyForFlip(),
    (ready) => {
      if (!ready || openFlipHandled) {
        return
      }
      openFlipHandled = true
      openFlipActive = flip.animateOpen(() => {
        openFlipActive = false
        if (pendingNeighborPredecode) {
          pendingNeighborPredecode = false
          scheduleNeighborPredecode(0)
        }
      })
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

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || hasOverlayAboveLightbox()) {
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        flip.requestClose()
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
      clearPreviewTimers()
      openFlipActive = false
      pendingNeighborPredecode = false
      flip.cancelActiveFlip()
      previewCache.setPredecodeTargets([])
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
              <LightboxTopBar
                asset={asset()}
                activeIndex={activeIndex()}
                totalAssets={props.assets.length}
                chromeHidden={props.chromeHidden}
                inspectorOpen={props.inspectorOpen}
                zoomMode={zoomMode()}
                showTrafficLightInset={props.showTrafficLightInset}
                onRequestClose={flip.requestClose}
                onSetRating={props.onSetRating}
                onSetPickStatus={props.onSetPickStatus}
                onToggleZoom={toggleZoom}
                onToggleChrome={props.onToggleChrome}
                onToggleInspector={props.onToggleInspector}
              />

              <LightboxStage
                asset={asset()}
                thumbUrl={thumbUrl()}
                previewUrl={previewUrl()}
                thumbhashDataUrl={thumbhashDataUrl()}
                fittedDimensions={fittedDimensions()}
                zoomMode={zoomMode()}
                zoomScale={zoomScale()}
                panOffset={panOffset()}
                isPanning={isPanning()}
                previewLoaded={previewLoaded()}
                previewInstant={previewInstant()}
                previewFailed={previewFailed()}
                showFallback={showFallback()}
                fallbackBlurred={fallbackBlurred()}
                fallbackFadingOut={fallbackFadingOut()}
                fadePreview={fadePreview()}
                showLoadingRing={showLoadingRing()}
                chromeHidden={props.chromeHidden}
                canStepPrev={canStepPrev()}
                canStepNext={canStepNext()}
                clampPan={clampPan}
                setPanOffset={setPanOffset}
                setIsPanning={setIsPanning}
                onStageEl={(el) => {
                  stageEl = el
                }}
                onFrameEl={(el) => {
                  frameEl = el
                }}
                onPreviewImgEl={(el, cleared) => {
                  if (el) {
                    previewImgEl = el
                  } else if (!cleared || previewImgEl === cleared) {
                    previewImgEl = undefined
                  }
                }}
                onToggleZoom={toggleZoom}
                onStepPrev={stepPrev}
                onStepNext={stepNext}
                onPreviewLoad={handlePreviewLoad}
                onPreviewError={handlePreviewError}
              />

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
        allTags={props.allTags}
        onLoadDetail={props.onLoadDetail}
        onClose={props.onCloseInspector}
        onSetRating={props.onSetRating}
        onSetPickStatus={props.onSetPickStatus}
        onGetSelectionTags={props.onGetSelectionTags}
        onBatchUpdateTags={props.onBatchUpdateTags}
        onRelocateMissing={props.onRelocateMissing}
        onPurgeMissing={props.onPurgeMissing}
        onUpdateTextMetadata={props.onUpdateTextMetadata}
        onUpdateExifOverride={props.onUpdateExifOverride}
      />
    </div>
  )
}
