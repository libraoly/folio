import { FolderX } from '@lucide/solid'
import { createEffect, createMemo, createSignal, onCleanup, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import type { AssetDTO } from '@/stores'
import { abortImageLoad, buildThumbUrl, evictThumbDecoded, isThumbDecoded, markThumbDecoded } from './thumbCache'
import { decodeThumbHashDataURL } from './thumbhash'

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
  showBadges: boolean
  thumbEpoch: number
  deferColdLoad?: boolean
  fastScrolling?: boolean
  retryFailedEpoch?: number
  onTileEl?: (uuid: string, el: HTMLButtonElement | null) => void
  onThumbSettled?: (url: string, ok: boolean) => void
  onSelect: (id: number) => void
  onOpenLightbox?: (id: number) => void
}

const RAW_FORMATS = new Set(['cr3', 'raf', 'arw', 'nef', 'dng', 'cr2', 'raw'])
const PLACEHOLDER_REVEAL_MS = 48
const FADE_SETTLE_MS = 180

type ThumbLoadState = 'instant' | 'pending' | 'placeholder' | 'fading' | 'failed'

const tileButtonClass = css({
  position: 'absolute',
  top: '0',
  left: '0',
  transformOrigin: 'top left',
  p: '0',
  bg: 'transparent',
  borderRadius: 'photo',
  border: 'none',
  overflow: 'hidden',
  contain: 'strict',
  cursor: 'pointer',
  userSelect: 'none',
  opacity: 1,
  "&[data-enter='true']": {
    transitionProperty: 'opacity',
    transitionDuration: 'popover',
    transitionTimingFunction: 'out',
    _starting: {
      opacity: 0,
    },
  },
  "&[data-rejected='true']": {
    opacity: 0.42,
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
  _motionReduce: {
    "&[data-enter='true']": {
      transitionProperty: 'opacity',
      transitionDuration: 'press',
      transitionTimingFunction: 'out',
    },
  },
})

const tileFrameClass = css({
  position: 'relative',
  w: 'full',
  h: 'full',
  bg: 'bg.raised',
  borderRadius: 'photo',
  overflow: 'hidden',
  transitionProperty: 'transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  'button:active &': {
    transform: 'scale(0.985)',
  },
  _motionReduce: {
    transitionDuration: 'instant',
    'button:active &': {
      transform: 'none',
    },
  },
})

const placeholderImgClass = css({
  position: 'absolute',
  inset: '0',
  w: 'full',
  h: 'full',
  objectFit: 'cover',
  pointerEvents: 'none',
})

const thumbImgClass = css({
  position: 'relative',
  display: 'block',
  w: 'full',
  h: 'full',
  objectFit: 'cover',
  opacity: 0,
  transform: 'none',
  transitionProperty: 'opacity, transform',
  transitionDuration: 'instant',
  transitionTimingFunction: 'out',
  pointerEvents: 'none',
  "&[data-fade='true']": {
    transitionDuration: 'popover',
  },
  "&[data-fade='true'][data-loaded='false']": {
    transform: 'scale(1.015)',
  },
  "&[data-fade='true'][data-loaded='true']": {
    transform: 'scale(1)',
  },
  "&[data-loaded='true']": {
    opacity: 1,
  },
  _motionReduce: {
    transitionProperty: 'opacity',
    "&[data-fade='true'][data-loaded='false']": {
      transform: 'none',
    },
    "&[data-fade='true'][data-loaded='true']": {
      transform: 'none',
    },
  },
})

const selectionOverlayClass = css({
  position: 'absolute',
  inset: '0',
  borderRadius: 'photo',
  borderStyle: 'solid',
  borderWidth: 'selection',
  borderColor: 'accent.default',
  pointerEvents: 'none',
})

const topLeftTickClass = css({
  position: 'absolute',
  top: '1.5',
  left: '1.5',
  w: 'cornerTick',
  h: 'cornerTick',
  borderTopWidth: 'hairline',
  borderTopStyle: 'solid',
  borderLeftWidth: 'hairline',
  borderLeftStyle: 'solid',
  borderColor: 'accent.default',
  opacity: 0.88,
})

const topRightTickClass = css({
  position: 'absolute',
  top: '1.5',
  right: '1.5',
  w: 'cornerTick',
  h: 'cornerTick',
  borderTopWidth: 'hairline',
  borderTopStyle: 'solid',
  borderRightWidth: 'hairline',
  borderRightStyle: 'solid',
  borderColor: 'accent.default',
  opacity: 0.88,
})

const bottomLeftTickClass = css({
  position: 'absolute',
  bottom: '1.5',
  left: '1.5',
  w: 'cornerTick',
  h: 'cornerTick',
  borderBottomWidth: 'hairline',
  borderBottomStyle: 'solid',
  borderLeftWidth: 'hairline',
  borderLeftStyle: 'solid',
  borderColor: 'accent.default',
  opacity: 0.88,
})

const bottomRightTickClass = css({
  position: 'absolute',
  bottom: '1.5',
  right: '1.5',
  w: 'cornerTick',
  h: 'cornerTick',
  borderBottomWidth: 'hairline',
  borderBottomStyle: 'solid',
  borderRightWidth: 'hairline',
  borderRightStyle: 'solid',
  borderColor: 'accent.default',
  opacity: 0.88,
})

const missingBorderClass = css({
  position: 'absolute',
  inset: '0',
  borderRadius: 'photo',
  border: 'warn',
  pointerEvents: 'none',
})

const missingBadgeClass = css({
  position: 'absolute',
  top: '1.5',
  left: '1.5',
  px: '1.5',
  py: '0.5',
  borderRadius: 'badge',
  bg: 'bg.badge',
  color: 'status.warn',
  textStyle: 'badge',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  pointerEvents: 'none',
})

const formatBadgeClass = css({
  position: 'absolute',
  bottom: '1.5',
  right: '1.5',
  px: '1.5',
  py: '0.5',
  borderRadius: 'badge',
  bg: 'bg.badge',
  backdropFilter: 'auto',
  backdropBlur: 'badge',
  color: 'fg.badge',
  textStyle: 'badge',
  letterSpacing: 'kicker',
  pointerEvents: 'none',
  opacity: 1,
  transitionProperty: 'opacity',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  "[data-grid-surface='true'][data-scrolling='true'] &, [data-grid-surface='true'][data-reflowing='true'] &": {
    backdropFilter: 'none',
  },
  _reducedTransparency: {
    bg: 'bg.float',
    backdropBlur: 'none',
  },
  "&[data-routine='true']": {
    opacity: 0.72,
    _canHover: {
      'button:hover &': {
        opacity: 1,
      },
    },
  },
})

const triagePickPillClass = css({
  position: 'absolute',
  top: '1.5',
  right: '1.5',
  px: '1.5',
  py: '0.5',
  borderRadius: 'badge',
  bg: 'bg.badge',
  backdropFilter: 'auto',
  backdropBlur: 'badge',
  textStyle: 'badge',
  pointerEvents: 'none',
  "[data-grid-surface='true'][data-scrolling='true'] &, [data-grid-surface='true'][data-reflowing='true'] &": {
    backdropFilter: 'none',
  },
  _reducedTransparency: {
    bg: 'bg.float',
    backdropBlur: 'none',
  },
  "&[data-tone='pick']": {
    color: 'status.pick',
  },
  "&[data-tone='reject']": {
    color: 'status.reject',
  },
})

const ratingPillClass = css({
  position: 'absolute',
  bottom: '1.5',
  left: '1.5',
  px: '1.5',
  py: '0.5',
  borderRadius: 'badge',
  bg: 'bg.badge',
  backdropFilter: 'auto',
  backdropBlur: 'badge',
  color: 'status.warn',
  textStyle: 'badge',
  letterSpacing: 'meta',
  pointerEvents: 'none',
  "[data-grid-surface='true'][data-scrolling='true'] &, [data-grid-surface='true'][data-reflowing='true'] &": {
    backdropFilter: 'none',
  },
  _reducedTransparency: {
    bg: 'bg.float',
    backdropBlur: 'none',
  },
})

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
  if (isThumbDecoded(baseUrl) || (src !== baseUrl && isThumbDecoded(src))) {
    return 'instant'
  }
  return deferColdLoad ? 'placeholder' : 'pending'
}

function ThumbImg(props: {
  src: string
  alt: string
  decoding: 'sync' | 'async'
  loaded: boolean
  fade: boolean
  onRef: (el: HTMLImageElement | undefined) => void
  onLoad: (e: Event & { currentTarget: HTMLImageElement }) => void
  onError: (e: Event & { currentTarget: HTMLImageElement }) => void
}) {
  let el: HTMLImageElement | undefined
  onCleanup(() => {
    abortImageLoad(el)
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
      data-loaded={props.loaded ? 'true' : 'false'}
      data-fade={props.fade ? 'true' : 'false'}
      onLoad={props.onLoad}
      onError={props.onError}
      class={thumbImgClass}
    />
  )
}

export function PhotoTile(props: PhotoTileProps) {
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
    const hash = props.thumbhashes?.[props.asset.id] || props.asset.thumbhash
    return decodeThumbHashDataURL(hash)
  })
  const badgeLabel = createMemo(() => formatBadgeLabel(props.asset.format))
  const isRoutineJpg = () => badgeLabel() === 'JPG'
  const isMissing = () => props.asset.status === 'missing'
  const isRejected = () => props.asset.pickStatus === 'reject'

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
      data-selected={props.selected ? 'true' : 'false'}
      data-missing={isMissing() ? 'true' : 'false'}
      data-rejected={isRejected() ? 'true' : 'false'}
      data-reflow={props.animateReflow ? 'true' : 'false'}
      data-enter={props.animateEnter ? 'true' : 'false'}
      aria-label={props.asset.filename}
      aria-pressed={props.selected ? 'true' : 'false'}
      onClick={() => props.onSelect(props.asset.id)}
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
      <div data-tile-frame="true" class={tileFrameClass}>
        {/* ThumbHash crisp placeholder underneath full thumbnail */}
        <Show when={placeholderUrl()}>
          {(url) => <img src={url()} alt="" aria-hidden="true" decoding="sync" class={placeholderImgClass} />}
        </Show>

        <Show when={shouldRenderImg()}>
          <ThumbImg
            src={thumbSrc()}
            alt={props.asset.filename}
            decoding={loadState() === 'instant' ? 'sync' : 'async'}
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

        {/* Single-selected 2px inner accent outline with optical viewfinder corner ticks */}
        <Show when={props.selected}>
          <div aria-hidden="true" data-selection-overlay="true" class={selectionOverlayClass}>
            <span data-corner-tick="top-left" class={topLeftTickClass} />
            <span data-corner-tick="top-right" class={topRightTickClass} />
            <span data-corner-tick="bottom-left" class={bottomLeftTickClass} />
            <span data-corner-tick="bottom-right" class={bottomRightTickClass} />
          </div>
        </Show>

        {/* Missing file indicator */}
        <Show when={isMissing() && !isFastScrolling()}>
          <>
            <div aria-hidden="true" class={missingBorderClass} />
            <span class={missingBadgeClass} title="Original file missing on disk">
              <FolderX size={12} />
              <span>Missing</span>
            </span>
          </>
        </Show>

        {/* Resting format corner badge toggled in 0ms via J */}
        <Show when={props.showBadges && !isFastScrolling()}>
          <span data-routine={isRoutineJpg() ? 'true' : 'false'} class={formatBadgeClass}>
            {badgeLabel()}
          </span>
        </Show>

        {/* Triage Pick / Reject pill and star rating indicator (zero SVGs on normal tiles) */}
        <Show when={(props.asset.pickStatus === 'pick' || props.asset.pickStatus === 'reject') && !isFastScrolling()}>
          <span data-tone={props.asset.pickStatus} class={triagePickPillClass}>
            {props.asset.pickStatus === 'pick' ? 'Pick' : 'Reject'}
          </span>
        </Show>

        <Show when={props.asset.rating > 0 && !isFastScrolling()}>
          <span class={ratingPillClass} aria-label={`${props.asset.rating} stars`}>
            {'★'.repeat(Math.min(5, props.asset.rating))}
          </span>
        </Show>
      </div>
    </button>
  )
}
