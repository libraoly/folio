import { FolderX, ImageOff } from '@lucide/solid'
import { createEffect, createMemo, createSignal, onCleanup, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { useMessages, type AssetDTO } from '@/stores'
import {
  cornerTickRecipe,
  frostedBadgeRecipe,
  missingBadgeClass,
  missingBorderClass,
  placeholderImgClass,
  selectionOverlayClass,
  thumbImgClass,
  tileButtonClass,
  tileCheckClass,
  tileFrameClass,
} from './photo-tile.styles'
import {
  buildThumbUrl,
  evictThumbDecoded,
  isThumbDecoded,
  markThumbDecoded,
  peekThumbDecoded,
  releaseImageElement,
} from '@/lib/thumb-cache'
import { decodeThumbHashAverageColor, decodeThumbHashDataURL } from '@/lib/thumbhash'

export interface TileClickModifiers {
  shiftKey: boolean
  metaKey: boolean
  ctrlKey: boolean
}

export interface PhotoTileLabels {
  missingTitle: string
  missingBadge: string
  pickPill: string
  rejectPill: string
  ratingAria: (rating: number) => string
}

interface PhotoTileProps {
  asset: AssetDTO
  thumbhashes?: Readonly<Record<number, string>>
  left: number
  top: number
  width: number
  height: number
  animateReflow: boolean
  animateEnter: boolean
  selected: boolean
  isPrimary?: boolean
  multiSelectActive?: boolean
  showBadges: boolean
  thumbEpoch: number
  deferColdLoad?: boolean
  fastScrolling?: boolean
  isNearViewport?: boolean
  labels?: PhotoTileLabels
  draggingSource?: boolean
  retryFailedEpoch?: number
  onTileEl?: (uuid: string, el: HTMLButtonElement | null) => void
  onThumbSettled?: (url: string, ok: boolean) => void
  onSelect: (id: number, modifiers?: TileClickModifiers) => void
  onToggleSelect?: (id: number) => void
  onOpenLightbox?: (id: number) => void
}

const RAW_FORMATS = new Set(['cr3', 'raf', 'arw', 'nef', 'dng', 'cr2', 'raw'])
const PLACEHOLDER_REVEAL_MS = 48
const FADE_SETTLE_MS = 180

const topLeftTickClass = cornerTickRecipe({ corner: 'topLeft' })
const topRightTickClass = cornerTickRecipe({ corner: 'topRight' })
const bottomLeftTickClass = cornerTickRecipe({ corner: 'bottomLeft' })
const bottomRightTickClass = cornerTickRecipe({ corner: 'bottomRight' })
const formatBadgeClass = frostedBadgeRecipe({ kind: 'format' })
const triagePickPillClass = frostedBadgeRecipe({ kind: 'triagePick' })
const ratingPillClass = frostedBadgeRecipe({ kind: 'rating' })

type ThumbLoadState = 'instant' | 'pending' | 'placeholder' | 'fading' | 'failed'

function formatBadgeLabel(format: string): string {
  const lower = format.toLowerCase()
  if (lower === 'jpeg') {
    return 'JPG'
  }
  if (RAW_FORMATS.has(lower)) {
    return 'RAW'
  }
  return lower.toUpperCase() || 'IMG'
}

function resolveInitialState(baseUrl: string, src: string, deferColdLoad: boolean): ThumbLoadState {
  if (!src) {
    return 'failed'
  }
  const hit = deferColdLoad
    ? peekThumbDecoded(baseUrl) || (src !== baseUrl && peekThumbDecoded(src))
    : isThumbDecoded(baseUrl) || (src !== baseUrl && isThumbDecoded(src))
  if (hit) {
    return 'instant'
  }
  return deferColdLoad ? 'placeholder' : 'pending'
}

function ThumbImg(props: {
  src: string
  alt: string
  decoding: 'sync' | 'async'
  fetchPriority?: 'high' | 'low' | 'auto'
  loaded: boolean
  fade: boolean
  onRef: (el: HTMLImageElement | undefined) => void
  onLoad: (e: Event & { currentTarget: HTMLImageElement }) => void
  onError: (e: Event & { currentTarget: HTMLImageElement }) => void
}) {
  let el: HTMLImageElement | undefined
  onCleanup(() => {
    releaseImageElement(el)
    if (el) {
      props.onRef(undefined)
      el = undefined
    }
  })
  return (
    <img
      ref={(node) => {
        el = node
        props.onRef(node)
      }}
      src={props.src}
      alt={props.alt}
      loading="eager"
      decoding={props.decoding}
      fetchpriority={props.fetchPriority}
      draggable="false"
      data-loaded={props.loaded ? 'true' : 'false'}
      data-fade={props.fade ? 'true' : 'false'}
      onLoad={props.onLoad}
      onError={props.onError}
      class={thumbImgClass}
    />
  )
}

export function PhotoTile(props: PhotoTileProps) {
  const fallbackMessages = useMessages()
  const labels = (): PhotoTileLabels => props.labels ?? fallbackMessages().grid
  const baseThumbSrc = createMemo(() => buildThumbUrl(props.asset.thumbUrl, props.thumbEpoch))
  const [retryState, setRetryState] = createSignal<{ base: string; count: number }>({
    base: '',
    count: 0,
  })
  const activeRetryCount = () => {
    const base = baseThumbSrc()
    const state = retryState()
    return state.base === base ? state.count : 0
  }
  const thumbSrc = createMemo(() => {
    const base = baseThumbSrc()
    const retry = activeRetryCount()
    if (!base || retry <= 0) {
      return base
    }
    return base.includes('?') ? `${base}&r=${retry}` : `${base}?r=${retry}`
  })
  const [loadState, setLoadState] = createSignal<ThumbLoadState>(
    untrack(() => resolveInitialState(baseThumbSrc(), thumbSrc(), Boolean(props.deferColdLoad))),
  )

  const isImgLoaded = () => loadState() === 'instant' || loadState() === 'fading'
  const isImgFailed = () => loadState() === 'failed'
  const shouldFade = () => loadState() === 'placeholder' || loadState() === 'fading'
  const showPlaceholder = () => loadState() === 'placeholder' || loadState() === 'fading' || loadState() === 'failed'
  const shouldRenderImg = () => Boolean(!isImgFailed() && thumbSrc() && (isImgLoaded() || !props.deferColdLoad))
  const isFastScrolling = () => props.fastScrolling ?? Boolean(props.deferColdLoad)

  const placeholderUrl = createMemo(() => {
    if (!showPlaceholder()) {
      return null
    }
    if (isFastScrolling() && props.isNearViewport === false) {
      return null
    }
    const hash = props.thumbhashes?.[props.asset.id] || props.asset.thumbhash
    return decodeThumbHashDataURL(hash)
  })
  const fastPlaceholderBg = createMemo(() => {
    if (!showPlaceholder() || !isFastScrolling() || props.isNearViewport !== false) {
      return undefined
    }
    const hash = props.thumbhashes?.[props.asset.id] || props.asset.thumbhash
    return decodeThumbHashAverageColor(hash) ?? undefined
  })
  const badgeLabel = createMemo(() => formatBadgeLabel(props.asset.format))
  const isRoutineJpg = () => badgeLabel() === 'JPG'
  const isMissing = () => props.asset.status === 'missing'
  const isRejected = () => props.asset.pickStatus === 'reject'
  const showCornerBadges = () => props.width >= 110 && props.height >= 110

  let imgEl: HTMLImageElement | undefined
  let placeholderTimer: ReturnType<typeof setTimeout> | undefined
  let settleFadeTimer: ReturnType<typeof setTimeout> | undefined

  const clearPlaceholderTimer = () => {
    if (placeholderTimer !== undefined) {
      clearTimeout(placeholderTimer)
      placeholderTimer = undefined
    }
  }

  const clearSettleFadeTimer = () => {
    if (settleFadeTimer !== undefined) {
      clearTimeout(settleFadeTimer)
      settleFadeTimer = undefined
    }
  }

  const clearTimers = () => {
    clearPlaceholderTimer()
    clearSettleFadeTimer()
  }

  const tileUuid = untrack(() => props.asset.uuid)

  onCleanup(() => {
    clearTimers()
    props.onTileEl?.(tileUuid, null)
  })

  const assetStatus = createMemo(() => props.asset.status)
  const retryFailedEpoch = createMemo(() => props.retryFailedEpoch ?? 0)
  const loadInput = createMemo(() => ({ base: baseThumbSrc(), src: thumbSrc(), defer: Boolean(props.deferColdLoad) }), {
    equals: (a, b) => a.base === b.base && a.src === b.src && a.defer === b.defer,
  })

  const bumpRetryIfFailed = () => {
    if (untrack(loadState) !== 'failed') {
      return
    }
    const base = untrack(baseThumbSrc)
    if (!base) {
      return
    }
    setRetryState((prev) => ({
      base,
      count: (prev.base === base ? prev.count : 0) + 1,
    }))
  }

  createEffect(
    () => assetStatus(),
    (status) => {
      if (status === 'online') {
        bumpRetryIfFailed()
      }
    },
    { defer: true },
  )

  createEffect(
    () => retryFailedEpoch(),
    () => {
      bumpRetryIfFailed()
    },
    { defer: true },
  )

  createEffect(
    () => loadInput(),
    ({ base, src, defer }, prev) => {
      clearPlaceholderTimer()
      if (!src) {
        clearSettleFadeTimer()
        setLoadState('failed')
        return clearPlaceholderTimer
      }
      let currentState = untrack(loadState)
      if (prev !== undefined && prev.src !== src) {
        clearSettleFadeTimer()
        currentState = resolveInitialState(base, src, defer)
        setLoadState(currentState)
      }
      if (currentState === 'instant' || currentState === 'fading') {
        return clearPlaceholderTimer
      }
      if (defer && currentState === 'pending') {
        setLoadState('placeholder')
        return clearPlaceholderTimer
      }
      if (defer) {
        return clearPlaceholderTimer
      }
      if (isThumbDecoded(base) || isThumbDecoded(src)) {
        setLoadState('instant')
        props.onThumbSettled?.(base, true)
        return clearPlaceholderTimer
      }
      if (imgEl && imgEl.getAttribute('src') === src && imgEl.complete && imgEl.naturalWidth > 0) {
        markThumbDecoded(base)
        if (src !== base) {
          markThumbDecoded(src)
        }
        setLoadState('instant')
        props.onThumbSettled?.(base, true)
        return clearPlaceholderTimer
      }
      if (currentState === 'pending') {
        placeholderTimer = setTimeout(() => {
          placeholderTimer = undefined
          if (untrack(loadState) === 'pending') {
            setLoadState('placeholder')
          }
        }, PLACEHOLDER_REVEAL_MS)
      }
      return clearPlaceholderTimer
    },
  )

  return (
    <button
      type="button"
      ref={(el) => {
        props.onTileEl?.(tileUuid, el)
      }}
      data-photo-tile="true"
      data-asset-id={props.asset.id}
      data-selected={props.selected ? 'true' : 'false'}
      data-primary={props.isPrimary ? 'true' : 'false'}
      data-multi-active={props.multiSelectActive ? 'true' : 'false'}
      data-missing={isMissing() ? 'true' : 'false'}
      data-rejected={isRejected() ? 'true' : 'false'}
      data-drag-source={props.draggingSource ? 'true' : 'false'}
      data-reflow={props.animateReflow ? 'true' : 'false'}
      data-enter={props.animateEnter ? 'true' : 'false'}
      aria-label={props.asset.filename}
      aria-pressed={props.selected ? 'true' : 'false'}
      onClick={(e) =>
        props.onSelect(props.asset.id, {
          shiftKey: e.shiftKey,
          metaKey: e.metaKey,
          ctrlKey: e.ctrlKey,
        })
      }
      onDblClick={() => props.onOpenLightbox?.(props.asset.id)}
      style={{
        transform: props.animateReflow
          ? `translate3d(${props.left}px, ${props.top}px, 0)`
          : `translate(${props.left}px, ${props.top}px)`,
        width: `${props.width}px`,
        height: `${props.height}px`,
      }}
      class={tileButtonClass}
    >
      <div
        data-tile-frame="true"
        style={fastPlaceholderBg() ? { 'background-color': fastPlaceholderBg() } : undefined}
        class={tileFrameClass}
      >
        <Show when={placeholderUrl()}>
          {(url) => (
            <img src={url()} alt="" aria-hidden="true" draggable="false" decoding="sync" class={placeholderImgClass} />
          )}
        </Show>

        <Show when={shouldRenderImg()}>
          <ThumbImg
            src={thumbSrc()}
            alt={props.asset.filename}
            decoding={loadState() === 'instant' ? 'sync' : 'async'}
            fetchPriority={props.isNearViewport ? 'high' : 'low'}
            loaded={isImgLoaded()}
            fade={shouldFade()}
            onRef={(el) => {
              imgEl = el
            }}
            onLoad={(e) => {
              const src = thumbSrc()
              const base = baseThumbSrc()
              if (e.currentTarget.getAttribute('src') !== src) {
                return
              }
              clearTimers()
              markThumbDecoded(base)
              if (src !== base) {
                markThumbDecoded(src)
              }
              const current = untrack(loadState)
              if (current === 'placeholder') {
                setLoadState('fading')
                settleFadeTimer = setTimeout(() => {
                  settleFadeTimer = undefined
                  if (untrack(loadState) === 'fading') {
                    setLoadState('instant')
                  }
                }, FADE_SETTLE_MS)
              } else if (current !== 'instant') {
                setLoadState('instant')
              }
              props.onThumbSettled?.(base, true)
            }}
            onError={(e) => {
              const src = thumbSrc()
              const base = baseThumbSrc()
              if (e.currentTarget.getAttribute('src') !== src) {
                return
              }
              clearTimers()
              imgEl = undefined
              evictThumbDecoded(base)
              if (src !== base) {
                evictThumbDecoded(src)
              }
              setLoadState('failed')
              props.onThumbSettled?.(base, false)
            }}
          />
        </Show>

        <Show when={isImgFailed() && !isMissing()}>
          <div
            aria-hidden="true"
            class={css({
              position: 'absolute',
              inset: '0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'fg.muted',
              pointerEvents: 'none',
            })}
          >
            <ImageOff size={18} />
          </div>
        </Show>

        <Show when={props.selected}>
          <div aria-hidden="true" data-selection-overlay="true" class={selectionOverlayClass}>
            <Show when={props.isPrimary ?? true}>
              <span data-corner-tick="top-left" class={topLeftTickClass} />
              <span data-corner-tick="top-right" class={topRightTickClass} />
              <span data-corner-tick="bottom-left" class={bottomLeftTickClass} />
              <span data-corner-tick="bottom-right" class={bottomRightTickClass} />
            </Show>
          </div>
        </Show>

        <span
          data-tile-check="true"
          aria-hidden="true"
          class={tileCheckClass}
          onClick={(e) => {
            e.stopPropagation()
            if (props.onToggleSelect) {
              props.onToggleSelect(props.asset.id)
            } else {
              props.onSelect(props.asset.id, { shiftKey: false, metaKey: true, ctrlKey: false })
            }
          }}
          onDblClick={(e) => e.stopPropagation()}
        />

        <Show when={isMissing() && !isFastScrolling()}>
          <>
            <div aria-hidden="true" class={missingBorderClass} />
            <span class={missingBadgeClass} title={labels().missingTitle}>
              <FolderX size={12} />
              <span>{labels().missingBadge}</span>
            </span>
          </>
        </Show>

        <Show when={props.showBadges && showCornerBadges() && !isFastScrolling()}>
          <span data-routine={isRoutineJpg() ? 'true' : 'false'} class={formatBadgeClass}>
            {badgeLabel()}
          </span>
        </Show>

        <Show
          when={
            (props.asset.pickStatus === 'pick' || props.asset.pickStatus === 'reject') &&
            showCornerBadges() &&
            !isFastScrolling()
          }
        >
          <span data-tone={props.asset.pickStatus} class={triagePickPillClass}>
            {props.asset.pickStatus === 'pick' ? labels().pickPill : labels().rejectPill}
          </span>
        </Show>

        <Show when={props.asset.rating > 0 && showCornerBadges() && !isFastScrolling()}>
          <span class={ratingPillClass} aria-label={labels().ratingAria(props.asset.rating)}>
            {'★'.repeat(Math.min(5, props.asset.rating))}
          </span>
        </Show>
      </div>
    </button>
  )
}
