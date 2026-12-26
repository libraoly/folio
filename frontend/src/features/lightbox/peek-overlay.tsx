import { X } from '@lucide/solid'
import { createEffect, createMemo, createSignal, onCleanup, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { buildThumbUrl, releaseImageElement } from '@/lib/thumb-cache'
import { decodeThumbHashDataURL } from '@/lib/thumbhash'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'
import { Button } from '@/ui'

export interface PeekOverlayProps {
  asset: AssetDTO
  thumbEpoch: number
  onClose: () => void
}

const backdropClass = css({
  position: 'fixed',
  inset: '0',
  zIndex: 'lightbox',
  bg: 'bg.scrim',
  backdropFilter: 'auto',
  backdropBlur: 'badge',
  p: '8',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  opacity: 1,
  transitionProperty: 'opacity',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  _starting: {
    opacity: 0,
  },
  _reducedTransparency: {
    backdropFilter: 'none',
  },
  _motionReduce: {
    transitionDuration: 'instant',
  },
})

const frameClass = css({
  position: 'relative',
  maxW: 'full',
  maxH: 'full',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '2.5',
  opacity: 1,
  transform: 'scale(1)',
  transitionProperty: 'opacity, transform',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  _starting: {
    opacity: 0,
    transform: 'scale(0.96)',
  },
  _motionReduce: {
    transitionProperty: 'opacity',
    transitionDuration: 'instant',
    _starting: {
      opacity: 0,
      transform: 'none',
    },
  },
})

const imageBoxClass = css({
  position: 'relative',
  borderRadius: 'panel',
  overflow: 'hidden',
  boxShadow: 'float',
  border: 'floatTop',
  bg: 'bg.canvas',
  maxW: 'full',
  maxH: 'full',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
})

const imgClass = css({
  display: 'block',
  maxW: 'contentMax',
  maxH: 'cmdkMaxH',
  w: 'auto',
  h: 'auto',
  objectFit: 'contain',
  userSelect: 'none',
})

const captionBarClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  px: '3',
  py: '1',
  borderRadius: 'full',
  bg: 'bg.float',
  border: 'floatTop',
  boxShadow: 'float',
  textStyle: 'meta',
  color: 'fg.secondary',
})

export function PeekOverlay(props: PeekOverlayProps) {
  const m = useMessages()
  const [previewLoaded, setPreviewLoaded] = createSignal(false)
  let previewEl: HTMLImageElement | undefined
  let thumbEl: HTMLImageElement | undefined

  const thumbUrl = createMemo(() => buildThumbUrl(props.asset.thumbUrl, props.thumbEpoch))
  const previewUrl = createMemo(() => buildThumbUrl(props.asset.previewUrl || props.asset.thumbUrl, props.thumbEpoch))
  const thumbhashUrl = createMemo(() => decodeThumbHashDataURL(props.asset.thumbhash))

  createEffect(
    () => props.asset.id,
    () => {
      setPreviewLoaded(false)
    },
  )

  onCleanup(() => {
    releaseImageElement(previewEl)
    releaseImageElement(thumbEl)
    previewEl = undefined
    thumbEl = undefined
  })

  onSettled(() => {
    if (typeof window === 'undefined') {
      return
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.code === 'Space' || e.key === ' ') {
        e.preventDefault()
        e.stopPropagation()
        props.onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
    }
  })

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={props.asset.filename}
      data-peek-overlay="true"
      class={backdropClass}
      onClick={() => props.onClose()}
    >
      <div class={frameClass} onClick={(e) => e.stopPropagation()}>
        <div
          class={imageBoxClass}
          style={{
            'background-image': thumbhashUrl() ? `url("${thumbhashUrl()}")` : undefined,
            'background-size': 'cover',
            'background-position': 'center',
          }}
          onClick={() => props.onClose()}
        >
          <Show when={!previewLoaded() && thumbUrl()}>
            {(src) => (
              <img
                ref={(el) => {
                  thumbEl = el
                }}
                src={src()}
                alt=""
                aria-hidden="true"
                draggable="false"
                class={imgClass}
              />
            )}
          </Show>
          <Show when={previewUrl()}>
            {(src) => (
              <img
                ref={(el) => {
                  previewEl = el
                }}
                src={src()}
                alt={props.asset.filename}
                draggable="false"
                class={imgClass}
                style={{
                  position: previewLoaded() ? 'relative' : 'absolute',
                  opacity: previewLoaded() ? 1 : 0,
                }}
                onLoad={() => setPreviewLoaded(true)}
              />
            )}
          </Show>
        </div>

        <div class={captionBarClass}>
          <span class={css({ textStyle: 'control', color: 'fg.default' })}>
            {middleTruncate(props.asset.filename, 36)}
          </span>
          <Show when={props.asset.width > 0 && props.asset.height > 0}>
            <span class={css({ textStyle: 'mono', color: 'fg.muted' })}>
              {props.asset.width} × {props.asset.height}
            </span>
          </Show>
          <Button variant="ghost" size="iconXs" aria-label={m().lightbox.peekClose} onClick={() => props.onClose()}>
            <X size={12} />
          </Button>
        </div>
      </div>
    </div>
  )
}
