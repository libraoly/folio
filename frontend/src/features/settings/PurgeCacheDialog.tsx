import { createSignal } from 'solid-js'
import { useLibraryStore, useSettingsStore, useWorkspaceStore } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export function PurgeCacheDialog() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const workspace = useWorkspaceStore()
  const [purging, setPurging] = createSignal(false)

  const handleConfirm = async () => {
    if (purging()) {
      return
    }
    setPurging(true)
    try {
      const ok = await library.purgeCache()
      if (ok) {
        workspace.setPurgeCacheConfirmOpen(false)
        void settings?.refreshStorageStats()
      }
    } finally {
      setPurging(false)
    }
  }

  return (
    <AlertDialog
      open={workspace.purgeCacheConfirmOpen()}
      title={`Purge thumbnail cache for “${library.activeLibrary().name}”?`}
      description="This deletes cached grid thumbnails and Lightbox previews on disk. Missing thumbnails regenerate automatically from your original photos when viewed."
      cancelLabel="Cancel"
      cancelDisabled={purging()}
      hotkeyScope="purge-cache-dialog"
      onOpenChange={(isOpen) => {
        if (!isOpen && !purging()) {
          workspace.setPurgeCacheConfirmOpen(false)
        }
      }}
      action={
        <Button variant="danger" size="md" disabled={purging()} onClick={() => void handleConfirm()}>
          {purging() ? 'Purging…' : 'Purge Cache'}
        </Button>
      }
    />
  )
}
