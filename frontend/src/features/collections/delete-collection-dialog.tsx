import { createSignal } from 'solid-js'
import { useLibraryStore, type CollectionDTO } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export interface DeleteCollectionDialogProps {
  collection: CollectionDTO | null
  onClose: () => void
}

export function DeleteCollectionDialog(props: DeleteCollectionDialogProps) {
  const library = useLibraryStore()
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
      title="Delete Collection?"
      cancelDisabled={deleting()}
      onOpenChange={(open) => {
        if (!open && !deleting()) {
          props.onClose()
        }
      }}
      description={`Deleting “${props.collection?.title ?? ''}” removes the collection grouping and its manual order only. Indexed photos, metadata, and original files on disk remain untouched.`}
      action={
        <Button variant="danger" size="md" disabled={deleting()} onClick={() => void handleConfirmDelete()}>
          Delete Collection
        </Button>
      }
    />
  )
}
