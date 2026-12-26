import { describe, expect, it } from 'vite-plus/test'
import {
  clearSelection,
  createEmptySelection,
  getPrimarySelectedId,
  reconcileSelection,
  selectAll,
  selectRangeTo,
  selectSingle,
  toggleSelect,
} from '@/lib/selection'

describe('selection model', () => {
  const ordered = [10, 20, 30, 40, 50]

  it('supports single select, toggle add/remove, and empty fallback', () => {
    let sel = createEmptySelection()
    expect(sel.ids.size).toBe(0)
    expect(getPrimarySelectedId(sel)).toBeNull()

    sel = selectSingle(20)
    expect([...sel.ids]).toEqual([20])
    expect(sel.anchorId).toBe(20)
    expect(sel.leadId).toBe(20)

    sel = toggleSelect(sel, 40)
    expect([...sel.ids]).toEqual([20, 40])
    expect(sel.anchorId).toBe(20)
    expect(sel.leadId).toBe(40)

    sel = toggleSelect(sel, 40)
    expect([...sel.ids]).toEqual([20])
    expect(sel.leadId).toBe(20)

    sel = toggleSelect(sel, 20)
    expect(sel.ids.size).toBe(0)
    expect(sel.anchorId).toBeNull()
    expect(sel.leadId).toBeNull()
  })

  it('supports Shift-range and Cmd+Shift additive range while preserving anchor', () => {
    let sel = selectSingle(20)
    sel = selectRangeTo(sel, 40, ordered, false)
    expect([...sel.ids]).toEqual([20, 30, 40])
    expect(sel.anchorId).toBe(20)
    expect(sel.leadId).toBe(40)

    // Reversing range from anchor 20 -> 10 replaces previous non-additive range.
    sel = selectRangeTo(sel, 10, ordered, false)
    expect([...sel.ids]).toEqual([10, 20])
    expect(sel.anchorId).toBe(20)
    expect(sel.leadId).toBe(10)

    // Additive range keeps existing selection and adds new span from anchor.
    sel = toggleSelect(selectSingle(10), 40) // anchor=10, lead=40
    sel = { ...sel, anchorId: 40, leadId: 40 }
    sel = selectRangeTo(sel, 50, ordered, true)
    expect([...sel.ids].sort((a, b) => a - b)).toEqual([10, 40, 50])
  })

  it('supports selectAll and clearSelection', () => {
    let sel = selectAll(createEmptySelection(), ordered)
    expect([...sel.ids]).toEqual(ordered)
    expect(sel.anchorId).toBe(10)

    sel = clearSelection()
    expect(sel.ids.size).toBe(0)
  })

  it('reconciles surviving IDs without allocating when selection is unchanged', () => {
    const sel = selectRangeTo(selectSingle(20), 40, ordered)
    const sameRef = reconcileSelection(sel, [10, 20, 30, 40, 50, 60])
    expect(sameRef).toBe(sel)

    // When 40 (lead) disappears, prunes 40 and repairs lead to surviving selection.
    const pruned = reconcileSelection(sel, [10, 20, 30, 50])
    expect([...pruned.ids]).toEqual([20, 30])
    expect(pruned.anchorId).toBe(20)
    expect(pruned.leadId).toBe(20)

    // When all selected IDs disappear, returns empty selection.
    const emptied = reconcileSelection(sel, [10, 50])
    expect(emptied.ids.size).toBe(0)
    expect(emptied.anchorId).toBeNull()
  })
})
