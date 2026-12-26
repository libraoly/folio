export function moveAssetsToIndex(
  orderedIds: readonly number[],
  movingIds: ReadonlySet<number>,
  targetIndex: number,
): number[] {
  if (orderedIds.length === 0 || movingIds.size === 0) {
    return [...orderedIds]
  }
  const moving: number[] = []
  const remaining: number[] = []
  for (const id of orderedIds) {
    if (movingIds.has(id)) {
      moving.push(id)
    } else {
      remaining.push(id)
    }
  }
  if (moving.length === 0 || remaining.length === 0) {
    return [...orderedIds]
  }
  const clamped = Math.max(0, Math.min(remaining.length, Math.trunc(targetIndex)))
  return [...remaining.slice(0, clamped), ...moving, ...remaining.slice(clamped)]
}

export function nudgeAssetsInOrder(
  orderedIds: readonly number[],
  movingIds: ReadonlySet<number>,
  delta: -1 | 1,
): number[] {
  if (orderedIds.length <= 1 || movingIds.size === 0) {
    return [...orderedIds]
  }
  let firstMovingRemainingIndex = -1
  let remainingBeforeFirst = 0
  let totalRemaining = 0
  let movingCount = 0

  for (const id of orderedIds) {
    if (movingIds.has(id)) {
      movingCount += 1
      if (firstMovingRemainingIndex === -1) {
        firstMovingRemainingIndex = remainingBeforeFirst
      }
    } else {
      totalRemaining += 1
      if (firstMovingRemainingIndex === -1) {
        remainingBeforeFirst += 1
      }
    }
  }

  if (movingCount === 0 || totalRemaining === 0) {
    return [...orderedIds]
  }

  // If movingIds are non-contiguous, first move compacts them at firstMovingRemainingIndex,
  // unless they are already contiguous at that index.
  const startIdx = orderedIds.findIndex((id) => movingIds.has(id))
  let contiguous = true
  for (let i = startIdx; i < startIdx + movingCount; i += 1) {
    if (!movingIds.has(orderedIds[i])) {
      contiguous = false
      break
    }
  }
  const targetIndex = contiguous ? firstMovingRemainingIndex + delta : firstMovingRemainingIndex
  return moveAssetsToIndex(orderedIds, movingIds, targetIndex)
}

export function areOrdersEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a === b) {
    return true
  }
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false
    }
  }
  return true
}
