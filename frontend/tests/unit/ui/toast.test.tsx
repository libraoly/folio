import * as KobalteToast from '@kobalte/core/toast'
import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { Toast, ToastRegion } from '@/ui/toast'

function renderToast(initialTitle: string | null, initialDescription: string | null = null) {
  const [title, setTitle] = createSignal<string | null>(initialTitle)
  const [description, setDescription] = createSignal<string | null>(initialDescription)
  const [seq, setSeq] = createSignal(1)
  const onDismiss = vi.fn(() => {
    setTitle(null)
    setDescription(null)
  })
  const view = render(() => (
    <>
      <ToastRegion />
      <Toast
        tone="error"
        title={title()}
        description={description()}
        seq={seq()}
        dismissLabel="Dismiss error"
        onDismiss={onDismiss}
      />
    </>
  ))
  return { ...view, setTitle, setDescription, setSeq, onDismiss }
}

describe('Toast', () => {
  afterEach(() => {
    KobalteToast.toaster.clear()
    cleanup()
  })

  it('shows title and description and reports user dismissal', async () => {
    const { onDismiss } = renderToast('Cannot add parent folder', '“folio-samples” already includes “01-lr-ps-png”.')
    expect(await screen.findByText('Cannot add parent folder')).toBeTruthy()
    expect(screen.getByText('“folio-samples” already includes “01-lr-ps-png”.')).toBeTruthy()

    const root = screen.getByRole('status')
    expect(root.getAttribute('data-multiline')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))

    await waitFor(() => expect(screen.queryByText('Cannot add parent folder')).toBeNull())
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('updates in place and closes when title is cleared', async () => {
    const { setTitle, onDismiss } = renderToast('first')
    expect(await screen.findByText('first')).toBeTruthy()

    setTitle('second')
    expect(await screen.findByText('second')).toBeTruthy()
    expect(screen.getAllByRole('status')).toHaveLength(1)

    setTitle(null)
    await waitFor(() => expect(screen.queryByText('second')).toBeNull())
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('dismisses the toast on unmount without calling onDismiss', async () => {
    const [showToast, setShowToast] = createSignal(true)
    const onDismiss = vi.fn()
    render(() => (
      <>
        <ToastRegion />
        {showToast() && <Toast tone="error" title="closing" dismissLabel="Dismiss error" onDismiss={onDismiss} />}
      </>
    ))
    expect(await screen.findByText('closing')).toBeTruthy()

    setShowToast(false)
    await waitFor(() => expect(screen.queryByText('closing')).toBeNull())
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('supports action button, non-persistent seq updates, and warn/success tones', async () => {
    const [notice, setNotice] = createSignal<{
      seq: number
      title: string
      description?: string
      tone?: 'default' | 'warn' | 'success'
    } | null>({
      seq: 1,
      title: 'Updated 3 photos',
      tone: 'default',
    })
    const onAction = vi.fn()
    const onDismiss = vi.fn(() => setNotice(null))

    render(() => (
      <>
        <ToastRegion />
        <Toast
          tone={notice()?.tone ?? 'default'}
          title={notice()?.title ?? null}
          description={notice()?.description ?? null}
          seq={notice()?.seq}
          persistent={false}
          duration={5000}
          actionLabel="Undo"
          onAction={onAction}
          onDismiss={onDismiss}
        />
      </>
    ))

    expect(await screen.findByText('Updated 3 photos')).toBeTruthy()
    const undoBtn = screen.getByRole('button', { name: 'Undo' })
    fireEvent.click(undoBtn)
    expect(onAction).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByText('Updated 3 photos')).toBeNull())

    setNotice({ seq: 2, title: 'Relocated 2 photos', tone: 'success' })
    expect(await screen.findByText('Relocated 2 photos')).toBeTruthy()
    expect(screen.getByRole('status').querySelector('svg')).toBeTruthy()
  })
})
