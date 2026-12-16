import { cleanup, render, screen, waitFor } from '@solidjs/testing-library'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { AlertDialog } from './AlertDialog'
import { Button } from './Button'
import { Dialog } from './Dialog'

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
})
