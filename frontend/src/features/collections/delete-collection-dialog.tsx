import { createSignal } from 'solid-js'
import { useLibraryStore, useMessages, type CollectionDTO } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export interface DeleteCollectionDialogProps {
  collection: CollectionDTO | null
  onClose: () => void
}

export function DeleteCollectionDialog(props: DeleteCollectionDialogProps) {
  const library = useLibraryStore()
  const m = useMessages()
  const [deleting, setDeleting] = createSignal(false)

  const handleConfirmDelete = async () => {
    const target = props.collection
    if (!target || deleting()) {
      return
    }
    setDeleting(true)
    try {
      const ok = await library.deleteCollection(target.id)
      if (ok) {
        props.onClose()
      }
    } finally {
      setDeleting(false)
    }
  }

  return (
    <AlertDialog
      open={props.collection !== null}
      title={m().collections.deleteTitle}
      cancelLabel={m().common.cancel}
      cancelDisabled={deleting()}
      onOpenChange={(open) => {
        if (!open && !deleting()) {
          props.onClose()
        }
      }}
      description={m().collections.deleteDesc(props.collection?.title ?? '')}
      action={
        <Button variant="danger" size="md" disabled={deleting()} onClick={() => void handleConfirmDelete()}>
          {m().collections.deleteConfirm}
        </Button>
      }
    />
  )
}
