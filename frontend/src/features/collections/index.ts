import { lazy } from 'solid-js'

export const CollectionFormDialog = lazy(() => import('./collection-form-dialog'), { export: 'CollectionFormDialog' })
export type { CollectionFormState } from './collection-form-dialog'
export const CollectionHeader = lazy(() => import('./collection-header'), { export: 'CollectionHeader' })
export type { CollectionHeaderProps } from './collection-header'
export const CollectionGalleryWall = lazy(() => import('./collection-gallery-wall'), {
  export: 'CollectionGalleryWall',
})
export type { CollectionGalleryWallProps } from './collection-gallery-wall'
export { CollectionPickerContent, type CollectionPickerContentProps } from './collection-picker-content'
export const CollectionPickerDialog = lazy(() => import('./collection-picker-dialog'), {
  export: 'CollectionPickerDialog',
})
export const DeleteCollectionDialog = lazy(() => import('./delete-collection-dialog'), {
  export: 'DeleteCollectionDialog',
})
