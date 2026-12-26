import { createMemo, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { useLibraryStore, useMessages, type RootDTO } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export interface RemoveRootDialogProps {
  root: RootDTO | null
  onClose: () => void
}

export function RemoveRootDialog(props: RemoveRootDialogProps) {
  const library = useLibraryStore()
  const m = useMessages()
  const [removing, setRemoving] = createSignal(false)

  const activeRoot = createMemo(() => {
    const current = props.root
    if (!current) {
      return null
    }
    return library.activeRoots().find((r) => r.id === current.id) ?? current
  })

  let removingInFlight = false
  const handleConfirmRemove = async () => {
    const target = props.root
    if (!target || removingInFlight || removing()) {
      return
    }
    removingInFlight = true
    setRemoving(true)
    try {
      const ok = await library.removeRoot(target.id)
      if (ok) {
        props.onClose()
      }
    } finally {
      removingInFlight = false
      setRemoving(false)
    }
  }

  return (
    <AlertDialog
      open={props.root !== null}
      title={m().dialogs.removeRootTitle}
      cancelLabel={m().common.cancel}
      cancelDisabled={removing()}
      onOpenChange={(isOpen) => {
        if (!isOpen && !removing()) {
          props.onClose()
        }
      }}
      description={
        <>
          <Show when={activeRoot()?.scanning || activeRoot()?.prewarming}>
            {`${m().dialogs.removeRootActivePrefix} `}
          </Show>
          {m().dialogs.removeRootDesc(activeRoot()?.label ?? '')}
        </>
      }
      action={
        <Button variant="danger" size="md" disabled={removing()} onClick={() => void handleConfirmRemove()}>
          {m().dialogs.removeRootConfirm}
        </Button>
      }
    >
      <p
        class={css({
          px: '3',
          py: '2',
          borderRadius: 'control',
          bg: 'bg.surface',
          border: 'hairline',
          textStyle: 'mono',
          color: 'fg.muted',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        })}
        title={activeRoot()?.absPath}
      >
        {activeRoot()?.absPath}
      </p>
    </AlertDialog>
  )
}
