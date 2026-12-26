import { createMemo } from 'solid-js'
import { useLibraryStore, useWorkspaceStore } from '@/stores'
import { Button, Dialog, DialogFooter } from '@/ui'
import { TagPickerContent } from './tag-picker-content'

export function TagEditorDialog() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()

  const targetIds = createMemo(() => {
    if (!workspace.tagEditorOpen()) {
      return []
    }
    const lbId = workspace.lightboxAssetId()
    if (lbId !== null) {
      return [lbId]
    }
    return Array.from(workspace.selectedAssetIds())
  })

  const title = createMemo(() => {
    const count = targetIds().length
    return count === 1 ? 'Edit Tags' : `Edit Tags (${count} photos)`
  })

  return (
    <Dialog
      open={workspace.tagEditorOpen()}
      title={title()}
      description="Assign or remove flat tags. Changes save immediately."
      onOpenChange={(open) => workspace.setTagEditorOpen(open)}
    >
      <TagPickerContent
        open={workspace.tagEditorOpen()}
        assetIds={targetIds()}
        allTags={library.tags()}
        onLoadSelectionTags={(ids) => library.getSelectionTags(ids)}
        onApply={(addNames, removeTagIds) => library.batchUpdateAssetTags(targetIds(), addNames, removeTagIds)}
        onClose={() => workspace.setTagEditorOpen(false)}
      />

      <DialogFooter>
        <Button variant="primary" size="md" onClick={() => workspace.setTagEditorOpen(false)}>
          Done
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
