import { lazy } from 'solid-js'

export { Filmstrip, type FilmstripProps } from './filmstrip'
export {
  computeFilmstripItemWidth,
  computeFilmstripLayout,
  computeFilmstripScrollTarget,
  FILMSTRIP_GAP,
  FILMSTRIP_PADDING_X,
  FILMSTRIP_THUMB_HEIGHT,
  findVisibleFilmstripRange,
  MAX_FILMSTRIP_ITEM_WIDTH,
  MIN_FILMSTRIP_ITEM_WIDTH,
  type FilmstripLayout,
  type FilmstripLayoutItem,
  type VisibleFilmstripRange,
} from './filmstrip-layout'
export const LightboxView = lazy(() => import('./lightbox-view'), { export: 'LightboxView' })
export type { LightboxViewProps } from './lightbox-view'
export const CompareView = lazy(() => import('./compare-view'), { export: 'CompareView' })
export type { CompareViewProps } from './compare-view'
export { OpticalLoupe, type OpticalLoupeProps } from './optical-loupe'
export { PeekOverlay, type PeekOverlayProps } from './peek-overlay'
export {
  clearPreviewCache,
  collectNeighborPreviewUrls,
  createPreviewCache,
  evictPreviewDecoded,
  getSharedPreviewCache,
  isPreviewDecoded,
  MAX_DECODED_PREVIEWS,
  MAX_PREVIEW_PREDECODE_CONCURRENCY,
  markPreviewDecoded,
  setPreviewPredecodeTargets,
} from '@/lib/preview-cache'
