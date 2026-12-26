import { createMemo, createSignal } from 'solid-js'
import { useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export function PurgeMissingDialog() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()
  const [purging, setPurging] = createSignal(false)

  const ids = createMemo(() => workspace.purgeMissingIds() ?? [])
  const count = () => ids().length

  const handleConfirm = async () => {
    if (count() === 0 || purging()) {
      return
    }
    setPurging(true)
    try {
      const ok = await library.purgeMissingAssets(ids())
      if (ok) {
        workspace.setPurgeMissingIds(null)
      }
    } finally {
      setPurging(false)
    }
  }

  return (
    <AlertDialog
      open={workspace.purgeMissingIds() !== null}
      title={m().dialogs.purgeMissingTitle(count())}
      cancelLabel={m().common.cancel}
      cancelDisabled={purging()}
      onOpenChange={(open) => {
        if (!open && !purging()) {
          workspace.setPurgeMissingIds(null)
        }
      }}
      description={m().dialogs.purgeMissingDesc}
      action={
        <Button variant="danger" size="md" disabled={purging()} onClick={() => void handleConfirm()}>
          {m().dialogs.purgeMissingConfirm(count())}
        </Button>
      }
    />
  )
}
