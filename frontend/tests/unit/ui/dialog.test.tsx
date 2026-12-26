import { cleanup, render, screen, waitFor } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { AlertDialog } from '@/ui/alert-dialog'
import { Button } from '@/ui/button'
import { Dialog } from '@/ui/dialog'

afterEach(() => {
  cleanup()
})

describe('Dialog and AlertDialog description rendering', () => {
  it('instantiates description JSX once when Dialog opens', async () => {
    const onMountDesc = vi.fn()
    const DescriptionBody = () => {
      onMountDesc()
      return <span>Dialog description body</span>
    }

    render(() => (
      <Dialog open={true} title="Test Dialog" description={<DescriptionBody />} onOpenChange={vi.fn()}>
        <p>Content</p>
      </Dialog>
    ))

    await waitFor(() => expect(screen.getByText('Dialog description body')).toBeTruthy())
    expect(onMountDesc).toHaveBeenCalledTimes(1)
  })

  it('instantiates description JSX once when AlertDialog opens', async () => {
    const onMountDesc = vi.fn()
    const DescriptionBody = () => {
      onMountDesc()
      return <span>Alert description body</span>
    }

    render(() => (
      <AlertDialog
        open={true}
        title="Test Alert"
        description={<DescriptionBody />}
        onOpenChange={vi.fn()}
        action={<Button variant="danger">Confirm</Button>}
      />
    ))

    await waitFor(() => expect(screen.getByText('Alert description body')).toBeTruthy())
    expect(onMountDesc).toHaveBeenCalledTimes(1)
  })

  it('focuses body input instead of the header Close button when Dialog opens', async () => {
    render(() => (
      <Dialog open={true} title="Focus Test" onOpenChange={vi.fn()}>
        <input aria-label="Dialog Field" />
      </Dialog>
    ))

    const input = screen.getByLabelText('Dialog Field')
    await waitFor(() => expect(document.activeElement).toBe(input))
  })

  it('focuses dialog content instead of the header Close button when body has no focusable controls', async () => {
    render(() => (
      <Dialog open={true} title="Static Info" onOpenChange={vi.fn()}>
        <p>Read only content</p>
      </Dialog>
    ))

    const dialogEl = screen.getByRole('dialog', { name: 'Static Info' })
    const closeBtn = screen.getByRole('button', { name: 'Close' })
    await waitFor(() => expect(document.activeElement).toBe(dialogEl))
    expect(document.activeElement).not.toBe(closeBtn)
  })
})
