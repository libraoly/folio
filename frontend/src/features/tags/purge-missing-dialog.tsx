import { createMemo, createSignal } from 'solid-js'
import { useLibraryStore, useWorkspaceStore } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export function PurgeMissingDialog() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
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
      title={count() === 1 ? 'Remove Missing Photo from Library?' : `Remove ${count()} Missing Photos from Library?`}
      cancelDisabled={purging()}
      onOpenChange={(open) => {
        if (!open && !purging()) {
          workspace.setPurgeMissingIds(null)
        }
      }}
      description="This deletes the missing catalog entries, ratings, tags, and EXIF overrides from Folio. Online photos and original files on disk remain untouched."
      action={
        <Button variant="danger" size="md" disabled={purging()} onClick={() => void handleConfirm()}>
          {count() === 1 ? 'Remove Missing Entry' : `Remove ${count()} Missing`}
        </Button>
      }
    />
  )
}
