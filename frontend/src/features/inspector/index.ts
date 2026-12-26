import { lazy } from 'solid-js'

export const InspectorPanel = lazy(() => import('./inspector-panel'), { export: 'InspectorPanel' })
export type { InspectorPanelProps } from './inspector-panel'
export type { TextMetadataPatch } from './metadata-fields'
