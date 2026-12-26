import { createSignal } from 'solid-js'
import { useLibraryStore, useMessages, type TagDTO } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export interface DeleteTagDialogProps {
  tag: TagDTO | null
  onClose: () => void
}

export function DeleteTagDialog(props: DeleteTagDialogProps) {
  const library = useLibraryStore()
  const m = useMessages()
  const [deleting, setDeleting] = createSignal(false)

  const handleConfirm = async () => {
    const target = props.tag
    if (!target || deleting()) {
      return
    }
    setDeleting(true)
    try {
      const ok = await library.deleteTag(target.id)
      if (ok) {
        props.onClose()
      }
    } finally {
      setDeleting(false)
    }
  }

  return (
    <AlertDialog
      open={props.tag !== null}
      title={m().tags.deleteTitle}
      cancelLabel={m().common.cancel}
      cancelDisabled={deleting()}
      onOpenChange={(open) => {
        if (!open && !deleting()) {
          props.onClose()
        }
      }}
      description={m().tags.deleteDesc(props.tag?.name ?? '', props.tag?.assetCount ?? 0)}
      action={
        <Button variant="danger" size="md" disabled={deleting()} onClick={() => void handleConfirm()}>
          {m().tags.deleteConfirm}
        </Button>
      }
    />
  )
}
