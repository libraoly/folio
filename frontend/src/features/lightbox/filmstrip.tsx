import { createEffect, createMemo, createProjection, createSignal, For, onCleanup, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { buildThumbUrl, peekThumbDecoded, releaseImageElement } from '@/lib/thumb-cache'
import { decodeThumbHashDataURL } from '@/lib/thumbhash'
import type { AssetDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'
import { computeFilmstripLayout, computeFilmstripScrollTarget, findVisibleFilmstripRange } from './filmstrip-layout'

export interface FilmstripProps {
  assets: readonly AssetDTO[]
  activeAssetId: number
  thumbEpoch: number
  hidden?: boolean
  onSelectAsset: (assetId: number) => void
}

const stripWrapperClass = css({
  flexShrink: 0,
  px: '4',
  pb: '3',
  display: 'flex',
  justifyContent: 'center',
  pointerEvents: 'none',
  "&[data-hidden='true']": {
    display: 'none',
  },
})

const stripRootClass = css({
  h: 'filmstrip',
  maxW: 'full',
  px: '2.5',
  bg: 'bg.float',
  border: 'floatTop',
  borderRadius: 'panel',
  boxShadow: 'float',
  overflowX: 'auto',
  overflowY: 'hidden',
  display: 'flex',
  alignItems: 'center',
  pointerEvents: 'auto',
  opacity: 1,
  transitionProperty: 'opacity',
  transitionDuration: 'panel',
  transitionTimingFunction: 'out',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': {
    display: 'none',
  },
  "&[data-idle='true']": {
    opacity: 0.45,
  },
  _hover: {
    opacity: 1,
  },
  _focusWithin: {
    opacity: 1,
  },
  _motionReduce: {
    transitionDuration: 'instant',
  },
})

const stripTrackClass = css({
  position: 'relative',
  h: 'filmstripThumbH',
  flexShrink: 0,
})

const thumbBtnClass = css({
  position: 'absolute',
  top: '0',
  h: 'filmstripThumbH',
  p: '0',
  border: 'none',
  borderRadius: 'photo',
  overflow: 'hidden',
  bg: 'bg.fill',
  cursor: 'pointer',
  opacity: 0.62,
  transitionProperty: 'opacity, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    opacity: 0.9,
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '0.5',
    opacity: 1,
  },
  "&[data-active='true']": {
    opacity: 1,
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '0.5',
  },
  _motionReduce: {
    transitionDuration: 'instant',
  },
})

const thumbImgClass = css({
  w: 'full',
  h: 'full',
  objectFit: 'cover',
  display: 'block',
  pointerEvents: 'none',
})

const pickDotClass = css({
  position: 'absolute',
  top: '1',
  right: '1',
  w: 'dot',
  h: 'dot',
  borderRadius: 'full',
  pointerEvents: 'none',
  "&[data-tone='pick']": {
    bg: 'status.pick',
  },
  "&[data-tone='reject']": {
    bg: 'status.reject',
  },
})

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function sameLayoutGeometry(a: readonly AssetDTO[], b: readonly AssetDTO[]): boolean {
  if (a === b) {
    return true
  }
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id || a[i].uuid !== b[i].uuid || a[i].width !== b[i].width || a[i].height !== b[i].height) {
      return false
    }
  }
  return true
}

function FilmstripThumbImg(props: { src: string; alt: string }) {
  let imgEl: HTMLImageElement | undefined
  onCleanup(() => {
    releaseImageElement(imgEl)
    imgEl = undefined
  })
  return (
    <img
      ref={(node) => {
        imgEl = node
      }}
      src={props.src}
      alt={props.alt}
      class={thumbImgClass}
      draggable="false"
      decoding="async"
    />
  )
}

export function Filmstrip(props: FilmstripProps) {
  const m = useMessages()
  let scrollEl: HTMLDivElement | undefined
  let lastCenteredAssetId: number | null = null

  const [scrollLeft, setScrollLeft] = createSignal(0)
  const [viewportWidth, setViewportWidth] = createSignal(800)
  const [idleDimmed, setIdleDimmed] = createSignal(false)
  let idleTimer: number | null = null

  const bumpIdle = () => {
    setIdleDimmed(false)
    if (idleTimer !== null) {
      window.clearTimeout(idleTimer)
    }
    idleTimer = window.setTimeout(() => {
      idleTimer = null
      setIdleDimmed(true)
    }, 3000)
  }

  onCleanup(() => {
    if (idleTimer !== null) {
      window.clearTimeout(idleTimer)
      idleTimer = null
    }
  })

  createEffect(
    () => ({ id: props.activeAssetId, hidden: Boolean(props.hidden) }),
    ({ hidden }) => {
      if (hidden) {
        if (idleTimer !== null) {
          window.clearTimeout(idleTimer)
          idleTimer = null
        }
        setIdleDimmed(false)
        return
      }
      bumpIdle()
    },
  )

  const layoutAssets = createMemo(() => props.assets, { equals: sameLayoutGeometry })
  const layout = createMemo(() => computeFilmstripLayout(layoutAssets()))

  let prevActiveId: number | null = null
  const activeMap = createProjection<Record<number, boolean>>((draft) => {
    const nextId = props.activeAssetId
    if (prevActiveId !== null && prevActiveId !== nextId) {
      delete draft[prevActiveId]
    }
    draft[nextId] = true
    prevActiveId = nextId
  }, {})

  const visibleItems = createMemo(() => {
    const currentLayout = layout()
    const range = findVisibleFilmstripRange(currentLayout.items, scrollLeft(), viewportWidth())
    if (range.end < range.start) {
      return []
    }
    return currentLayout.items.slice(range.start, range.end + 1)
  })

  onSettled(() => {
    if (!scrollEl) {
      return
    }
    let rafId: number | null = null
    const syncViewport = () => {
      if (scrollEl && scrollEl.clientWidth > 0) {
        setViewportWidth(scrollEl.clientWidth)
      }
    }
    syncViewport()

    const handleScroll = () => {
      if (rafId !== null) {
        return
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        if (scrollEl) {
          setScrollLeft(scrollEl.scrollLeft)
        }
      })
    }

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncViewport()
          })
        : null
    observer?.observe(scrollEl)
    scrollEl.addEventListener('scroll', handleScroll, { passive: true })

    return () => {
      lastCenteredAssetId = null
      scrollEl?.removeEventListener('scroll', handleScroll)
      observer?.disconnect()
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
      }
    }
  })

  createEffect(
    () => ({ activeId: props.activeAssetId, hidden: Boolean(props.hidden), vw: viewportWidth(), layout: layout() }),
    (next) => {
      if (next.hidden || !scrollEl) {
        return
      }
      const idx = next.layout.indexById.get(next.activeId)
      if (idx === undefined) {
        return
      }
      const item = next.layout.items[idx]
      const effectiveVw = scrollEl.clientWidth > 0 ? scrollEl.clientWidth : next.vw
      const targetLeft = computeFilmstripScrollTarget(item, effectiveVw, next.layout.totalWidth)
      const isAssetChange = lastCenteredAssetId !== null && lastCenteredAssetId !== next.activeId
      const instant = !isAssetChange || prefersReducedMotion()
      lastCenteredAssetId = next.activeId
      if (typeof scrollEl.scrollTo === 'function') {
        scrollEl.scrollTo({
          left: targetLeft,
          behavior: instant ? 'auto' : 'smooth',
        })
      } else {
        scrollEl.scrollLeft = targetLeft
      }
      setScrollLeft(targetLeft)
    },
  )

  return (
    <div data-hidden={props.hidden ? 'true' : 'false'} inert={props.hidden} class={stripWrapperClass}>
      <div
        ref={(el) => {
          scrollEl = el
        }}
        role="region"
        aria-label={m().lightbox.filmstripAria}
        data-theme-surface="true"
        data-hidden={props.hidden ? 'true' : 'false'}
        data-idle={idleDimmed() ? 'true' : 'false'}
        class={stripRootClass}
        onPointerMove={bumpIdle}
        onWheel={(e) => {
          bumpIdle()
          if (scrollEl && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            scrollEl.scrollLeft += e.deltaY
            e.preventDefault()
          }
        }}
      >
        <div class={stripTrackClass} style={{ width: `${layout().totalWidth}px` }}>
          <For each={visibleItems()} keyed={(item) => item.asset.uuid}>
            {(item) => {
              const liveAsset = () => props.assets[item().index] ?? item().asset
              const isActive = () => Boolean(activeMap[liveAsset().id])
              const thumbUrl = createMemo(() => buildThumbUrl(liveAsset().thumbUrl, props.thumbEpoch))
              const placeholderUrl = createMemo(() => {
                const url = thumbUrl()
                if (url && peekThumbDecoded(url)) {
                  return null
                }
                return decodeThumbHashDataURL(liveAsset().thumbhash)
              })

              return (
                <button
                  type="button"
                  class={thumbBtnClass}
                  aria-label={liveAsset().filename}
                  aria-current={isActive() ? 'true' : undefined}
                  data-active={isActive() ? 'true' : 'false'}
                  style={{
                    left: `${item().left}px`,
                    width: `${item().width}px`,
                    'background-image': placeholderUrl() ? `url("${placeholderUrl()}")` : undefined,
                    'background-size': 'cover',
                    'background-position': 'center',
                  }}
                  onClick={() => props.onSelectAsset(liveAsset().id)}
                >
                  <Show when={liveAsset().status === 'online' && thumbUrl()}>
                    {(src) => <FilmstripThumbImg src={src()} alt={liveAsset().filename} />}
                  </Show>
                  <Show when={liveAsset().pickStatus === 'pick' || liveAsset().pickStatus === 'reject'}>
                    <span class={pickDotClass} data-tone={liveAsset().pickStatus} aria-hidden="true" />
                  </Show>
                </button>
              )
            }}
          </For>
        </div>
      </div>
    </div>
  )
}
