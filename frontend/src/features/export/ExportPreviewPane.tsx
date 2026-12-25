import { ChevronLeft, ChevronRight, FolderX, Layers } from '@lucide/solid'
import { createEffect, createMemo, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { buildThumbUrl } from '@/features/grid/thumbCache'
import { decodeThumbHashDataURL } from '@/features/grid/thumbhash'
import { computeExportDimensions, renderExportFilename, type ExportFormatId } from '@/lib/exportTemplate'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO } from '@/platform/bindings'
import { Badge, Button } from '@/ui'

export interface ExportCollectionPreview {
  title: string
  itemCount: number
  coverThumbUrl: string
  coverThumbhash: string
}

export interface ExportPreviewPaneProps {
  assets: readonly AssetDTO[]
  activeIndex: number
  onChangeIndex: (index: number) => void
  thumbEpoch: number
  thumbhashes: Readonly<Record<number, string>>
  format: ExportFormatId
  maxEdge: number
  filenameTemplate: string
  collectionTitle?: string
  collectionPreview?: ExportCollectionPreview | null
  missingSkippedCount: number
}

const paneClass = css({
  minW: '0',
  minH: '0',
  bg: 'bg.canvas',
  borderRight: 'hairline',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  _compactSidebar: {
    borderRight: 'none',
    borderBottom: 'hairline',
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
  color: 'fg.secondary',
  whiteSpace: 'nowrap',
})

const footerClass = css({
  px: '3',
  py: '2.5',
  bg: 'bg.surface',
  borderTop: 'hairline',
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
  const [imageLoaded, setImageLoaded] = createSignal(false)
  const [useFallbackThumb, setUseFallbackThumb] = createSignal(false)
  let previewImgEl: HTMLImageElement | undefined
  let coverImgEl: HTMLImageElement | undefined

  const currentAsset = createMemo<AssetDTO | null>(() => {
    const list = props.assets
    if (list.length === 0) {
      return null
    }
    const idx = Math.min(list.length - 1, Math.max(0, props.activeIndex))
    return list[idx] ?? null
  })

  const imageUrl = createMemo(() => {
    const asset = currentAsset()
    if (!asset || asset.status !== 'online') {
      return ''
    }
    const raw = useFallbackThumb() ? asset.thumbUrl : asset.previewUrl || asset.thumbUrl
    return buildThumbUrl(raw, props.thumbEpoch)
  })

  createEffect(
    () => `${currentAsset()?.id ?? 0}:${props.collectionPreview?.coverThumbUrl ?? ''}:${props.thumbEpoch}`,
    () => {
      setImageLoaded(false)
      setUseFallbackThumb(false)
      queueMicrotask(() => {
        const el = previewImgEl?.isConnected ? previewImgEl : coverImgEl?.isConnected ? coverImgEl : undefined
        if (el && el.complete && el.naturalWidth > 0) {
          setImageLoaded(true)
        }
      })
    },
  )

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
      return { width: 0, height: 0, downscaled: false, noUpscaleLimited: false }
    }
    return computeExportDimensions(asset.width, asset.height, props.maxEdge)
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

  return (
    <section aria-label="Export preview" class={paneClass}>
      <div class={stageClass} data-theme-surface="true">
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
                  <span class={css({ textStyle: 'meta' })}>No online photos available to export.</span>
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
                  {(url) => (
                    <div class={imageWrapClass}>
                      <Show when={!imageLoaded() ? collectionPlaceholderUrl() : null}>
                        {(ph) => <img src={ph()} alt="" aria-hidden="true" class={thumbhashImgClass} />}
                      </Show>
                      <img
                        ref={(el) => {
                          coverImgEl = el
                        }}
                        src={url()}
                        alt={cp().title}
                        data-loaded={imageLoaded() ? 'true' : 'false'}
                        class={previewImgClass}
                        onLoad={() => setImageLoaded(true)}
                        onError={() => setImageLoaded(false)}
                      />
                    </div>
                  )}
                </Show>
              )}
            </Show>
          }
        >
          {(asset) => (
            <div class={imageWrapClass}>
              <Show when={!imageLoaded() ? placeholderUrl() : null}>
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
              <Show when={imageUrl()}>
                {(url) => (
                  <img
                    ref={(el) => {
                      previewImgEl = el
                    }}
                    src={url()}
                    alt={asset().filename}
                    data-loaded={imageLoaded() ? 'true' : 'false'}
                    class={previewImgClass}
                    onLoad={() => setImageLoaded(true)}
                    onError={() => {
                      if (!useFallbackThumb() && asset().thumbUrl) {
                        setUseFallbackThumb(true)
                        return
                      }
                      setImageLoaded(false)
                    }}
                  />
                )}
              </Show>
            </div>
          )}
        </Show>

        <Show when={props.missingSkippedCount > 0}>
          <div class={topOverlayClass}>
            <Badge tone="warn">
              {props.missingSkippedCount} missing/offline {props.missingSkippedCount === 1 ? 'photo' : 'photos'} skipped
            </Badge>
          </div>
        </Show>

        <Show when={props.assets.length > 1}>
          <div class={navOverlayWrapClass}>
            <div class={navOverlayClass}>
              <Button
                variant="ghost"
                size="iconXs"
                aria-label="Previous export preview"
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
                aria-label="Next export preview"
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
                  <span class={dimReadoutClass}>
                    {cp().itemCount} {cp().itemCount === 1 ? 'photo' : 'photos'} · Collection order
                  </span>
                  <span class={specTagClass}>sRGB · Metadata stripped</span>
                </div>
                <div class={filenameLineClass} title={collectionSampleFilename()}>
                  Example: {middleTruncate(collectionSampleFilename(), 44)}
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
                <Show when={asset().width > 0 && asset().height > 0} fallback="Dimensions pending">
                  {asset().width} × {asset().height} → {outDimensions().width} × {outDimensions().height}
                  <Show when={outDimensions().noUpscaleLimited}>
                    <span class={css({ color: 'fg.muted' })}> (no upscale)</span>
                  </Show>
                </Show>
              </span>
              <span class={specTagClass}>sRGB · Metadata stripped</span>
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
