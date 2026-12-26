import { getMessages, type AppLocale } from '@/lib/i18n'
import { prefersReducedMotion } from '@/lib/media'

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

export interface ZoomTransform {
  scale: number
  x: number
  y: number
}

export interface ZoomMetrics {
  actualScale: number
  toggleScale: number
  maxScale: number
  fitPercent: number | null
}

export const MIN_ZOOM_SCALE = 1
export const FIT_SNAP_EPSILON = 0.015
export const SMALL_IMAGE_TOGGLE_RATIO_THRESHOLD = 1.15
export const SMALL_IMAGE_TOGGLE_SCALE = 2
export const MIN_MAX_ZOOM_SCALE = 6
export const MAX_ZOOM_SCALE_CAP = 16
export const PINCH_WHEEL_SENSITIVITY = 0.01
export const MAX_WHEEL_ZOOM_DELTA = 32
export const KEYBOARD_ZOOM_STEP = 1.35
export const ZOOM_ANIMATION_DURATION_MS = 200
export const PAN_MOMENTUM_DURATION_MS = 180
export const PAN_RUBBERBAND_MAX_PX = 84
export const RUBBERBAND_UNDER_FLOOR = 0.78
export const RUBBERBAND_OVER_FACTOR = 1.18
export const RUBBERBAND_DIMENSION = 0.35
export const RUBBERBAND_CONSTANT = 0.55

export const FIT_TRANSFORM: ZoomTransform = { scale: 1, x: 0, y: 0 }

export function isZoomedScale(scale: number): boolean {
  return scale > MIN_ZOOM_SCALE + 0.001
}

export function computeZoomMetrics(
  asset: { width: number; height: number } | null,
  fitted: Size | null,
  naturalSize: { w: number; h: number } | null,
): ZoomMetrics {
  if (!asset || !fitted || fitted.width <= 0) {
    return { actualScale: 2, toggleScale: 2, maxScale: 8, fitPercent: null }
  }
  const intrinsicW = asset.width > 0 ? asset.width : (naturalSize?.w ?? 0)
  if (intrinsicW <= 0) {
    return { actualScale: 2, toggleScale: 2, maxScale: 8, fitPercent: null }
  }
  const rawRatio = intrinsicW / fitted.width
  const actualScale = Math.max(MIN_ZOOM_SCALE, rawRatio)
  const rawToggle = rawRatio > SMALL_IMAGE_TOGGLE_RATIO_THRESHOLD ? rawRatio : SMALL_IMAGE_TOGGLE_SCALE
  const maxScale = Math.min(MAX_ZOOM_SCALE_CAP, Math.max(MIN_MAX_ZOOM_SCALE, rawToggle * 2))
  const toggleScale = Math.min(maxScale, rawToggle)
  const fitPercent = (fitted.width / intrinsicW) * 100
  return { actualScale, toggleScale, maxScale, fitPercent }
}

export function formatZoomLabel(scale: number, metrics: ZoomMetrics, locale: AppLocale = 'en'): string {
  if (!isZoomedScale(scale)) {
    return getMessages(locale).lightbox.zoomFit
  }
  if (metrics.fitPercent !== null) {
    return `${Math.max(1, Math.round(metrics.fitPercent * scale))}%`
  }
  return `${Math.max(1, Math.round((scale / metrics.toggleScale) * 100))}%`
}

export function clampPanOffset(x: number, y: number, scale: number, fitted: Size | null, stage: Size): Point {
  if (!fitted || stage.width <= 0 || stage.height <= 0 || scale <= MIN_ZOOM_SCALE) {
    return { x: 0, y: 0 }
  }
  const maxX = Math.max(0, (fitted.width * scale - stage.width) / 2)
  const maxY = Math.max(0, (fitted.height * scale - stage.height) / 2)
  return {
    x: Math.min(maxX, Math.max(-maxX, x)),
    y: Math.min(maxY, Math.max(-maxY, y)),
  }
}

function rubberbandAxis(value: number, limit: number): number {
  if (Math.abs(value) <= limit) {
    return value
  }
  const sign = value < 0 ? -1 : 1
  const excess = Math.abs(value) - limit
  const damped =
    (excess * PAN_RUBBERBAND_MAX_PX * RUBBERBAND_CONSTANT) / (PAN_RUBBERBAND_MAX_PX + RUBBERBAND_CONSTANT * excess)
  return sign * (limit + damped)
}

export function applyPanRubberband(rawX: number, rawY: number, scale: number, fitted: Size | null, stage: Size): Point {
  if (!fitted || stage.width <= 0 || stage.height <= 0 || scale <= MIN_ZOOM_SCALE) {
    return { x: 0, y: 0 }
  }
  const maxX = Math.max(0, (fitted.width * scale - stage.width) / 2)
  const maxY = Math.max(0, (fitted.height * scale - stage.height) / 2)
  return {
    x: rubberbandAxis(rawX, maxX),
    y: rubberbandAxis(rawY, maxY),
  }
}

export function projectMomentumOffset(x: number, y: number, vx: number, vy: number): Point {
  // Velocity is px/ms; project ~140ms of exponential deceleration.
  const decayMs = 140
  return {
    x: x + vx * decayMs * 0.5,
    y: y + vy * decayMs * 0.5,
  }
}

export function zoomAtAnchor(
  current: ZoomTransform,
  nextScale: number,
  anchorFromCenter: Point,
  fitted: Size | null,
  stage: Size,
): ZoomTransform {
  const safeCurrentScale = current.scale > 0 ? current.scale : MIN_ZOOM_SCALE
  const safeNextScale = nextScale > 0 && Number.isFinite(nextScale) ? nextScale : MIN_ZOOM_SCALE
  const ratio = safeNextScale / safeCurrentScale
  const rawX = anchorFromCenter.x - (anchorFromCenter.x - current.x) * ratio
  const rawY = anchorFromCenter.y - (anchorFromCenter.y - current.y) * ratio
  const clamped = clampPanOffset(rawX, rawY, safeNextScale, fitted, stage)
  return {
    scale: safeNextScale,
    x: clamped.x,
    y: clamped.y,
  }
}

export function applyPinchRubberband(rawScale: number, maxScale: number): number {
  if (rawScale < MIN_ZOOM_SCALE) {
    const under = MIN_ZOOM_SCALE - rawScale
    const damped =
      MIN_ZOOM_SCALE -
      (under * RUBBERBAND_DIMENSION * RUBBERBAND_CONSTANT) / (RUBBERBAND_DIMENSION + RUBBERBAND_CONSTANT * under)
    return Math.max(RUBBERBAND_UNDER_FLOOR, damped)
  }
  if (rawScale > maxScale) {
    const over = rawScale / maxScale - 1
    const damped =
      maxScale *
      (1 + (over * RUBBERBAND_DIMENSION * RUBBERBAND_CONSTANT) / (RUBBERBAND_DIMENSION + RUBBERBAND_CONSTANT * over))
    return Math.min(maxScale * RUBBERBAND_OVER_FACTOR, damped)
  }
  return rawScale
}

export function resolveSettledScale(scale: number, maxScale: number): number {
  if (scale <= MIN_ZOOM_SCALE + FIT_SNAP_EPSILON) {
    return MIN_ZOOM_SCALE
  }
  if (scale > maxScale) {
    return maxScale
  }
  return scale
}

export function normalizeWheelDelta(delta: number, deltaMode: number, pageSize: number): number {
  if (deltaMode === 1) {
    return delta * 16
  }
  if (deltaMode === 2) {
    return delta * Math.max(120, pageSize)
  }
  return delta
}

export function computeWheelZoomFactor(deltaY: number, deltaMode: number, pageHeight: number): number {
  const dy = normalizeWheelDelta(deltaY, deltaMode, pageHeight)
  const clampedDy = Math.min(MAX_WHEEL_ZOOM_DELTA, Math.max(-MAX_WHEEL_ZOOM_DELTA, dy))
  return Math.exp(-clampedDy * PINCH_WHEEL_SENSITIVITY)
}

export function computeNextStepScale(currentScale: number, direction: -1 | 1, metrics: ZoomMetrics): number {
  if (direction > 0) {
    const raw = currentScale * KEYBOARD_ZOOM_STEP
    if (
      metrics.actualScale > SMALL_IMAGE_TOGGLE_RATIO_THRESHOLD &&
      currentScale < metrics.actualScale * 0.96 &&
      raw > metrics.actualScale * 0.96 &&
      raw < metrics.actualScale * 1.12
    ) {
      return Math.min(metrics.maxScale, metrics.actualScale)
    }
    return Math.min(metrics.maxScale, raw)
  }
  const raw = currentScale / KEYBOARD_ZOOM_STEP
  if (
    metrics.actualScale > SMALL_IMAGE_TOGGLE_RATIO_THRESHOLD &&
    currentScale > metrics.actualScale * 1.04 &&
    raw < metrics.actualScale * 1.04 &&
    raw > metrics.actualScale * 0.88
  ) {
    return Math.max(MIN_ZOOM_SCALE, metrics.actualScale)
  }
  if (raw <= 1.05) {
    return MIN_ZOOM_SCALE
  }
  return Math.max(MIN_ZOOM_SCALE, raw)
}

export function interpolateZoomTransform(from: ZoomTransform, to: ZoomTransform, t: number): ZoomTransform {
  const clampedT = Math.min(1, Math.max(0, t))
  const eased = 1 - Math.pow(1 - clampedT, 3)
  if (from.scale > 0 && to.scale > 0 && Math.abs(to.scale - from.scale) > 1e-6) {
    const scale = from.scale * Math.pow(to.scale / from.scale, eased)
    const sProgress = (scale - from.scale) / (to.scale - from.scale)
    return {
      scale,
      x: from.x + (to.x - from.x) * sProgress,
      y: from.y + (to.y - from.y) * sProgress,
    }
  }
  return {
    scale: from.scale + (to.scale - from.scale) * eased,
    x: from.x + (to.x - from.x) * eased,
    y: from.y + (to.y - from.y) * eased,
  }
}

export interface ZoomAnimator {
  animate: (
    from: ZoomTransform,
    to: ZoomTransform,
    onUpdate: (t: ZoomTransform) => void,
    onComplete?: () => void,
    durationMs?: number,
  ) => void
  cancel: () => void
  isAnimating: () => boolean
}

export function createZoomAnimator(): ZoomAnimator {
  let rafId: number | null = null
  let active = false

  const cancel = () => {
    if (rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rafId)
    }
    rafId = null
    active = false
  }

  const animate = (
    from: ZoomTransform,
    to: ZoomTransform,
    onUpdate: (t: ZoomTransform) => void,
    onComplete?: () => void,
    durationMs = ZOOM_ANIMATION_DURATION_MS,
  ) => {
    cancel()
    const nearZeroDelta =
      Math.abs(from.scale - to.scale) < 1e-4 && Math.abs(from.x - to.x) < 1e-4 && Math.abs(from.y - to.y) < 1e-4
    if (
      nearZeroDelta ||
      durationMs <= 0 ||
      prefersReducedMotion() ||
      typeof window === 'undefined' ||
      typeof window.requestAnimationFrame !== 'function'
    ) {
      onUpdate(to)
      onComplete?.()
      return
    }

    active = true
    let startTime: number | null = null
    const step = (now: number) => {
      if (!active) {
        return
      }
      if (startTime === null) {
        startTime = now
      }
      const elapsed = Math.max(0, now - startTime)
      const progress = Math.min(1, elapsed / durationMs)
      if (progress >= 1) {
        rafId = null
        active = false
        onUpdate(to)
        onComplete?.()
        return
      }
      onUpdate(interpolateZoomTransform(from, to, progress))
      rafId = window.requestAnimationFrame(step)
    }
    rafId = window.requestAnimationFrame(step)
  }

  return {
    animate,
    cancel,
    isAnimating: () => active,
  }
}
