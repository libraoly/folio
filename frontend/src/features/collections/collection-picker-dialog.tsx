import { createMemo } from 'solid-js'
import { useLibraryStore, useWorkspaceStore } from '@/stores'
import { Button, Dialog, DialogFooter } from '@/ui'
import { CollectionPickerContent } from './collection-picker-content'

export function CollectionPickerDialog() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()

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
      return count === 1 ? 'Choose Quick-Add Collection (B)' : `Quick-Add ${count} Photos to Collection (B)`
    }
    return count === 1 ? 'Add to Collection' : `Add ${count} Photos to Collection`
  })

  const description = createMemo(() =>
    forQuickAdd()
      ? 'Select a collection to add these photos and set it as your B quick-add target.'
      : 'Assign or remove selected photos across collections. Click the target icon to set the B quick-add target.',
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
          Done
        </Button>
      </DialogFooter>
    </Dialog>
  )
}
