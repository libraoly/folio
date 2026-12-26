import { ChevronLeft, ChevronRight, Eye, FolderX, ImageOff, Layers } from '@lucide/solid'
import { createEffect, createMemo, createSignal, onCleanup, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { buildThumbUrl, releaseImageElement } from '@/lib/thumb-cache'
import { decodeThumbHashDataURL } from '@/lib/thumbhash'
import {
  buildExportPreviewUrl,
  computeCompositeExportDimensions,
  isCompositeActive,
  renderExportFilename,
  type ExportFormatId,
  type FrameOptions,
  type WatermarkOptions,
} from '@/lib/export-template'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'
import { Badge, Button, ProgressRing } from '@/ui'

export interface ExportCollectionPreview {
  title: string
  itemCount: number
  coverThumbUrl: string
  coverThumbhash: string
}

export interface ExportPreviewPaneProps {
  libraryUuid: string
  assets: readonly AssetDTO[]
  activeIndex: number
  onChangeIndex: (index: number) => void
  thumbEpoch: number
  thumbhashes: Readonly<Record<number, string>>
  format: ExportFormatId
  scalePercent: number
  filenameTemplate: string
  collectionTitle?: string
  collectionPreview?: ExportCollectionPreview | null
  missingSkippedCount: number
  watermark: WatermarkOptions
  logoId?: string
  frame: FrameOptions
  compareOriginal: boolean
  onToggleCompare: () => void
  exifFingerprint?: string
}

const paneClass = css({
  minW: '0',
  minH: '0',
  bg: 'bg.canvas',
  borderRight: 'subtle',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  _compactSidebar: {
    borderRight: 'none',
    borderBottom: 'subtle',
    minH: 'emptyStageH',
  },
})

const stageClass = css({
  position: 'relative',
  flex: '1',
  minH: '0',
  p: '4',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflow: 'hidden',
})

const imageWrapClass = css({
  position: 'relative',
  w: 'full',
  h: 'full',
  minW: '0',
  minH: '0',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
})

const previewImgClass = css({
  position: 'relative',
  maxW: 'full',
  maxH: 'full',
  objectFit: 'contain',
  borderRadius: 'photo',
  display: 'block',
  opacity: 0,
  transitionProperty: 'opacity',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  "&[data-loaded='true']": {
    opacity: 1,
  },
  "&[data-framed='true']": {
    borderRadius: 'none',
    border: 'hairline',
    boxShadow: 'float',
  },
})

const pendingOverlayImgClass = css({
  position: 'absolute',
  maxW: 'full',
  maxH: 'full',
  objectFit: 'contain',
  opacity: 0,
  pointerEvents: 'none',
})

const thumbhashImgClass = css({
  position: 'absolute',
  maxW: 'full',
  maxH: 'full',
  objectFit: 'cover',
  borderRadius: 'photo',
  pointerEvents: 'none',
})

const topOverlayClass = css({
  position: 'absolute',
  top: '3',
  left: '3',
  right: '3',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  pointerEvents: 'none',
})

const topRightClusterClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  marginLeft: 'auto',
  pointerEvents: 'auto',
})

const overlayPillClass = css({
  h: 'chip',
  px: '2.5',
  bg: 'bg.float',
  border: 'floatTop',
  borderRadius: 'full',
  boxShadow: 'float',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  textStyle: 'meta',
  color: 'fg.default',
  cursor: 'pointer',
  userSelect: 'none',
  transitionProperty: 'background-color, border-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.raised',
  },
  _active: {
    transform: 'scale(0.97)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
  _motionReduce: {
    transitionProperty: 'background-color, border-color',
    _active: {
      transform: 'none',
    },
  },
  "&[aria-pressed='true']": {
    borderColor: 'accent.default',
  },
})

const renderingPillClass = css({
  h: 'chip',
  px: '2',
  bg: 'bg.float',
  border: 'floatTop',
  borderRadius: 'full',
  boxShadow: 'float',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  textStyle: 'meta',
  color: 'fg.secondary',
})

const navOverlayWrapClass = css({
  position: 'absolute',
  bottom: '3',
  left: '0',
  right: '0',
  display: 'flex',
  justifyContent: 'center',
  pointerEvents: 'none',
})

const navOverlayClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  px: '1.5',
  py: '0.5',
  bg: 'bg.float',
  border: 'floatTop',
  borderRadius: 'full',
  boxShadow: 'float',
  pointerEvents: 'auto',
})

const counterTextClass = css({
  px: '1.5',
  textStyle: 'mono',
  fontVariantNumeric: 'tabular-nums',
  color: 'fg.secondary',
  whiteSpace: 'nowrap',
})

const footerClass = css({
  px: '3',
  py: '2.5',
  bg: 'bg.surface',
  borderTop: 'subtle',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  flexShrink: 0,
})

const metaRowClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  minW: '0',
})

const dimReadoutClass = css({
  textStyle: 'mono',
  color: 'fg.default',
  whiteSpace: 'nowrap',
})

const specTagClass = css({
  textStyle: 'mono',
  color: 'fg.muted',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
})

const filenameLineClass = css({
  textStyle: 'mono',
  color: 'fg.secondary',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

export function ExportPreviewPane(props: ExportPreviewPaneProps) {
  const m = useMessages()
  const [imageLoaded, setImageLoaded] = createSignal(false)
  const [imageFailed, setImageFailed] = createSignal(false)
  const [useFallbackThumb, setUseFallbackThumb] = createSignal(false)
  const [activeBlobUrl, setActiveBlobUrl] = createSignal('')
  const [pendingBlobUrl, setPendingBlobUrl] = createSignal('')
  const [renderingSlow, setRenderingSlow] = createSignal(false)
  const [holdingOriginal, setHoldingOriginal] = createSignal(false)
  const [headerDims, setHeaderDims] = createSignal<{ width: number; height: number } | null>(null)
  let previewImgEl: HTMLImageElement | undefined
  let coverImgEl: HTMLImageElement | undefined
  let pendingImgEl: HTMLImageElement | undefined
  let debounceTimer: ReturnType<typeof setTimeout> | undefined
  let slowTimer: ReturnType<typeof setTimeout> | undefined
  let abortCtrl: AbortController | undefined
  let requestSeq = 0
  let lastSlowKey = ''

  const currentAsset = createMemo<AssetDTO | null>(() => {
    const list = props.assets
    if (list.length === 0) {
      return null
    }
    const idx = Math.min(list.length - 1, Math.max(0, props.activeIndex))
    return list[idx] ?? null
  })

  const compositeActive = createMemo(() => isCompositeActive(props.watermark, props.frame, Boolean(props.logoId)))

  const showingOriginal = createMemo(() => props.compareOriginal || holdingOriginal())
  const livePreviewActive = createMemo(() => compositeActive() && !showingOriginal() && currentAsset() !== null)

  const staticImageUrl = createMemo(() => {
    const asset = currentAsset()
    if (!asset || asset.status !== 'online') {
      return ''
    }
    const raw = useFallbackThumb() ? asset.thumbUrl : asset.previewUrl || asset.thumbUrl
    return buildThumbUrl(raw, props.thumbEpoch)
  })

  const livePreviewSpec = createMemo(
    () => {
      if (!livePreviewActive()) {
        return null
      }
      const asset = currentAsset()
      if (!asset || !props.libraryUuid) {
        return null
      }
      const url = buildExportPreviewUrl({
        libraryUuid: props.libraryUuid,
        assetUuid: asset.uuid,
        rev: asset.rev,
        scalePercent: props.scalePercent,
        watermark: props.watermark,
        logoId: props.logoId,
        frame: props.frame,
        exifFingerprint: props.exifFingerprint,
      })
      const slowKey = `${props.watermark.text}\0${props.watermark.font}\0${props.watermark.sizePercent}\0${props.watermark.marginPercent}\0${props.watermark.opacity}\0${props.scalePercent}`
      return { url, slowKey }
    },
    {
      equals: (a, b) => a === b || (a !== null && b !== null && a.url === b.url && a.slowKey === b.slowKey),
    },
  )

  const revokeUrl = (url: string) => {
    if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(url)
    }
  }

  const clearTimersAndAbort = () => {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer)
      debounceTimer = undefined
    }
    if (slowTimer !== undefined) {
      clearTimeout(slowTimer)
      slowTimer = undefined
    }
    if (abortCtrl) {
      abortCtrl.abort()
      abortCtrl = undefined
    }
  }

  onCleanup(() => {
    clearTimersAndAbort()
    releaseImageElement(previewImgEl)
    releaseImageElement(coverImgEl)
    releaseImageElement(pendingImgEl)
    previewImgEl = undefined
    coverImgEl = undefined
    pendingImgEl = undefined
    revokeUrl(activeBlobUrl())
    revokeUrl(pendingBlobUrl())
  })

  createEffect(compositeActive, (active) => {
    if (!active) {
      const prevActive = untrack(activeBlobUrl)
      const prevPending = untrack(pendingBlobUrl)
      setActiveBlobUrl('')
      setPendingBlobUrl('')
      setHeaderDims(null)
      setRenderingSlow(false)
      revokeUrl(prevActive)
      revokeUrl(prevPending)
    }
  })

  createEffect(
    () => `${currentAsset()?.id ?? 0}:${props.collectionPreview?.coverThumbUrl ?? ''}:${props.thumbEpoch}`,
    () => {
      setImageLoaded(false)
      setImageFailed(false)
      setUseFallbackThumb(false)
      setHeaderDims(null)
      const prevActive = untrack(activeBlobUrl)
      const prevPending = untrack(pendingBlobUrl)
      setActiveBlobUrl('')
      setPendingBlobUrl('')
      revokeUrl(prevActive)
      revokeUrl(prevPending)
      queueMicrotask(() => {
        const el = previewImgEl?.isConnected ? previewImgEl : coverImgEl?.isConnected ? coverImgEl : undefined
        if (el && el.complete && el.naturalWidth > 0) {
          setImageLoaded(true)
        }
      })
    },
  )

  createEffect(
    () => livePreviewSpec(),
    (spec) => {
      clearTimersAndAbort()
      if (!spec) {
        setRenderingSlow(false)
        setHeaderDims(null)
        return
      }

      const seq = ++requestSeq
      const isContinuousEdit = lastSlowKey !== '' && lastSlowKey !== spec.slowKey
      lastSlowKey = spec.slowKey

      const startFetch = () => {
        if (seq !== requestSeq) {
          return
        }
        const ctrl = new AbortController()
        abortCtrl = ctrl
        slowTimer = setTimeout(() => {
          if (seq === requestSeq) {
            setRenderingSlow(true)
          }
        }, 160)

        void (async () => {
          try {
            const resp = await fetch(spec.url, { signal: ctrl.signal })
            if (seq !== requestSeq) {
              return
            }
            if (!resp.ok) {
              setRenderingSlow(false)
              return
            }
            const hdrW = Number(resp.headers.get('X-Folio-Export-Width'))
            const hdrH = Number(resp.headers.get('X-Folio-Export-Height'))
            const blob = await resp.blob()
            if (seq !== requestSeq) {
              return
            }
            if (Number.isFinite(hdrW) && hdrW > 0 && Number.isFinite(hdrH) && hdrH > 0) {
              setHeaderDims({ width: hdrW, height: hdrH })
            }
            const objUrl = URL.createObjectURL(blob)
            if (seq !== requestSeq) {
              revokeUrl(objUrl)
              return
            }
            const oldPending = untrack(pendingBlobUrl)
            setPendingBlobUrl(objUrl)
            if (oldPending && oldPending !== objUrl) {
              revokeUrl(oldPending)
            }
          } catch {
            // Ignore aborts and transient preview failures; prior preview stays visible.
          } finally {
            if (seq === requestSeq && slowTimer !== undefined) {
              clearTimeout(slowTimer)
              slowTimer = undefined
            }
            if (seq === requestSeq && !untrack(pendingBlobUrl)) {
              setRenderingSlow(false)
            }
          }
        })()
      }

      if (isContinuousEdit) {
        debounceTimer = setTimeout(startFetch, 80)
      } else {
        startFetch()
      }
    },
  )

  const displayedImageUrl = createMemo(() => {
    if (livePreviewActive() && activeBlobUrl()) {
      return activeBlobUrl()
    }
    return staticImageUrl()
  })

  const collectionCoverUrl = createMemo(() => {
    const cp = props.collectionPreview
    if (!cp?.coverThumbUrl) {
      return ''
    }
    return buildThumbUrl(cp.coverThumbUrl, props.thumbEpoch)
  })

  const collectionPlaceholderUrl = createMemo(() => {
    const cp = props.collectionPreview
    if (!cp?.coverThumbhash) {
      return null
    }
    return decodeThumbHashDataURL(cp.coverThumbhash)
  })

  const collectionSampleFilename = createMemo(() => {
    const cp = props.collectionPreview
    if (!cp) {
      return ''
    }
    return renderExportFilename(props.filenameTemplate, {
      filename: 'IMG_0001.jpg',
      collectionTitle: cp.title,
      index: 1,
      total: cp.itemCount,
      format: props.format,
    })
  })

  const placeholderUrl = createMemo(() => {
    const asset = currentAsset()
    if (!asset) {
      return null
    }
    const hash = props.thumbhashes[asset.id] || asset.thumbhash
    return decodeThumbHashDataURL(hash)
  })

  const outDimensions = createMemo(() => {
    const asset = currentAsset()
    if (!asset) {
      return { width: 0, height: 0, downscaled: false }
    }
    const computed = computeCompositeExportDimensions(asset.width, asset.height, props.scalePercent, props.frame)
    const hdr = livePreviewActive() ? headerDims() : null
    if (hdr && hdr.width > 0 && hdr.height > 0) {
      return { ...computed, width: hdr.width, height: hdr.height }
    }
    return computed
  })

  const frameLabels = createMemo<Record<FrameOptions['template'], string>>(() => ({
    none: '',
    classic: m().export.specFrameClassic,
    gallery: m().export.specFrameGallery,
    darkroom: m().export.specFrameDarkroom,
    instant: m().export.specFrameInstant,
  }))

  const specSummary = createMemo(() => {
    const parts = ['sRGB']
    const wmOn =
      (props.watermark.mode === 'text' && props.watermark.text.trim().length > 0) ||
      (props.watermark.mode === 'logo' && Boolean(props.logoId))
    if (wmOn) {
      parts.push(m().export.specWatermark)
    }
    if (props.frame.template !== 'none') {
      parts.push(frameLabels()[props.frame.template])
    }
    parts.push(m().export.specMetadataStripped)
    return parts.join(' · ')
  })

  const resolvedFilename = createMemo(() => {
    const asset = currentAsset()
    if (!asset) {
      return ''
    }
    return renderExportFilename(props.filenameTemplate, {
      filename: asset.filename,
      capturedAtMs: asset.capturedAt || undefined,
      collectionTitle: props.collectionTitle,
      index: props.activeIndex + 1,
      total: props.assets.length,
      format: props.format,
    })
  })

  const showFramedBorder = createMemo(() => livePreviewActive() && props.frame.template !== 'none')

  const releaseHoldOriginal = () => {
    if (holdingOriginal()) {
      setHoldingOriginal(false)
    }
  }

  return (
    <section aria-label={m().export.previewAria} class={paneClass}>
      <div
        class={stageClass}
        data-theme-surface="true"
        onPointerUp={releaseHoldOriginal}
        onPointerCancel={releaseHoldOriginal}
        onPointerLeave={releaseHoldOriginal}
      >
        <Show
          when={currentAsset()}
          fallback={
            <Show
              when={props.collectionPreview && props.collectionPreview.itemCount > 0 ? props.collectionPreview : null}
              fallback={
                <div
                  class={css({
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '2',
                    color: 'fg.muted',
                  })}
                >
                  <FolderX size={24} />
                  <span class={css({ textStyle: 'meta' })}>{m().export.noOnlineToExport}</span>
                </div>
              }
            >
              {(cp) => (
                <Show
                  when={collectionCoverUrl()}
                  fallback={
                    <div
                      class={css({
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '2',
                        color: 'fg.muted',
                      })}
                    >
                      <Layers size={28} />
                      <span class={css({ textStyle: 'meta', color: 'fg.secondary' })}>
                        {middleTruncate(cp().title, 36)}
                      </span>
                    </div>
                  }
                >
                  {(url) => {
                    let localCoverEl: HTMLImageElement | undefined
                    let disposed = false
                    onCleanup(() => {
                      disposed = true
                      releaseImageElement(localCoverEl)
                      if (coverImgEl === localCoverEl) {
                        coverImgEl = undefined
                      }
                      localCoverEl = undefined
                    })
                    return (
                      <div class={imageWrapClass}>
                        <Show when={!imageLoaded() ? collectionPlaceholderUrl() : null}>
                          {(ph) => <img src={ph()} alt="" aria-hidden="true" class={thumbhashImgClass} />}
                        </Show>
                        <img
                          ref={(el) => {
                            localCoverEl = el
                            coverImgEl = el
                          }}
                          src={url()}
                          alt={cp().title}
                          data-loaded={imageLoaded() ? 'true' : 'false'}
                          class={previewImgClass}
                          onLoad={() => {
                            if (!disposed) {
                              setImageLoaded(true)
                            }
                          }}
                          onError={() => {
                            if (!disposed) {
                              setImageLoaded(false)
                            }
                          }}
                        />
                      </div>
                    )
                  }}
                </Show>
              )}
            </Show>
          }
        >
          {(asset) => (
            <div class={imageWrapClass}>
              <Show when={!imageLoaded() && !activeBlobUrl() ? placeholderUrl() : null}>
                {(url) => (
                  <img
                    src={url()}
                    alt=""
                    aria-hidden="true"
                    class={thumbhashImgClass}
                    style={
                      asset().width > 0 && asset().height > 0
                        ? {
                            'aspect-ratio': `${asset().width} / ${asset().height}`,
                            width: asset().width >= asset().height ? '100%' : 'auto',
                            height: asset().height > asset().width ? '100%' : 'auto',
                          }
                        : undefined
                    }
                  />
                )}
              </Show>
              <Show when={displayedImageUrl()}>
                {(url) => {
                  let localPreviewEl: HTMLImageElement | undefined
                  let disposed = false
                  onCleanup(() => {
                    disposed = true
                    releaseImageElement(localPreviewEl)
                    if (previewImgEl === localPreviewEl) {
                      previewImgEl = undefined
                    }
                    localPreviewEl = undefined
                  })
                  return (
                    <img
                      ref={(el) => {
                        localPreviewEl = el
                        previewImgEl = el
                      }}
                      src={url()}
                      alt={asset().filename}
                      data-loaded={imageLoaded() || activeBlobUrl() ? 'true' : 'false'}
                      data-framed={showFramedBorder() ? 'true' : 'false'}
                      class={previewImgClass}
                      draggable="false"
                      style={compositeActive() ? { cursor: 'pointer' } : undefined}
                      onPointerDown={(e) => {
                        if (compositeActive() && e.button === 0) {
                          setHoldingOriginal(true)
                        }
                      }}
                      onLoad={() => {
                        if (disposed) {
                          return
                        }
                        setImageLoaded(true)
                        setImageFailed(false)
                      }}
                      onError={() => {
                        if (disposed) {
                          return
                        }
                        if (!livePreviewActive() && !useFallbackThumb() && asset().thumbUrl) {
                          setUseFallbackThumb(true)
                          return
                        }
                        setImageLoaded(false)
                        setImageFailed(true)
                      }}
                    />
                  )
                }}
              </Show>
              <Show when={imageFailed()}>
                <div
                  aria-hidden="true"
                  class={css({
                    position: 'relative',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '2',
                    color: 'fg.muted',
                    p: '4',
                  })}
                >
                  <ImageOff size={24} />
                  <span class={css({ textStyle: 'meta' })}>{middleTruncate(asset().filename, 36)}</span>
                </div>
              </Show>
              <Show when={pendingBlobUrl()}>
                {(pendingUrl) => {
                  let localPendingEl: HTMLImageElement | undefined
                  let disposed = false
                  onCleanup(() => {
                    disposed = true
                    releaseImageElement(localPendingEl)
                    if (pendingImgEl === localPendingEl) {
                      pendingImgEl = undefined
                    }
                    localPendingEl = undefined
                  })
                  return (
                    <img
                      ref={(el) => {
                        localPendingEl = el
                        pendingImgEl = el
                      }}
                      src={pendingUrl()}
                      alt=""
                      aria-hidden="true"
                      class={pendingOverlayImgClass}
                      onLoad={() => {
                        if (disposed) {
                          return
                        }
                        const nextUrl = pendingUrl()
                        const prevActive = activeBlobUrl()
                        setActiveBlobUrl(nextUrl)
                        setPendingBlobUrl('')
                        setImageLoaded(true)
                        setRenderingSlow(false)
                        if (prevActive && prevActive !== nextUrl) {
                          revokeUrl(prevActive)
                        }
                      }}
                      onError={() => {
                        if (disposed) {
                          return
                        }
                        const failedUrl = pendingUrl()
                        setPendingBlobUrl('')
                        setRenderingSlow(false)
                        revokeUrl(failedUrl)
                      }}
                    />
                  )
                }}
              </Show>
            </div>
          )}
        </Show>

        <Show when={props.missingSkippedCount > 0 || compositeActive()}>
          <div class={topOverlayClass}>
            <Show when={props.missingSkippedCount > 0}>
              <Badge tone="warn">{m().export.missingSkippedBadge(props.missingSkippedCount)}</Badge>
            </Show>
            <Show when={compositeActive()}>
              <div class={topRightClusterClass}>
                <Show when={renderingSlow()}>
                  <div class={renderingPillClass} aria-live="polite">
                    <ProgressRing size={12} indeterminate aria-label={m().export.renderingAria} />
                    <span>{m().export.rendering}</span>
                  </div>
                </Show>
                <button
                  type="button"
                  aria-pressed={showingOriginal() ? 'true' : 'false'}
                  class={overlayPillClass}
                  onClick={() => props.onToggleCompare()}
                >
                  <Eye size={13} />
                  <span>{showingOriginal() ? m().export.compareOriginal : m().export.compareToggle}</span>
                </button>
              </div>
            </Show>
          </div>
        </Show>

        <Show when={props.assets.length > 1}>
          <div class={navOverlayWrapClass}>
            <div class={navOverlayClass}>
              <Button
                variant="ghost"
                size="iconXs"
                aria-label={m().export.prevPreviewAria}
                disabled={props.activeIndex <= 0}
                onClick={() => props.onChangeIndex(Math.max(0, props.activeIndex - 1))}
              >
                <ChevronLeft size={14} />
              </Button>
              <span class={counterTextClass}>
                {props.activeIndex + 1} / {props.assets.length}
              </span>
              <Button
                variant="ghost"
                size="iconXs"
                aria-label={m().export.nextPreviewAria}
                disabled={props.activeIndex >= props.assets.length - 1}
                onClick={() => props.onChangeIndex(Math.min(props.assets.length - 1, props.activeIndex + 1))}
              >
                <ChevronRight size={14} />
              </Button>
            </div>
          </div>
        </Show>
      </div>

      <Show
        when={currentAsset()}
        fallback={
          <Show
            when={props.collectionPreview && props.collectionPreview.itemCount > 0 ? props.collectionPreview : null}
          >
            {(cp) => (
              <div class={footerClass}>
                <div class={metaRowClass}>
                  <span class={dimReadoutClass}>{m().export.collectionOrderMeta(cp().itemCount)}</span>
                  <span class={specTagClass}>{specSummary()}</span>
                </div>
                <div class={filenameLineClass} title={collectionSampleFilename()}>
                  {m().export.exampleFilename(middleTruncate(collectionSampleFilename(), 44))}
                </div>
              </div>
            )}
          </Show>
        }
      >
        {(asset) => (
          <div class={footerClass}>
            <div class={metaRowClass}>
              <span class={dimReadoutClass}>
                <Show when={asset().width > 0 && asset().height > 0} fallback={m().export.dimensionsPending}>
                  {asset().width} × {asset().height} → {outDimensions().width} × {outDimensions().height}
                </Show>
              </span>
              <span class={specTagClass}>{specSummary()}</span>
            </div>
            <div class={filenameLineClass} title={resolvedFilename()}>
              {middleTruncate(resolvedFilename(), 52)}
            </div>
          </div>
        )}
      </Show>
    </section>
  )
}
