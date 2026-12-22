import { createSignal } from 'solid-js'
import { useLibraryStore, type TagDTO } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export interface DeleteTagDialogProps {
  tag: TagDTO | null
  onClose: () => void
}

export function DeleteTagDialog(props: DeleteTagDialogProps) {
  const library = useLibraryStore()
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
      title="Delete Tag?"
      cancelDisabled={deleting()}
      onOpenChange={(open) => {
        if (!open && !deleting()) {
          props.onClose()
        }
      }}
      description={
        <>
          Deleting “{props.tag?.name}” removes it from {props.tag?.assetCount ?? 0}{' '}
          {props.tag?.assetCount === 1 ? 'photo' : 'photos'}. Photos and original files remain untouched.
        </>
      }
      action={
        <Button variant="danger" size="md" disabled={deleting()} onClick={() => void handleConfirm()}>
          Delete Tag
        </Button>
      }
    />
  )
}
