import { Ban, Flag, X } from '@lucide/solid'
import { createEffect, createMemo, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { inspectorDrawer } from 'styled-system/recipes'
import { formatMegapixels } from '@/lib/exif'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO, AssetDetailDTO, ExifOverridePatchDTO } from '@/platform/bindings'
import { Badge, Button, StarRating } from '@/ui'
import { ExifSection } from './ExifSection'
import { FileDetailsSection } from './FileDetailsSection'
import { MetadataFields, type TextMetadataPatch } from './MetadataFields'

export interface InspectorPanelProps {
  open: boolean
  compact: boolean
  instant?: boolean
  mode: 'browse' | 'lightbox'
  asset: AssetDTO | null
  detail: AssetDetailDTO | null
  detailLoading: boolean
  onLoadDetail: (assetId: number) => void
  onClose: () => void
  onSetRating: (assetId: number, rating: number) => void
  onSetPickStatus: (assetId: number, pickStatus: 'none' | 'pick' | 'reject') => void
  onUpdateTextMetadata: (assetId: number, patch: TextMetadataPatch) => Promise<boolean | void>
  onUpdateExifOverride: (assetId: number, patch: ExifOverridePatchDTO) => Promise<boolean | void>
}

const headerClass = css({
  px: '3',
  py: '2.5',
  borderBottom: 'hairline',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  flexShrink: 0,
})

const headerTopRowClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
})

const kickerClass = css({
  textStyle: 'meta',
  letterSpacing: 'kicker',
  fontWeight: 'medium',
  color: 'fg.muted',
  textTransform: 'uppercase',
})

const filenameClass = css({
  textStyle: 'body',
  fontWeight: 'medium',
  color: 'fg.default',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
})

const metaSummaryClass = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '1.5',
  textStyle: 'mono',
  color: 'fg.secondary',
})

const bodyClass = css({
  flex: '1',
  minH: '0',
  overflowY: 'auto',
  p: '3',
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
})

const sectionBlockClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
})

const sectionTitleClass = css({
  textStyle: 'meta',
  letterSpacing: 'kicker',
  fontWeight: 'medium',
  color: 'fg.muted',
  textTransform: 'uppercase',
})

const triageRowClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  flexWrap: 'wrap',
})

const flagGroupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  p: '0.5',
  bg: 'bg.fill',
  borderRadius: 'control',
  border: 'hairline',
})

const flagBtnClass = css({
  h: 'chip',
  px: '2',
  borderRadius: 'photo',
  border: 'none',
  bg: 'transparent',
  color: 'fg.secondary',
  textStyle: 'meta',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  cursor: 'pointer',
  transitionProperty: 'background-color, color',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.raised',
    color: 'fg.default',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '-0.5',
  },
  "&[data-tone='pick'][data-active='true']": {
    bg: 'bg.surface',
    color: 'status.pick',
    fontWeight: 'medium',
    boxShadow: 'subtle',
  },
  "&[data-tone='reject'][data-active='true']": {
    bg: 'bg.surface',
    color: 'status.reject',
    fontWeight: 'medium',
    boxShadow: 'subtle',
  },
  "&[data-tone='none'][data-active='true']": {
    bg: 'bg.surface',
    color: 'fg.default',
    boxShadow: 'subtle',
  },
})

const emptyStateClass = css({
  flex: '1',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  p: '4',
  textAlign: 'center',
  textStyle: 'meta',
  color: 'fg.muted',
})

const loadingHintClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
})

export function InspectorPanel(props: InspectorPanelProps) {
  const styles = createMemo(() => inspectorDrawer({ mode: props.mode }))

  createEffect(
    () => ({ open: props.open, assetId: props.asset?.id ?? null }),
    (next) => {
      if (!next.open || next.assetId === null) {
        return
      }
      const targetId = next.assetId
      const timer = window.setTimeout(() => {
        props.onLoadDetail(targetId)
      }, 50)
      return () => window.clearTimeout(timer)
    },
  )

  const matchedDetail = createMemo(() => {
    const asset = props.asset
    const detail = props.detail
    if (!asset || !detail || detail.asset.id !== asset.id) {
      return null
    }
    return detail
  })

  const currentRating = () => props.asset?.rating ?? 0
  const currentPick = () => props.asset?.pickStatus ?? 'none'

  return (
    <>
      <Show when={props.compact}>
        <div
          class={styles().backdrop}
          data-open={props.open ? 'true' : 'false'}
          data-instant={props.instant ? 'true' : 'false'}
          aria-hidden="true"
          onClick={() => props.onClose()}
        />
      </Show>

      <div
        class={styles().shell}
        data-open={props.open ? 'true' : 'false'}
        data-compact={props.compact ? 'true' : 'false'}
        data-instant={props.instant ? 'true' : 'false'}
      >
        <aside
          class={styles().panel}
          aria-label="Inspector"
          data-open={props.open ? 'true' : 'false'}
          data-compact={props.compact ? 'true' : 'false'}
          data-instant={props.instant ? 'true' : 'false'}
          aria-hidden={!props.open ? 'true' : undefined}
          inert={!props.open}
        >
          <Show
            when={props.asset}
            fallback={
              <>
                <div class={headerClass}>
                  <div class={headerTopRowClass}>
                    <span class={kickerClass}>Inspector</span>
                    <Button
                      variant="ghost"
                      size="iconXs"
                      aria-label="Close inspector"
                      title="Close inspector (I)"
                      onClick={() => props.onClose()}
                    >
                      <X size={13} />
                    </Button>
                  </div>
                </div>
                <div class={emptyStateClass}>Select a photo to inspect or edit metadata.</div>
              </>
            }
          >
            {(asset) => (
              <>
                <div class={headerClass}>
                  <div class={headerTopRowClass}>
                    <span class={kickerClass}>Inspector</span>
                    <Button
                      variant="ghost"
                      size="iconXs"
                      aria-label="Close inspector"
                      title="Close inspector (I)"
                      onClick={() => props.onClose()}
                    >
                      <X size={13} />
                    </Button>
                  </div>
                  <div class={filenameClass} title={asset().filename}>
                    {middleTruncate(asset().filename, 28)}
                  </div>
                  <div class={metaSummaryClass}>
                    <span>{asset().format.toUpperCase()}</span>
                    <Show when={asset().width > 0 && asset().height > 0}>
                      <span>·</span>
                      <span>
                        {asset().width} × {asset().height}
                      </span>
                      <span>·</span>
                      <span>{formatMegapixels(asset().width, asset().height)}</span>
                    </Show>
                    <Show when={asset().status === 'missing' || matchedDetail()?.rootStatus === 'offline'}>
                      <Badge tone="warn" pad="sm">
                        Offline
                      </Badge>
                    </Show>
                  </div>
                </div>

                <div class={bodyClass}>
                  <section class={sectionBlockClass} aria-label="Triage">
                    <span class={sectionTitleClass}>Triage</span>
                    <div class={triageRowClass}>
                      <StarRating
                        value={currentRating()}
                        onChange={(nextRating) => props.onSetRating(asset().id, nextRating)}
                        label="Rating"
                      />
                      <div class={flagGroupClass} role="group" aria-label="Pick flag">
                        <button
                          type="button"
                          class={flagBtnClass}
                          data-tone="pick"
                          data-active={currentPick() === 'pick' ? 'true' : 'false'}
                          aria-pressed={currentPick() === 'pick' ? 'true' : 'false'}
                          title="Pick (P)"
                          onClick={() => props.onSetPickStatus(asset().id, currentPick() === 'pick' ? 'none' : 'pick')}
                        >
                          <Flag size={11} />
                          Pick
                        </button>
                        <button
                          type="button"
                          class={flagBtnClass}
                          data-tone="reject"
                          data-active={currentPick() === 'reject' ? 'true' : 'false'}
                          aria-pressed={currentPick() === 'reject' ? 'true' : 'false'}
                          title="Reject (X)"
                          onClick={() =>
                            props.onSetPickStatus(asset().id, currentPick() === 'reject' ? 'none' : 'reject')
                          }
                        >
                          <Ban size={11} />
                          Reject
                        </button>
                        <Show when={currentPick() !== 'none'}>
                          <button
                            type="button"
                            class={flagBtnClass}
                            data-tone="none"
                            data-active="false"
                            title="Unflag (U)"
                            onClick={() => props.onSetPickStatus(asset().id, 'none')}
                          >
                            Clear
                          </button>
                        </Show>
                      </div>
                    </div>
                  </section>

                  <Show
                    when={matchedDetail()}
                    fallback={
                      <Show when={props.detailLoading}>
                        <span class={loadingHintClass}>Loading metadata…</span>
                      </Show>
                    }
                  >
                    {(detail) => (
                      <>
                        <section class={sectionBlockClass} aria-label="Metadata">
                          <span class={sectionTitleClass}>Details</span>
                          <MetadataFields
                            assetId={detail().asset.id}
                            title={detail().title}
                            caption={detail().caption}
                            alt={detail().alt}
                            disabled={!props.open}
                            onSave={props.onUpdateTextMetadata}
                          />
                        </section>

                        <section class={sectionBlockClass} aria-label="Capture settings">
                          <span class={sectionTitleClass}>Capture & EXIF</span>
                          <ExifSection detail={detail()} onSaveOverride={props.onUpdateExifOverride} />
                        </section>

                        <FileDetailsSection detail={detail()} />
                      </>
                    )}
                  </Show>
                </div>
              </>
            )}
          </Show>
        </aside>
      </div>
    </>
  )
}
