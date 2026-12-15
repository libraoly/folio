export const DEFAULT_TARGET_ROW_HEIGHT = 220;
export const MIN_TARGET_ROW_HEIGHT = 100;
export const MAX_TARGET_ROW_HEIGHT = 420;
export const DENSITY_STEP_RATIO = 1.2;

export function clampTargetRowHeight(
  height: number,
  min = MIN_TARGET_ROW_HEIGHT,
  max = MAX_TARGET_ROW_HEIGHT,
): number {
  return Math.max(min, Math.min(max, Math.round(height)));
}

export function stepTargetRowHeightFallback(currentHeight: number, direction: -1 | 1): number {
  const next =
    direction > 0 ? currentHeight * DENSITY_STEP_RATIO : currentHeight / DENSITY_STEP_RATIO;
  return clampTargetRowHeight(next);
}
