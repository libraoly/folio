import { lazy } from 'solid-js'

export const PurgeCacheDialog = lazy(() => import('./purge-cache-dialog'), { export: 'PurgeCacheDialog' })
export const SettingsDialog = lazy(() => import('./settings-dialog'), { export: 'SettingsDialog' })
