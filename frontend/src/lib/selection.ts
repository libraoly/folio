export interface SelectionState {
  readonly ids: ReadonlySet<number>
  readonly anchorId: number | null
  readonly leadId: number | null
}

export function createEmptySelection(): SelectionState {
  return {
    ids: new Set<number>(),
    anchorId: null,
    leadId: null,
  }
}

export function selectSingle(id: number): SelectionState {
  return {
    ids: new Set([id]),
    anchorId: id,
    leadId: id,
  }
}

export function toggleSelect(state: SelectionState, id: number): SelectionState {
  const next = new Set(state.ids)
  if (next.has(id)) {
    next.delete(id)
    if (next.size === 0) {
      return createEmptySelection()
    }
    let nextLead = state.leadId
    if (nextLead === id) {
      nextLead = state.anchorId !== null && next.has(state.anchorId) ? state.anchorId : firstInSet(next)
    }
    let nextAnchor = state.anchorId
    if (nextAnchor === id) {
      nextAnchor = nextLead
    }
    return {
      ids: next,
      anchorId: nextAnchor,
      leadId: nextLead,
    }
  }

  next.add(id)
  return {
    ids: next,
    anchorId: state.anchorId !== null && next.has(state.anchorId) ? state.anchorId : id,
    leadId: id,
  }
}

export function selectRangeTo(
  state: SelectionState,
  targetId: number,
  orderedIds: readonly number[],
  additive = false,
): SelectionState {
  const targetIdx = orderedIds.indexOf(targetId)
  if (targetIdx === -1) {
    return state
  }

  const resolvedAnchor =
    state.anchorId !== null && orderedIds.includes(state.anchorId)
      ? state.anchorId
      : state.leadId !== null && orderedIds.includes(state.leadId)
        ? state.leadId
        : null

  if (resolvedAnchor === null) {
    return selectSingle(targetId)
  }

  const anchorIdx = orderedIds.indexOf(resolvedAnchor)
  const start = Math.min(anchorIdx, targetIdx)
  const end = Math.max(anchorIdx, targetIdx)

  const next = additive ? new Set(state.ids) : new Set<number>()
  for (let i = start; i <= end; i += 1) {
    next.add(orderedIds[i])
  }

  return {
    ids: next,
    anchorId: resolvedAnchor,
    leadId: targetId,
  }
}

export function selectAll(state: SelectionState, orderedIds: readonly number[]): SelectionState {
  if (orderedIds.length === 0) {
    return state.ids.size === 0 ? state : createEmptySelection()
  }
  const next = new Set(orderedIds)
  const anchorId = state.anchorId !== null && next.has(state.anchorId) ? state.anchorId : orderedIds[0]
  const leadId = state.leadId !== null && next.has(state.leadId) ? state.leadId : orderedIds[0]
  return {
    ids: next,
    anchorId,
    leadId,
  }
}

export function clearSelection(): SelectionState {
  return createEmptySelection()
}

export function reconcileSelection(state: SelectionState, orderedIds: readonly number[]): SelectionState {
  if (state.ids.size === 0) {
    return state
  }

  const valid = new Set(orderedIds)
  let allPresent = true
  for (const id of state.ids) {
    if (!valid.has(id)) {
      allPresent = false
      break
    }
  }

  if (allPresent) {
    const anchorOk = state.anchorId === null || valid.has(state.anchorId)
    const leadOk = state.leadId === null || valid.has(state.leadId)
    if (anchorOk && leadOk) {
      return state
    }
  }

  const next = new Set<number>()
  for (const id of orderedIds) {
    if (state.ids.has(id)) {
      next.add(id)
    }
  }

  if (next.size === 0) {
    return createEmptySelection()
  }

  const leadId = state.leadId !== null && next.has(state.leadId) ? state.leadId : firstInSet(next)
  const anchorId = state.anchorId !== null && next.has(state.anchorId) ? state.anchorId : leadId
  return {
    ids: next,
    anchorId,
    leadId,
  }
}

export function getPrimarySelectedId(state: SelectionState): number | null {
  if (state.leadId !== null && state.ids.has(state.leadId)) {
    return state.leadId
  }
  return firstInSet(state.ids)
}

function firstInSet(set: ReadonlySet<number>): number | null {
  for (const id of set) {
    return id
  }
  return null
}
