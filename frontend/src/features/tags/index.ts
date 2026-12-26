import { lazy } from 'solid-js'

export const DeleteTagDialog = lazy(() => import('./delete-tag-dialog'), { export: 'DeleteTagDialog' })
export type { DeleteTagDialogProps } from './delete-tag-dialog'
export const PurgeMissingDialog = lazy(() => import('./purge-missing-dialog'), { export: 'PurgeMissingDialog' })
export const TagEditorDialog = lazy(() => import('./tag-editor-dialog'), { export: 'TagEditorDialog' })
export const TagFormDialog = lazy(() => import('./tag-form-dialog'), { export: 'TagFormDialog' })
export type { TagFormDialogProps, TagFormState } from './tag-form-dialog'
export { TagPickerContent, type TagPickerContentProps } from './tag-picker-content'
