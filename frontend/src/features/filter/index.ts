import { lazy } from 'solid-js'

export const FilterBar = lazy(() => import('./filter-bar'), { export: 'FilterBar' })
export { SearchInput } from './search-input'
