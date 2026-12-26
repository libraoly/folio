import { lazy } from 'solid-js'

export const ExportDialog = lazy(() => import('./export-dialog'), { export: 'ExportDialog' })
