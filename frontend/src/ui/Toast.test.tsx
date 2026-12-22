import * as KobalteToast from '@kobalte/core/toast'
import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library'
import { createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { Toast, ToastRegion } from './Toast'

function renderToast(initial: string | null) {
  const [message, setMessage] = createSignal<string | null>(initial)
  const onDismiss = vi.fn(() => setMessage(null))
  const view = render(() => (
    <>
      <ToastRegion />
      <Toast tone="error" message={message()} dismissLabel="Dismiss error" onDismiss={onDismiss} />
    </>
  ))
  return { ...view, setMessage, onDismiss }
}

describe('Toast', () => {
  afterEach(() => {
    KobalteToast.toaster.clear()
    cleanup()
  })

  it('shows the message and reports a user dismissal', async () => {
    const { onDismiss } = renderToast('disk offline')
    expect(await screen.findByText('disk offline')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss error' }))

    await waitFor(() => expect(screen.queryByText('disk offline')).toBeNull())
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('updates in place and closes when the message is cleared', async () => {
    const { setMessage, onDismiss } = renderToast('first')
    expect(await screen.findByText('first')).toBeTruthy()

    setMessage('second')
    expect(await screen.findByText('second')).toBeTruthy()
    expect(screen.getAllByRole('status')).toHaveLength(1)

    setMessage(null)
    await waitFor(() => expect(screen.queryByText('second')).toBeNull())
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('dismisses the toast on unmount without calling onDismiss', async () => {
    const [showToast, setShowToast] = createSignal(true)
    const onDismiss = vi.fn()
    render(() => (
      <>
        <ToastRegion />
        {showToast() && <Toast tone="error" message="closing" dismissLabel="Dismiss error" onDismiss={onDismiss} />}
      </>
    ))
    expect(await screen.findByText('closing')).toBeTruthy()

    setShowToast(false)
    await waitFor(() => expect(screen.queryByText('closing')).toBeNull())
    expect(onDismiss).not.toHaveBeenCalled()
  })

  it('supports action button and non-persistent seq updates', async () => {
    const [notice, setNotice] = createSignal<{ seq: number; message: string } | null>({
      seq: 1,
      message: 'Updated 3 photos',
    })
    const onAction = vi.fn()
    const onDismiss = vi.fn(() => setNotice(null))

    render(() => (
      <>
        <ToastRegion />
        <Toast
          message={notice()?.message ?? null}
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
  })
})
