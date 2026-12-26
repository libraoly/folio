import { createHotkey, HotkeysProvider, useAppHotkeys, useHotkeysContext } from '@tanstack/solid-hotkeys'
import { createEffect, createMemo, createSignal, Loading, onSettled, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { folioAppHotkeys } from '@/features/commands'
import { buildThumbUrl, releaseThumbBitmaps } from '@/lib/thumb-cache'
import { decodeThumbHashDataURL } from '@/lib/thumbhash'
import { InspectorPanel, type TextMetadataPatch } from '@/features/inspector'
import { prefersReducedMotion } from '@/lib/media'
import type {
  AssetDTO,
  AssetDetailDTO,
  BatchAssetTagsResultDTO,
  CollectionDTO,
  ExifOverridePatchDTO,
  ExportProgressDTO,
  HapticPattern,
  SelectionCollectionStateDTO,
  SelectionTagStateDTO,
  TagDTO,
} from '@/platform/bindings'
import { useAppLocale, useMessages } from '@/stores'
import { Filmstrip } from './filmstrip'
import { createLightboxFlipController } from './lightbox-flip'
import { LightboxStage } from './lightbox-stage'
import { LightboxTopBar } from './lightbox-top-bar'
import {
  applyPanRubberband,
  applyPinchRubberband,
  clampPanOffset,
  computeNextStepScale,
  computeWheelZoomFactor,
  computeZoomMetrics,
  createZoomAnimator,
  FIT_SNAP_EPSILON,
  FIT_TRANSFORM,
  formatZoomLabel,
  isZoomedScale,
  normalizeWheelDelta,
  PAN_MOMENTUM_DURATION_MS,
  projectMomentumOffset,
  resolveSettledScale,
  zoomAtAnchor,
  type Point,
  type ZoomTransform,
} from './lightbox-zoom'
import { collectNeighborPreviewUrls, getSharedPreviewCache } from '@/lib/preview-cache'

type PreviewLoadState = 'instant' | 'pending' | 'fallback' | 'fading' | 'failed'

const FALLBACK_SOFTEN_DELAY_MS = 80
const LOADING_RING_DELAY_MS = 180
const PREVIEW_FADE_SETTLE_MS = 160
const NEIGHBOR_PREDECODE_DELAY_MS = 80
const ZOOM_HUD_HIDE_MS = 900

export interface LightboxViewProps {
  assets: readonly AssetDTO[]
  activeAssetId: number
  thumbEpoch: number
  chromeHidden: boolean
  inspectorOpen: boolean
  compactInspector: boolean
  showTrafficLightInset?: boolean
  windowFocused?: boolean
  exportProgress?: ExportProgressDTO | null
  detail: AssetDetailDTO | null
  detailLoading: boolean
  allTags?: readonly TagDTO[]
  allCollections?: readonly CollectionDTO[]
  targetCollectionId?: number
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
  onSelectCollection?: (collectionId: number) => void
  onGetSelectionCollections?: (assetIds: readonly number[]) => Promise<SelectionCollectionStateDTO[]>
  onAddAssetsToCollection?: (collectionId: number, assetIds: readonly number[]) => Promise<unknown>
  onRemoveAssetsFromCollection?: (collectionId: number, assetIds: readonly number[]) => Promise<unknown>
  onCreateCollection?: (
    title: string,
    assetIds: readonly number[],
    setAsTarget: boolean,
  ) => Promise<CollectionDTO | null>
  onSetTargetCollection?: (collectionId: number) => void
  onRelocateMissing?: (assetIds: readonly number[]) => void
  onPurgeMissing?: (assetIds: readonly number[]) => void
  onRevealInFileManager?: (assetId: number) => void
  onCopyPath?: (assetId: number) => void
  onUpdateTextMetadata: (assetId: number, patch: TextMetadataPatch) => Promise<boolean | void>
  onUpdateExifOverride: (assetId: number, patch: ExifOverridePatchDTO) => Promise<boolean | void>
  onExport?: () => void
  onHapticDetent?: (pattern: HapticPattern) => void
  consumeSpaceHeldClose?: () => boolean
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

function LightboxHotkeys(props: {
  onPrev: () => void
  onNext: () => void
  onClose: () => void
  onEscape: () => void
  onToggleChrome: () => void
  onToggleZoom: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
}) {
  const ctx = useHotkeysContext()
  const appHotkeys = ctx?.appHotkeysStore ? useAppHotkeys() : null
  const getDef = <K extends keyof typeof folioAppHotkeys>(id: K) =>
    appHotkeys ? appHotkeys()[id] : folioAppHotkeys[id]

  createHotkey(
    () => getDef('lightbox.prev'),
    () => props.onPrev(),
  )
  createHotkey(
    () => getDef('lightbox.next'),
    () => props.onNext(),
  )
  createHotkey(
    () => getDef('lightbox.close'),
    (e) => {
      if (e.repeat) {
        return
      }
      props.onClose()
    },
  )
  createHotkey(
    () => getDef('lightbox.escape'),
    (e) => {
      if (e.repeat) {
        return
      }
      props.onEscape()
    },
  )
  createHotkey(
    () => getDef('lightbox.toggleChrome'),
    () => props.onToggleChrome(),
  )
  createHotkey(
    () => getDef('lightbox.toggleZoom'),
    () => props.onToggleZoom(),
  )
  createHotkey(
    () => getDef('lightbox.zoomIn'),
    () => props.onZoomIn(),
  )
  createHotkey(
    () => getDef('lightbox.zoomOut'),
    () => props.onZoomOut(),
  )
  createHotkey(
    () => getDef('lightbox.zoomReset'),
    () => props.onZoomReset(),
  )

  return null
}

export function LightboxView(props: LightboxViewProps) {
  const parentHotkeys = useHotkeysContext()
  const locale = useAppLocale()
  const m = useMessages()
  let rootEl: HTMLDivElement | undefined
  let stageEl: HTMLDivElement | undefined
  let frameEl: HTMLDivElement | undefined
  let previewImgEl: HTMLImageElement | undefined
  let openFlipHandled = false
  let openFlipActive = false
  let pendingNeighborPredecode = false
  let activeDragPan: ZoomTransform | null = null

  const applyFrameTransform = (t: ZoomTransform) => {
    if (!frameEl) {
      return
    }
    frameEl.style.transform =
      t.scale !== 1 || t.x !== 0 || t.y !== 0 ? `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.scale})` : ''
  }
  let softenTimer: number | null = null
  let ringTimer: number | null = null
  let fadeSettleTimer: number | null = null
  let predecodeTimer: number | null = null
  let zoomHudTimer: number | null = null
  let pinchBaseScale = 1
  let disposed = false

  const previewCache = getSharedPreviewCache()
  const zoomAnimator = createZoomAnimator()
  const [stageSize, setStageSize] = createSignal(
    { width: 0, height: 0 },
    { equals: (a, b) => a.width === b.width && a.height === b.height },
  )
  const [zoomTransform, setZoomTransform] = createSignal<ZoomTransform>(FIT_TRANSFORM)
  const [zoomTarget, setZoomTarget] = createSignal<ZoomTransform>(FIT_TRANSFORM)
  const [naturalSize, setNaturalSize] = createSignal<{ w: number; h: number } | null>(null)
  const [isPanning, setIsPanning] = createSignal(false)
  const [chromeInstant, setChromeInstant] = createSignal(false)
  const [showLoadingRing, setShowLoadingRing] = createSignal(false)
  const [showZoomHud, setShowZoomHud] = createSignal(false)
  const [inspectorLatched, setInspectorLatched] = createSignal(
    untrack(() => props.inspectorOpen && !props.chromeHidden),
  )
  createEffect(
    () => props.inspectorOpen && !props.chromeHidden,
    (isOpen) => {
      if (isOpen) {
        setInspectorLatched(true)
      }
    },
  )

  onSettled(() => {
    releaseThumbBitmaps()
  })

  const clearZoomHudTimer = () => {
    if (zoomHudTimer !== null) {
      window.clearTimeout(zoomHudTimer)
      zoomHudTimer = null
    }
  }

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
    (hidden) => {
      if (!hidden) {
        clearZoomHudTimer()
        setShowZoomHud(false)
      }
      setChromeInstant(true)
      const rafId = window.requestAnimationFrame(() => setChromeInstant(false))
      return () => window.cancelAnimationFrame(rafId)
    },
    { defer: true },
  )

  const indexById = createMemo(() => {
    const map = new Map<number, number>()
    const list = props.assets
    for (let i = 0; i < list.length; i += 1) {
      map.set(list[i].id, i)
    }
    return map
  })
  const activeIndex = createMemo(() => indexById().get(props.activeAssetId) ?? -1)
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

  const resolveInitialPreviewState = (url: string, status: string): PreviewLoadState => {
    if (url && status === 'online' && previewCache.isDecoded(url)) {
      return 'instant'
    }
    return 'pending'
  }

  const [previewState, setPreviewState] = createSignal<PreviewLoadState>(
    untrack(() => resolveInitialPreviewState(previewUrl(), activeAsset()?.status ?? 'missing')),
  )

  const thumbhashDataUrl = createMemo(() => {
    if (previewState() === 'instant') {
      return null
    }
    const asset = activeAsset()
    return asset ? decodeThumbHashDataURL(asset.thumbhash) : null
  })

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

  const canZoom = createMemo(() => Boolean(activeAsset() && activeAsset()?.status === 'online' && !previewFailed()))
  const zoomMetrics = createMemo(() => computeZoomMetrics(activeAsset(), fittedDimensions(), naturalSize()))
  const isZoomed = createMemo(() => isZoomedScale(zoomTarget().scale) || isZoomedScale(zoomTransform().scale))
  const zoomLabel = createMemo(() => formatZoomLabel(zoomTarget().scale, zoomMetrics(), locale()))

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

  const flip = createLightboxFlipController({
    getRootEl: () => rootEl,
    getFrameEl: () => frameEl,
    getActiveAsset: activeAsset,
    getPanOffset: () => ({ x: zoomTransform().x, y: zoomTransform().y }),
    getZoomScale: () => zoomTransform().scale,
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

  const cancelOpenFlipForInteraction = () => {
    if (!openFlipActive) {
      return
    }
    flip.cancelActiveFlip()
    openFlipActive = false
    if (pendingNeighborPredecode) {
      pendingNeighborPredecode = false
      scheduleNeighborPredecode(0)
    }
  }

  const flashZoomHud = () => {
    clearZoomHudTimer()
    if (!props.chromeHidden) {
      setShowZoomHud(false)
      return
    }
    setShowZoomHud(true)
    zoomHudTimer = window.setTimeout(() => {
      zoomHudTimer = null
      setShowZoomHud(false)
    }, ZOOM_HUD_HIDE_MS)
  }

  const interruptMotionForGesture = () => {
    zoomAnimator.cancel()
    cancelOpenFlipForInteraction()
    if (activeDragPan) {
      const committed = activeDragPan
      activeDragPan = null
      setZoomTransform(committed)
      setZoomTarget(committed)
      return
    }
    setZoomTarget(untrack(zoomTransform))
  }

  const animateZoomTo = (target: ZoomTransform) => {
    cancelOpenFlipForInteraction()
    const wasZoomed = isZoomedScale(untrack(zoomTransform).scale)
    setZoomTarget(target)
    flashZoomHud()
    zoomAnimator.animate(untrack(zoomTransform), target, setZoomTransform)
    if (wasZoomed && !isZoomedScale(target.scale)) {
      props.onHapticDetent?.('alignment')
    }
  }

  const applyImmediateZoom = (next: ZoomTransform) => {
    const scaleChanged = Math.abs(next.scale - untrack(zoomTransform).scale) > 1e-4
    setZoomTransform(next)
    setZoomTarget(next)
    if (scaleChanged) {
      flashZoomHud()
    }
  }

  const handlePinchStart = () => {
    interruptMotionForGesture()
    pinchBaseScale = untrack(zoomTransform).scale
  }

  const handlePinchMove = (gestureScale: number, anchor: Point) => {
    if (!Number.isFinite(gestureScale) || gestureScale <= 0) {
      return
    }
    const rawScale = pinchBaseScale * gestureScale
    const nextScale = applyPinchRubberband(rawScale, zoomMetrics().maxScale)
    const next = zoomAtAnchor(untrack(zoomTransform), nextScale, anchor, fittedDimensions(), stageSize())
    applyImmediateZoom(next)
  }

  const handlePinchEnd = () => {
    const cur = untrack(zoomTransform)
    const settledScale = resolveSettledScale(cur.scale, zoomMetrics().maxScale)
    if (settledScale === 1 && cur.scale !== 1) {
      animateZoomTo(FIT_TRANSFORM)
      return
    }
    if (settledScale !== cur.scale) {
      const settledPan = clampPanOffset(cur.x, cur.y, settledScale, fittedDimensions(), stageSize())
      animateZoomTo({ scale: settledScale, x: settledPan.x, y: settledPan.y })
      return
    }
    setZoomTarget(cur)
  }

  const handleWheelZoom = (deltaY: number, deltaMode: number, anchor: Point) => {
    interruptMotionForGesture()
    const cur = untrack(zoomTransform)
    const metrics = zoomMetrics()
    const factor = computeWheelZoomFactor(deltaY, deltaMode, stageSize().height || 720)
    const rawNext = Math.max(1, Math.min(metrics.maxScale, cur.scale * factor))
    const nextScale = deltaY > 0 && rawNext <= 1 + FIT_SNAP_EPSILON ? 1 : rawNext
    const next = zoomAtAnchor(cur, nextScale, anchor, fittedDimensions(), stageSize())
    applyImmediateZoom(next)
  }

  const handleWheelPan = (deltaX: number, deltaY: number, deltaMode: number) => {
    interruptMotionForGesture()
    const cur = untrack(zoomTransform)
    if (!isZoomedScale(cur.scale)) {
      return
    }
    const stage = stageSize()
    const dx = normalizeWheelDelta(deltaX, deltaMode, stage.width || 900)
    const dy = normalizeWheelDelta(deltaY, deltaMode, stage.height || 720)
    const clamped = clampPanOffset(cur.x - dx, cur.y - dy, cur.scale, fittedDimensions(), stage)
    applyImmediateZoom({ scale: cur.scale, x: clamped.x, y: clamped.y })
  }

  const handlePointerPanStart = () => {
    interruptMotionForGesture()
    setIsPanning(true)
    const cur = untrack(zoomTransform)
    activeDragPan = { ...cur }
    return { x: cur.x, y: cur.y }
  }

  const handlePointerPanMove = (startOffset: { x: number; y: number }, dx: number, dy: number) => {
    const cur = activeDragPan ?? untrack(zoomTransform)
    if (!isZoomedScale(cur.scale)) {
      return
    }
    const rubber = applyPanRubberband(
      startOffset.x + dx,
      startOffset.y + dy,
      cur.scale,
      fittedDimensions(),
      stageSize(),
    )
    activeDragPan = { scale: cur.scale, x: rubber.x, y: rubber.y }
    applyFrameTransform(activeDragPan)
  }

  const handlePointerPanEnd = (vx = 0, vy = 0) => {
    setIsPanning(false)
    const cur = activeDragPan ?? untrack(zoomTransform)
    activeDragPan = null
    if (!isZoomedScale(cur.scale)) {
      return
    }
    setZoomTransform(cur)
    setZoomTarget(cur)

    const fitted = fittedDimensions()
    const stage = stageSize()
    const hasVelocity = Math.hypot(vx, vy) > 0.12
    const projected = hasVelocity ? projectMomentumOffset(cur.x, cur.y, vx, vy) : { x: cur.x, y: cur.y }
    const targetPan = clampPanOffset(projected.x, projected.y, cur.scale, fitted, stage)
    if (Math.hypot(targetPan.x - cur.x, targetPan.y - cur.y) > 0.5) {
      const target = { scale: cur.scale, x: targetPan.x, y: targetPan.y }
      setZoomTarget(target)
      zoomAnimator.animate(cur, target, setZoomTransform, undefined, PAN_MOMENTUM_DURATION_MS)
    }
  }

  const toggleZoom = (anchor?: Point) => {
    if (!canZoom()) {
      return
    }
    if (isZoomed()) {
      animateZoomTo(FIT_TRANSFORM)
      return
    }
    const target = zoomAtAnchor(
      FIT_TRANSFORM,
      zoomMetrics().toggleScale,
      anchor ?? { x: 0, y: 0 },
      fittedDimensions(),
      stageSize(),
    )
    animateZoomTo(target)
  }

  const stepZoom = (direction: -1 | 1) => {
    if (!canZoom()) {
      return
    }
    const base = untrack(zoomTarget)
    const nextScale = computeNextStepScale(base.scale, direction, zoomMetrics())
    const target = zoomAtAnchor(base, nextScale, { x: 0, y: 0 }, fittedDimensions(), stageSize())
    animateZoomTo(target)
  }

  const resetZoom = () => {
    if (isZoomed()) {
      animateZoomTo(FIT_TRANSFORM)
    }
  }

  const requestClose = () => {
    activeDragPan = null
    zoomAnimator.cancel()
    flip.requestClose()
  }

  createEffect(
    () => ({ fitted: fittedDimensions(), stage: stageSize(), maxScale: zoomMetrics().maxScale }),
    ({ fitted, stage, maxScale }) => {
      if (zoomAnimator.isAnimating()) {
        return
      }
      const cur = untrack(zoomTransform)
      const nextScale = Math.min(maxScale, cur.scale)
      const nextPan = clampPanOffset(cur.x, cur.y, nextScale, fitted, stage)
      if (nextScale !== cur.scale || nextPan.x !== cur.x || nextPan.y !== cur.y) {
        const clamped = { scale: nextScale, x: nextPan.x, y: nextPan.y }
        setZoomTransform(clamped)
        setZoomTarget(clamped)
      }
    },
    { defer: true },
  )

  const commitPreviewDecoded = (src: string, img: HTMLImageElement) => {
    if (disposed || previewUrl() !== src) {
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
    if (disposed || previewUrl() !== src) {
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
    if (disposed || previewUrl() !== src) {
      return
    }
    if (untrack(previewState) === 'instant' || typeof img.decode !== 'function') {
      commitPreviewDecoded(src, img)
      return
    }
    void img.decode().then(
      () => commitPreviewDecoded(src, img),
      () => {
        if (disposed || previewUrl() !== src) {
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
    clearZoomHudTimer()
    zoomAnimator.cancel()
    pendingNeighborPredecode = false
    if (prev !== undefined) {
      openFlipHandled = true
      openFlipActive = false
      flip.cancelActiveFlip()
    }
    activeDragPan = null
    setIsPanning(false)
    setShowZoomHud(false)
    setZoomTransform(FIT_TRANSFORM)
    setZoomTarget(FIT_TRANSFORM)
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

    const preventNativePinch = (e: Event) => {
      e.preventDefault()
    }
    const preventNativeCtrlWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault()
      }
    }

    const handleSpaceKeyUp = (e: KeyboardEvent) => {
      if (e.repeat) {
        return
      }
      if ((e.code === 'Space' || e.key === ' ') && props.consumeSpaceHeldClose?.()) {
        e.preventDefault()
        requestClose()
      }
    }

    const root = rootEl
    root?.addEventListener('gesturestart', preventNativePinch, { passive: false })
    root?.addEventListener('gesturechange', preventNativePinch, { passive: false })
    root?.addEventListener('gestureend', preventNativePinch, { passive: false })
    root?.addEventListener('wheel', preventNativeCtrlWheel, { passive: false })
    window.addEventListener('keyup', handleSpaceKeyUp)
    return () => {
      disposed = true
      window.removeEventListener('keyup', handleSpaceKeyUp)
      root?.removeEventListener('gesturestart', preventNativePinch)
      root?.removeEventListener('gesturechange', preventNativePinch)
      root?.removeEventListener('gestureend', preventNativePinch)
      root?.removeEventListener('wheel', preventNativeCtrlWheel)
      observer?.disconnect()
      clearPreviewTimers()
      clearZoomHudTimer()
      zoomAnimator.cancel()
      openFlipActive = false
      pendingNeighborPredecode = false
      flip.cancelActiveFlip()
      previewCache.setPredecodeTargets([])
      previewCache.releasePinned()
    }
  })

  const handleEscape = () => {
    if (props.compactInspector && props.inspectorOpen) {
      props.onCloseInspector()
      return
    }
    if (isZoomed()) {
      resetZoom()
      return
    }
    requestClose()
  }

  const hasParentHotkeys = Boolean(parentHotkeys)

  return (
    <HotkeysProvider
      appHotkeys={hasParentHotkeys ? undefined : folioAppHotkeys}
      scope="lightbox"
      exclusive={{ allow: ['global', 'photo'] }}
      defaultOptions={{
        hotkey: {
          target: typeof window !== 'undefined' ? window : undefined,
          ignoreDefaultPrevented: true,
        },
      }}
    >
      <LightboxHotkeys
        onPrev={stepPrev}
        onNext={stepNext}
        onClose={requestClose}
        onEscape={handleEscape}
        onToggleChrome={() => props.onToggleChrome()}
        onToggleZoom={() => toggleZoom()}
        onZoomIn={() => stepZoom(1)}
        onZoomOut={() => stepZoom(-1)}
        onZoomReset={resetZoom}
      />
      <div
        ref={(el) => {
          rootEl = el
        }}
        role="dialog"
        data-lightbox="true"
        data-lightbox-active-asset-id={props.activeAssetId}
        aria-modal="true"
        aria-label={activeAsset()?.filename ?? m().lightbox.fallbackAria}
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
                  isZoomed={isZoomed()}
                  zoomLabel={zoomLabel()}
                  canZoom={canZoom()}
                  showTrafficLightInset={props.showTrafficLightInset}
                  windowFocused={props.windowFocused}
                  exportProgress={props.exportProgress}
                  onSetRating={props.onSetRating}
                  onSetPickStatus={props.onSetPickStatus}
                  onToggleZoom={() => toggleZoom()}
                  onToggleChrome={props.onToggleChrome}
                  onToggleInspector={props.onToggleInspector}
                  onExport={props.onExport}
                />

                <LightboxStage
                  asset={asset()}
                  thumbUrl={thumbUrl()}
                  previewUrl={previewUrl()}
                  thumbhashDataUrl={thumbhashDataUrl()}
                  fittedDimensions={fittedDimensions()}
                  canZoom={canZoom()}
                  isZoomed={isZoomed()}
                  zoomScale={zoomTransform().scale}
                  panOffset={{ x: zoomTransform().x, y: zoomTransform().y }}
                  zoomLabel={zoomLabel()}
                  showZoomHud={showZoomHud()}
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
                  onPinchStart={handlePinchStart}
                  onPinchMove={handlePinchMove}
                  onPinchEnd={handlePinchEnd}
                  onWheelZoom={handleWheelZoom}
                  onWheelPan={handleWheelPan}
                  onPointerPanStart={handlePointerPanStart}
                  onPointerPanMove={handlePointerPanMove}
                  onPointerPanEnd={handlePointerPanEnd}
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

        <Show when={inspectorLatched()}>
          <Loading fallback={null}>
            <InspectorPanel
              open={props.inspectorOpen && !props.chromeHidden}
              compact={props.compactInspector}
              instant={chromeInstant()}
              mode="lightbox"
              asset={activeAsset()}
              detail={props.detail}
              detailLoading={props.detailLoading}
              allTags={props.allTags}
              allCollections={props.allCollections}
              targetCollectionId={props.targetCollectionId}
              onLoadDetail={props.onLoadDetail}
              onClose={props.onCloseInspector}
              onSetRating={props.onSetRating}
              onSetPickStatus={props.onSetPickStatus}
              onGetSelectionTags={props.onGetSelectionTags}
              onBatchUpdateTags={props.onBatchUpdateTags}
              onSelectCollection={props.onSelectCollection}
              onGetSelectionCollections={props.onGetSelectionCollections}
              onAddAssetsToCollection={props.onAddAssetsToCollection}
              onRemoveAssetsFromCollection={props.onRemoveAssetsFromCollection}
              onCreateCollection={props.onCreateCollection}
              onSetTargetCollection={props.onSetTargetCollection}
              onRelocateMissing={props.onRelocateMissing}
              onPurgeMissing={props.onPurgeMissing}
              onRevealInFileManager={props.onRevealInFileManager}
              onCopyPath={props.onCopyPath}
              onUpdateTextMetadata={props.onUpdateTextMetadata}
              onUpdateExifOverride={props.onUpdateExifOverride}
            />
          </Loading>
        </Show>
      </div>
    </HotkeysProvider>
  )
}
