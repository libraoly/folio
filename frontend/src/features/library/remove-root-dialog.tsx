import { createMemo, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { useLibraryStore, type RootDTO } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export interface RemoveRootDialogProps {
  root: RootDTO | null
  onClose: () => void
}

export function RemoveRootDialog(props: RemoveRootDialogProps) {
  const library = useLibraryStore()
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
      title="Remove Folder from Library?"
      cancelDisabled={removing()}
      onOpenChange={(isOpen) => {
        if (!isOpen && !removing()) {
          props.onClose()
        }
      }}
      description={
        <>
          <Show when={activeRoot()?.scanning || activeRoot()?.prewarming}>
            {'Active indexing for this folder will be canceled. '}
          </Show>
          Removing “{activeRoot()?.label}” deletes its catalog records, ratings, tags, and collection entries from
          Folio. Your original files on disk remain untouched.
        </>
      }
      action={
        <Button variant="danger" size="md" disabled={removing()} onClick={() => void handleConfirmRemove()}>
          Remove from Library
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
