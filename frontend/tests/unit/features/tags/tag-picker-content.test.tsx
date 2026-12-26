import { cleanup, fireEvent, render, waitFor } from '@solidjs/testing-library'
import { flush } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { TagPickerContent } from '@/features/tags/tag-picker-content'

afterEach(() => {
  cleanup()
})

describe('TagPickerContent', () => {
  it('renders tri-state tags, toggles mixed->all and all->none, and filters CJK/English tags', async () => {
    const onLoadSelectionTags = vi.fn(async () => [
      { tagId: 1, name: '风景', count: 2 },
      { tagId: 2, name: '京都', count: 1 },
    ])
    const onApply = vi.fn(async () => ({
      tags: [],
      added: [],
      removed: [],
      updatedAssets: [],
      selectionTags: [
        { tagId: 1, name: '风景', count: 2 },
        { tagId: 2, name: '京都', count: 2 },
      ],
    }))

    const view = render(() => (
      <TagPickerContent
        open={true}
        assetIds={[10, 11]}
        allTags={[
          { id: 1, name: '风景', assetCount: 5 },
          { id: 2, name: '京都', assetCount: 3 },
          { id: 3, name: 'Portrait', assetCount: 4 },
        ]}
        onLoadSelectionTags={onLoadSelectionTags}
        onApply={onApply}
      />
    ))

    await waitFor(() => expect(onLoadSelectionTags).toHaveBeenCalledWith([10, 11]))
    flush()

    const opt1 = view.getByRole('option', { name: /风景/ })
    const opt2 = view.getByRole('option', { name: /京都/ })
    const opt3 = view.getByRole('option', { name: /Portrait/ })

    expect(opt1.getAttribute('aria-selected')).toBe('true')
    expect(opt2.textContent).toContain('1/2')
    expect(opt3.getAttribute('aria-selected')).toBe('false')

    // Toggling mixed tag adds it to all selected assets.
    fireEvent.click(opt2)
    await waitFor(() => expect(onApply).toHaveBeenCalledWith(['京都'], []))
    await waitFor(() => expect((opt1 as HTMLButtonElement).disabled).toBe(false))

    // Toggling an 'all' tag removes it from all selected assets.
    fireEvent.click(opt1)
    await waitFor(() => expect(onApply).toHaveBeenCalledWith([], [1]))

    // Filtering narrows the list and exposes inline creation for unknown names.
    const input = view.getByLabelText('Filter or create tag') as HTMLInputElement
    fireEvent.input(input, { target: { value: '夜景' } })
    flush()

    expect(view.queryByRole('option', { name: /Portrait/ })).toBeNull()
    const createOption = view.getByRole('option', { name: /Create “夜景”/ })
    expect(createOption).toBeTruthy()
  })

  it('ignores Enter during IME composition and closes cleanly on Escape when query is empty', async () => {
    const onApply = vi.fn(async () => null)
    const onClose = vi.fn()

    const view = render(() => (
      <TagPickerContent
        open={true}
        assetIds={[10]}
        allTags={[{ id: 1, name: 'Portrait', assetCount: 1 }]}
        onLoadSelectionTags={async () => []}
        onApply={onApply}
        onClose={onClose}
      />
    ))
    flush()

    const input = view.getByLabelText('Filter or create tag') as HTMLInputElement
    fireEvent.input(input, { target: { value: '京都' } })
    flush()

    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    expect(onApply).not.toHaveBeenCalled()

    // First Escape clears the query without closing; second Escape closes.
    fireEvent.keyDown(input, { key: 'Escape' })
    flush()
    expect(input.value).toBe('')
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    // Keyboard ArrowDown highlights the next option, Enter commits inline creation when filtered.
    fireEvent.input(input, { target: { value: '街头' } })
    flush()
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(onApply).toHaveBeenCalledWith(['街头'], []))
  })
})
