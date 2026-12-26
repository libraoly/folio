import { createSignal } from 'solid-js'
import { useLibraryStore, useMessages, useSettingsStore, useWorkspaceStore } from '@/stores'
import { AlertDialog, Button } from '@/ui'

export function PurgeCacheDialog() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()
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
      title={m().dialogs.purgeCacheTitle(library.activeLibrary().name)}
      description={m().dialogs.purgeCacheDesc}
      cancelLabel={m().common.cancel}
      cancelDisabled={purging()}
      hotkeyScope="purge-cache-dialog"
      onOpenChange={(isOpen) => {
        if (!isOpen && !purging()) {
          workspace.setPurgeCacheConfirmOpen(false)
        }
      }}
      action={
        <Button variant="danger" size="md" disabled={purging()} onClick={() => void handleConfirm()}>
          {purging() ? m().dialogs.purgeCacheBusy : m().dialogs.purgeCacheConfirm}
        </Button>
      }
    />
  )
}
