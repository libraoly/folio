import { describe, expect, it } from 'vite-plus/test'
import {
  applyPanRubberband,
  applyPinchRubberband,
  clampPanOffset,
  computeNextStepScale,
  computeWheelZoomFactor,
  computeZoomMetrics,
  FIT_SNAP_EPSILON,
  FIT_TRANSFORM,
  formatZoomLabel,
  interpolateZoomTransform,
  KEYBOARD_ZOOM_STEP,
  MAX_WHEEL_ZOOM_DELTA,
  MAX_ZOOM_SCALE_CAP,
  normalizeWheelDelta,
  PAN_RUBBERBAND_MAX_PX,
  PINCH_WHEEL_SENSITIVITY,
  projectMomentumOffset,
  resolveSettledScale,
  RUBBERBAND_OVER_FACTOR,
  RUBBERBAND_UNDER_FLOOR,
  zoomAtAnchor,
} from '@/features/lightbox/lightbox-zoom'

describe('lightboxZoom', () => {
  it('computes zoom metrics for large, small, and capped images', () => {
    expect(computeZoomMetrics(null, null, null)).toEqual({
      actualScale: 2,
      toggleScale: 2,
      maxScale: 8,
      fitPercent: null,
    })

    const large = computeZoomMetrics({ width: 4000, height: 3000 }, { width: 1000, height: 750 }, null)
    expect(large).toEqual({
      actualScale: 4,
      toggleScale: 4,
      maxScale: 8,
      fitPercent: 25,
    })

    const small = computeZoomMetrics({ width: 1000, height: 750 }, { width: 900, height: 675 }, null)
    expect(small.actualScale).toBeCloseTo(1000 / 900, 4)
    expect(small.toggleScale).toBe(2)
    expect(small.maxScale).toBe(6)
    expect(small.fitPercent).toBeCloseTo(90, 4)

    const huge = computeZoomMetrics({ width: 12000, height: 8000 }, { width: 1000, height: 667 }, null)
    expect(huge.actualScale).toBe(12)
    expect(huge.maxScale).toBe(MAX_ZOOM_SCALE_CAP)
  })

  it('formats zoom label as Fit or percentage', () => {
    const metrics = computeZoomMetrics({ width: 4000, height: 3000 }, { width: 1000, height: 750 }, null)
    expect(formatZoomLabel(1, metrics)).toBe('Fit')
    expect(formatZoomLabel(2, metrics)).toBe('50%')
    expect(formatZoomLabel(4, metrics)).toBe('100%')
    expect(formatZoomLabel(8, metrics)).toBe('200%')

    const fallback = computeZoomMetrics(null, null, null)
    expect(formatZoomLabel(1, fallback)).toBe('Fit')
    expect(formatZoomLabel(2, fallback)).toBe('100%')
  })

  it('clamps pan offsets to fitted*scale bounds vs stage size', () => {
    const fitted = { width: 1000, height: 600 }
    const stage = { width: 1200, height: 700 }

    expect(clampPanOffset(50, -30, 1, fitted, stage)).toEqual({ x: 0, y: 0 })

    // At scale 1.5 -> width 1500 (maxX = 150), height 900 (maxY = 100).
    expect(clampPanOffset(500, -500, 1.5, fitted, stage)).toEqual({ x: 150, y: -100 })
    expect(clampPanOffset(40, -25, 1.5, fitted, stage)).toEqual({ x: 40, y: -25 })

    // When only X overflows at scale 1.3 (1300x780 vs 1200x800), Y remains locked at 0.
    expect(clampPanOffset(80, 90, 1.3, fitted, { width: 1200, height: 800 })).toEqual({ x: 50, y: 0 })
  })

  it('keeps the visual anchor pinned when zooming in and out', () => {
    const fitted = { width: 1000, height: 750 }
    const stage = { width: 1200, height: 800 }
    const anchor = { x: 120, y: -80 }

    const zoomed = zoomAtAnchor(FIT_TRANSFORM, 4, anchor, fitted, stage)
    // Visual point under anchor: (anchor - pan) / scale === anchor (since initial scale=1, pan=0).
    expect((anchor.x - zoomed.x) / zoomed.scale).toBeCloseTo(anchor.x, 4)
    expect((anchor.y - zoomed.y) / zoomed.scale).toBeCloseTo(anchor.y, 4)

    const backToFit = zoomAtAnchor(zoomed, 1, anchor, fitted, stage)
    expect(backToFit).toEqual({ scale: 1, x: 0, y: 0 })
  })

  it('applies rubber-banding outside [1, maxScale] and settles cleanly', () => {
    expect(applyPinchRubberband(2.5, 8)).toBe(2.5)

    const under = applyPinchRubberband(0.6, 8)
    expect(under).toBeGreaterThanOrEqual(RUBBERBAND_UNDER_FLOOR)
    expect(under).toBeLessThan(1)

    const over = applyPinchRubberband(12, 8)
    expect(over).toBeGreaterThan(8)
    expect(over).toBeLessThanOrEqual(8 * RUBBERBAND_OVER_FACTOR)

    expect(resolveSettledScale(0.85, 8)).toBe(1)
    expect(resolveSettledScale(1 + FIT_SNAP_EPSILON * 0.5, 8)).toBe(1)
    expect(resolveSettledScale(2.5, 8)).toBe(2.5)
    expect(resolveSettledScale(9.2, 8)).toBe(8)
  })

  it('normalizes wheel deltas across pixel, line, and page modes and bounds zoom factor', () => {
    expect(normalizeWheelDelta(12, 0, 720)).toBe(12)
    expect(normalizeWheelDelta(3, 1, 720)).toBe(48)
    expect(normalizeWheelDelta(1, 2, 720)).toBe(720)

    const zoomIn = computeWheelZoomFactor(-10, 0, 720)
    const zoomOut = computeWheelZoomFactor(10, 0, 720)
    expect(zoomIn).toBeCloseTo(Math.exp(10 * PINCH_WHEEL_SENSITIVITY), 6)
    expect(zoomOut).toBeCloseTo(Math.exp(-10 * PINCH_WHEEL_SENSITIVITY), 6)

    const clamped = computeWheelZoomFactor(-500, 0, 720)
    expect(clamped).toBeCloseTo(Math.exp(MAX_WHEEL_ZOOM_DELTA * PINCH_WHEEL_SENSITIVITY), 6)
  })

  it('steps keyboard zoom smoothly and snaps cleanly to 100% and Fit', () => {
    const metrics = computeZoomMetrics({ width: 4000, height: 3000 }, { width: 1000, height: 750 }, null)
    expect(computeNextStepScale(1, 1, metrics)).toBeCloseTo(KEYBOARD_ZOOM_STEP, 4)
    expect(computeNextStepScale(3.1, 1, metrics)).toBe(4)
    expect(computeNextStepScale(5.2, -1, metrics)).toBe(4)
    expect(computeNextStepScale(1.2, -1, metrics)).toBe(1)
  })

  it('interpolates scale and pan exponentially so anchor pixel does not drift mid-animation', () => {
    const fitted = { width: 1000, height: 750 }
    const stage = { width: 1200, height: 800 }
    const anchor = { x: 150, y: -90 }
    const target = zoomAtAnchor(FIT_TRANSFORM, 4, anchor, fitted, stage)

    const mid = interpolateZoomTransform(FIT_TRANSFORM, target, 0.5)
    expect(mid.scale).toBeGreaterThan(1)
    expect(mid.scale).toBeLessThan(4)
    // Anchor invariant holds at every point in the animation!
    expect((anchor.x - mid.x) / mid.scale).toBeCloseTo(anchor.x, 4)
    expect((anchor.y - mid.y) / mid.scale).toBeCloseTo(anchor.y, 4)
  })

  it('clamps ultra-wide panorama toggleScale to MAX_ZOOM_SCALE_CAP and computes pan rubberband/momentum', () => {
    const pano = computeZoomMetrics({ width: 20000, height: 1000 }, { width: 1000, height: 50 }, null)
    expect(pano.maxScale).toBe(MAX_ZOOM_SCALE_CAP)
    expect(pano.toggleScale).toBe(MAX_ZOOM_SCALE_CAP)

    // Pan rubberband passes through within bounds and resists beyond bounds without exceeding cap.
    const fitted = { width: 1000, height: 750 }
    const stage = { width: 1200, height: 800 }
    expect(applyPanRubberband(100, 50, 2, fitted, stage)).toEqual({ x: 100, y: 50 })

    const over = applyPanRubberband(5000, -5000, 2, fitted, stage)
    const maxX = (fitted.width * 2 - stage.width) / 2
    const maxY = (fitted.height * 2 - stage.height) / 2
    expect(over.x).toBeGreaterThan(maxX)
    expect(over.x).toBeLessThan(maxX + PAN_RUBBERBAND_MAX_PX)
    expect(over.y).toBeLessThan(-maxY)
    expect(over.y).toBeGreaterThan(-maxY - PAN_RUBBERBAND_MAX_PX)

    const projected = projectMomentumOffset(10, 20, 2, -1)
    expect(projected.x).toBeCloseTo(150, 4)
    expect(projected.y).toBeCloseTo(-50, 4)
  })
})
