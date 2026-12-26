import { createMemo } from 'solid-js'
import { useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import { Button, Dialog, DialogFooter } from '@/ui'
import { CollectionPickerContent } from './collection-picker-content'

export function CollectionPickerDialog() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const m = useMessages()

  const targetIds = createMemo(() => {
    if (!workspace.collectionPickerOpen()) {
      return []
    }
    const lbId = workspace.lightboxAssetId()
    if (lbId !== null) {
      return [lbId]
    }
    return Array.from(workspace.selectedAssetIds())
  })

  const forQuickAdd = () => workspace.collectionPickerForQuickAdd()

  const title = createMemo(() => {
    const count = targetIds().length
    if (forQuickAdd()) {
      return m().collections.pickerQuickAddTitle(count)
    }
    return m().collections.pickerAddTitle(count)
  })

  const description = createMemo(() =>
    forQuickAdd() ? m().collections.pickerQuickAddDesc : m().collections.pickerAddDesc,
  )

  return (
    <Dialog
      open={workspace.collectionPickerOpen()}
      title={title()}
      description={description()}
      onOpenChange={(open) => {
        if (!open) {
          workspace.closeCollectionPicker()
        }
      }}
    >
      <CollectionPickerContent
        open={workspace.collectionPickerOpen()}
        assetIds={targetIds()}
        collections={library.collections()}
        targetCollectionId={library.targetCollectionId()}
        forQuickAdd={forQuickAdd()}
        onLoadSelectionCollections={(ids) => library.getSelectionCollections(ids)}
        onAddAssets={(collectionId, assetIds) => library.addAssetsToCollection(collectionId, assetIds)}
        onRemoveAssets={(collectionId, assetIds) => library.removeAssetsFromCollection(collectionId, assetIds)}
        onCreateCollection={(name, assetIds, setAsTarget) =>
          library.createCollection(name, '', { initialAssetIds: assetIds, setAsTarget })
        }
        onSetTargetCollection={(collectionId) => library.setTargetCollection(collectionId)}
        onClose={() => workspace.closeCollectionPicker()}
      />

      <DialogFooter>
        <Button variant="primary" size="md" onClick={() => workspace.closeCollectionPicker()}>
          {m().common.done}
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
