import { FolderX } from '@lucide/solid'
import { createMemo, For, onCleanup, onSettled, Show } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { css } from 'styled-system/css'
import type { TileClickModifiers } from '@/features/grid'
import type { FrameTemplate } from '@/lib/export-template'
import { middleTruncate } from '@/lib/text'
import { buildThumbUrl, releaseImageElement } from '@/lib/thumb-cache'
import { decodeThumbHashDataURL } from '@/lib/thumbhash'
import type { AssetDTO } from '@/platform/bindings'

export interface CollectionGalleryWallProps {
  assets: readonly AssetDTO[]
  selectedAssetIds: ReadonlySet<number>
  thumbEpoch: number
  frameTemplate: FrameTemplate
  topInset?: number
  bottomInset?: number
  header?: JSX.Element
  onScrolledChange?: (scrolled: boolean) => void
  onSelectAsset: (id: number | null, modifiers?: TileClickModifiers) => void
  onOpenLightbox?: (id: number) => void
}

const scrollRootClass = css({
  flex: '1',
  minW: '0',
  minH: '0',
  h: 'full',
  overflowY: 'auto',
  overflowX: 'hidden',
  bg: 'bg.canvas',
})

const wallGridClass = css({
  display: 'grid',
  gap: '6',
  px: '6',
  pt: '4',
  pb: '8',
  alignItems: 'center',
  gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
})

const wallItemBtnClass = css({
  position: 'relative',
  bg: 'transparent',
  border: 'none',
  p: '0',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '2',
  cursor: 'pointer',
  userSelect: 'none',
  textAlign: 'center',
  outline: 'none',
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    borderRadius: 'control',
  },
  "&[data-rejected='true']": {
    opacity: 0.42,
  },
})

const frameSurfaceClass = css({
  position: 'relative',
  w: 'full',
  overflow: 'hidden',
  borderRadius: 'photo',
  transitionProperty: 'transform, box-shadow',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  'button:active &': {
    transform: 'scale(0.985)',
  },
  "&[data-selected='true']": {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '0.5',
  },
  "&[data-template='classic']": {
    bg: 'swatch.paper',
    color: 'swatch.darkroom',
    p: '4',
    pb: '6',
    borderRadius: 'photo',
    boxShadow: 'float',
    border: 'subtle',
  },
  "&[data-template='gallery']": {
    bg: 'swatch.warm',
    color: 'swatch.darkroom',
    p: '6',
    pb: '6',
    borderRadius: 'none',
    boxShadow: 'float',
    border: 'subtle',
  },
  "&[data-template='darkroom']": {
    bg: 'swatch.darkroom',
    color: 'swatch.paper',
    p: '4',
    pb: '6',
    borderRadius: 'photo',
    boxShadow: 'float',
    border: 'subtle',
  },
  "&[data-template='instant']": {
    bg: 'swatch.paper',
    color: 'swatch.darkroom',
    p: '3',
    pb: '8',
    borderRadius: 'photo',
    boxShadow: 'float',
    border: 'subtle',
  },
  "&[data-template='none']": {
    bg: 'bg.raised',
    boxShadow: 'subtle',
  },
  _motionReduce: {
    transitionDuration: 'instant',
    'button:active &': {
      transform: 'none',
    },
  },
})

const photoMatInnerClass = css({
  position: 'relative',
  w: 'full',
  overflow: 'hidden',
  bg: 'bg.raised',
  borderRadius: 'photo',
})

const captionLineClass = css({
  textStyle: 'meta',
  color: 'fg.secondary',
  maxW: 'full',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
})

function WallThumbImg(props: { src: string; alt: string }) {
  let imgEl: HTMLImageElement | undefined
  onCleanup(() => {
    releaseImageElement(imgEl)
    imgEl = undefined
  })
  return (
    <img
      ref={(el) => {
        imgEl = el
      }}
      src={props.src}
      alt={props.alt}
      loading="lazy"
      decoding="async"
      draggable="false"
      class={css({
        position: 'relative',
        w: 'full',
        h: 'full',
        objectFit: 'cover',
        display: 'block',
      })}
    />
  )
}

export function CollectionGalleryWall(props: CollectionGalleryWallProps) {
  let scrollEl: HTMLDivElement | undefined

  onSettled(() => {
    const el = scrollEl
    if (!el) {
      return
    }
    const handleScroll = () => {
      props.onScrolledChange?.(el.scrollTop > 2)
    }
    el.addEventListener('scroll', handleScroll, { passive: true })
    handleScroll()
    return () => {
      el.removeEventListener('scroll', handleScroll)
      props.onScrolledChange?.(false)
    }
  })

  return (
    <div
      ref={(el) => {
        scrollEl = el
      }}
      data-gallery-wall="true"
      data-theme-surface="true"
      class={scrollRootClass}
      style={{
        'padding-top': `${props.topInset ?? 0}px`,
        'padding-bottom': `${props.bottomInset ?? 0}px`,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          props.onSelectAsset(null)
        }
      }}
    >
      <Show when={props.header}>{(hdr) => <div class={css({ px: '6' })}>{hdr()}</div>}</Show>

      <div class={wallGridClass}>
        <For each={props.assets} keyed={(a) => a.id}>
          {(asset) => {
            const thumbUrl = createMemo(() => buildThumbUrl(asset().thumbUrl, props.thumbEpoch))
            const placeholderUrl = createMemo(() => decodeThumbHashDataURL(asset().thumbhash))
            const selected = createMemo(() => props.selectedAssetIds.has(asset().id))
            const aspect = createMemo(() => {
              const w = asset().width || 3
              const h = asset().height || 2
              return `${w} / ${h}`
            })

            return (
              <button
                type="button"
                data-photo-tile="true"
                data-asset-id={asset().id}
                data-selected={selected() ? 'true' : 'false'}
                data-rejected={asset().pickStatus === 'reject' ? 'true' : 'false'}
                aria-label={asset().filename}
                aria-pressed={selected() ? 'true' : 'false'}
                class={wallItemBtnClass}
                onClick={(e) =>
                  props.onSelectAsset(asset().id, {
                    shiftKey: e.shiftKey,
                    metaKey: e.metaKey,
                    ctrlKey: e.ctrlKey,
                    altKey: e.altKey,
                  })
                }
                onDblClick={() => props.onOpenLightbox?.(asset().id)}
              >
                <div
                  class={frameSurfaceClass}
                  data-template={props.frameTemplate}
                  data-selected={selected() ? 'true' : 'false'}
                >
                  <div class={photoMatInnerClass} style={{ 'aspect-ratio': aspect() }}>
                    <Show when={placeholderUrl()}>
                      {(ph) => (
                        <img
                          src={ph()}
                          alt=""
                          aria-hidden="true"
                          draggable="false"
                          class={css({
                            position: 'absolute',
                            inset: '0',
                            w: 'full',
                            h: 'full',
                            objectFit: 'cover',
                            pointerEvents: 'none',
                          })}
                        />
                      )}
                    </Show>
                    <Show
                      when={asset().status === 'online' && thumbUrl()}
                      fallback={
                        <div
                          class={css({
                            position: 'absolute',
                            inset: '0',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: 'fg.muted',
                          })}
                        >
                          <FolderX size={20} />
                        </div>
                      }
                    >
                      {(src) => <WallThumbImg src={src()} alt={asset().filename} />}
                    </Show>
                  </div>
                </div>
                <span class={captionLineClass}>{middleTruncate(asset().filename, 30)}</span>
              </button>
            )
          }}
        </For>
      </div>
    </div>
  )
}
