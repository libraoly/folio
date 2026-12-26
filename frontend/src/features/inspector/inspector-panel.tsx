import { Ban, Flag, FolderSearch, Trash2, X } from '@lucide/solid'
import { createEffect, createMemo, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { inspectorDrawer } from 'styled-system/recipes'
import { formatMegapixels } from '@/lib/exif'
import { middleTruncate } from '@/lib/text'
import type {
  AssetDTO,
  AssetDetailDTO,
  BatchAssetTagsResultDTO,
  CollectionDTO,
  ExifOverridePatchDTO,
  SelectionCollectionStateDTO,
  SelectionTagStateDTO,
  TagDTO,
} from '@/platform/bindings'
import { useMessages } from '@/stores'
import { Badge, Button, StarRating, Tooltip, TooltipContent, TooltipTrigger } from '@/ui'
import { ExifSection } from './exif-section'
import { FileDetailsSection } from './file-details-section'
import { InspectorCollectionsSection } from './inspector-collections-section'
import { InspectorTagsSection } from './inspector-tags-section'
import { MetadataFields, type TextMetadataPatch } from './metadata-fields'

export interface InspectorPanelProps {
  open: boolean
  compact: boolean
  instant?: boolean
  mode: 'browse' | 'lightbox'
  asset: AssetDTO | null
  selectedAssets?: readonly AssetDTO[]
  detail: AssetDetailDTO | null
  detailLoading: boolean
  allTags?: readonly TagDTO[]
  allCollections?: readonly CollectionDTO[]
  targetCollectionId?: number
  onLoadDetail: (assetId: number) => void
  onClose: () => void
  onSetRating: (assetId: number, rating: number) => void
  onSetPickStatus: (assetId: number, pickStatus: 'none' | 'pick' | 'reject') => void
  onBatchSetRating?: (assetIds: readonly number[], rating: number) => void
  onBatchSetPickStatus?: (assetIds: readonly number[], pickStatus: 'none' | 'pick' | 'reject') => void
  onGetSelectionTags?: (assetIds: readonly number[]) => Promise<SelectionTagStateDTO[]>
  onBatchUpdateTags?: (
    assetIds: readonly number[],
    addNames: readonly string[],
    removeTagIds: readonly number[],
  ) => Promise<BatchAssetTagsResultDTO | null>
  onSelectCollection?: (collectionId: number) => void
  onGetSelectionCollections?: (assetIds: readonly number[]) => Promise<SelectionCollectionStateDTO[]>
  onAddAssetsToCollection?: (collectionId: number, assetIds: readonly number[]) => Promise<unknown>
  onRemoveAssetsFromCollection?: (collectionId: number, assetIds: readonly number[]) => Promise<unknown>
  onCreateCollection?: (
    title: string,
    assetIds: readonly number[],
    setAsTarget: boolean,
  ) => Promise<CollectionDTO | null>
  onSetTargetCollection?: (collectionId: number) => void
  onRelocateMissing?: (assetIds: readonly number[]) => void
  onPurgeMissing?: (assetIds: readonly number[]) => void
  onRevealInFileManager?: (assetId: number) => void
  onCopyPath?: (assetId: number) => void
  onUpdateTextMetadata: (assetId: number, patch: TextMetadataPatch) => Promise<boolean | void>
  onUpdateExifOverride: (assetId: number, patch: ExifOverridePatchDTO) => Promise<boolean | void>
}

const headerClass = css({
  px: '3',
  py: '2.5',
  borderBottom: 'subtle',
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
  fontWeight: 'medium',
  color: 'fg.muted',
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
  fontWeight: 'medium',
  color: 'fg.muted',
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

const missingActionsRowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  flexWrap: 'wrap',
})

export function InspectorPanel(props: InspectorPanelProps) {
  const m = useMessages()
  const styles = createMemo(() => inspectorDrawer({ mode: props.mode }))

  const selectionList = createMemo<readonly AssetDTO[]>(() => {
    if (props.selectedAssets) {
      return props.selectedAssets
    }
    return props.asset ? [props.asset] : []
  })
  const selectionIds = createMemo(() => selectionList().map((a) => a.id))
  const isMulti = createMemo(() => selectionList().length > 1)
  const singleAsset = createMemo(() => (selectionList().length === 1 ? selectionList()[0] : null))

  const loadTargetId = createMemo(() => (props.open ? (singleAsset()?.id ?? null) : null))

  createEffect(
    () => loadTargetId(),
    (targetId) => {
      if (targetId === null) {
        return
      }
      const timer = window.setTimeout(() => {
        props.onLoadDetail(targetId)
      }, 50)
      return () => window.clearTimeout(timer)
    },
  )

  const matchedDetail = createMemo(() => {
    const asset = singleAsset()
    const detail = props.detail
    if (!asset || !detail || detail.asset.id !== asset.id) {
      return null
    }
    return detail
  })

  const ratingSummary = createMemo(() => {
    const list = selectionList()
    if (list.length === 0) {
      return { value: 0, mixed: false }
    }
    const first = list[0].rating
    for (let i = 1; i < list.length; i += 1) {
      if (list[i].rating !== first) {
        return { value: 0, mixed: true }
      }
    }
    return { value: first, mixed: false }
  })

  const pickSummary = createMemo<'pick' | 'reject' | 'none' | 'mixed'>(() => {
    const list = selectionList()
    if (list.length === 0) {
      return 'none'
    }
    const first = list[0].pickStatus
    for (let i = 1; i < list.length; i += 1) {
      if (list[i].pickStatus !== first) {
        return 'mixed'
      }
    }
    if (first === 'pick' || first === 'reject') {
      return first
    }
    return 'none'
  })

  const missingAssets = createMemo(() => selectionList().filter((a) => a.status === 'missing'))
  const missingIds = createMemo(() => missingAssets().map((a) => a.id))

  const tagActions = createMemo(() => {
    const getSelectionTags = props.onGetSelectionTags
    const batchUpdateTags = props.onBatchUpdateTags
    if (!getSelectionTags || !batchUpdateTags) {
      return null
    }
    return { getSelectionTags, batchUpdateTags }
  })

  const collectionActions = createMemo(() => {
    const getSelectionCollections = props.onGetSelectionCollections
    const addAssets = props.onAddAssetsToCollection
    const removeAssets = props.onRemoveAssetsFromCollection
    const createCollection = props.onCreateCollection
    const setTargetCollection = props.onSetTargetCollection
    if (!getSelectionCollections || !addAssets || !removeAssets || !createCollection || !setTargetCollection) {
      return null
    }
    return {
      getSelectionCollections,
      addAssets,
      removeAssets,
      createCollection,
      setTargetCollection,
    }
  })

  const formatBreakdown = createMemo(() => {
    const counts = new Map<string, number>()
    for (const a of selectionList()) {
      const label = a.format.toUpperCase()
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    return Array.from(counts.entries()).map(([fmt, count]) => `${count} ${fmt}`)
  })

  const applyRating = (nextRating: number) => {
    const ids = selectionIds()
    if (ids.length === 0) {
      return
    }
    if (ids.length === 1) {
      props.onSetRating(ids[0], nextRating)
    } else if (props.onBatchSetRating) {
      props.onBatchSetRating(ids, nextRating)
    } else {
      for (const id of ids) {
        props.onSetRating(id, nextRating)
      }
    }
  }

  const applyPick = (nextPick: 'none' | 'pick' | 'reject') => {
    const ids = selectionIds()
    if (ids.length === 0) {
      return
    }
    if (ids.length === 1) {
      props.onSetPickStatus(ids[0], nextPick)
    } else if (props.onBatchSetPickStatus) {
      props.onBatchSetPickStatus(ids, nextPick)
    } else {
      for (const id of ids) {
        props.onSetPickStatus(id, nextPick)
      }
    }
  }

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
          aria-label={m().inspector.title}
          data-open={props.open ? 'true' : 'false'}
          data-compact={props.compact ? 'true' : 'false'}
          data-instant={props.instant ? 'true' : 'false'}
          aria-hidden={!props.open ? 'true' : undefined}
          inert={!props.open}
        >
          <Show
            when={selectionList().length > 0}
            fallback={
              <>
                <div class={headerClass}>
                  <div class={headerTopRowClass}>
                    <span class={kickerClass}>{m().inspector.title}</span>
                    <Tooltip>
                      <TooltipTrigger
                        as={Button}
                        variant="ghost"
                        size="iconXs"
                        aria-label={m().inspector.closeAria}
                        onClick={() => props.onClose()}
                      >
                        <X size={13} />
                      </TooltipTrigger>
                      <TooltipContent>{m().inspector.closeTitle}</TooltipContent>
                    </Tooltip>
                  </div>
                </div>
                <div class={emptyStateClass}>{m().inspector.emptyPrompt}</div>
              </>
            }
          >
            <Show
              when={!isMulti() && singleAsset()}
              fallback={
                <>
                  <div class={headerClass}>
                    <div class={headerTopRowClass}>
                      <span class={kickerClass}>{m().inspector.batchTitle}</span>
                      <Tooltip>
                        <TooltipTrigger
                          as={Button}
                          variant="ghost"
                          size="iconXs"
                          aria-label={m().inspector.closeAria}
                          onClick={() => props.onClose()}
                        >
                          <X size={13} />
                        </TooltipTrigger>
                        <TooltipContent>{m().inspector.closeTitle}</TooltipContent>
                      </Tooltip>
                    </div>
                    <div class={filenameClass}>{m().inspector.selectedPhotosCount(selectionList().length)}</div>
                    <div class={metaSummaryClass}>
                      <Show when={formatBreakdown().length > 0}>
                        <span>{formatBreakdown().join(' · ')}</span>
                      </Show>
                      <Show when={missingAssets().length > 0}>
                        <Badge tone="warn" pad="sm">
                          {m().inspector.missingCount(missingAssets().length)}
                        </Badge>
                      </Show>
                    </div>
                  </div>

                  <div class={bodyClass}>
                    <section class={sectionBlockClass} aria-label={m().inspector.triage}>
                      <span class={sectionTitleClass}>{m().inspector.triage}</span>
                      <div class={triageRowClass}>
                        <StarRating
                          value={ratingSummary().value}
                          mixed={ratingSummary().mixed}
                          onChange={applyRating}
                          label={m().common.rating}
                        />
                        <div class={flagGroupClass} role="group" aria-label={m().inspector.pickFlagAria}>
                          <button
                            type="button"
                            class={flagBtnClass}
                            data-tone="pick"
                            data-active={pickSummary() === 'pick' ? 'true' : 'false'}
                            aria-pressed={pickSummary() === 'pick' ? 'true' : 'false'}
                            title={m().inspector.pickTitle}
                            onClick={() => applyPick(pickSummary() === 'pick' ? 'none' : 'pick')}
                          >
                            <Flag size={11} />
                            {m().batch.pick}
                          </button>
                          <button
                            type="button"
                            class={flagBtnClass}
                            data-tone="reject"
                            data-active={pickSummary() === 'reject' ? 'true' : 'false'}
                            aria-pressed={pickSummary() === 'reject' ? 'true' : 'false'}
                            title={m().inspector.rejectTitle}
                            onClick={() => applyPick(pickSummary() === 'reject' ? 'none' : 'reject')}
                          >
                            <Ban size={11} />
                            {m().batch.reject}
                          </button>
                          <Show when={pickSummary() !== 'none'}>
                            <button
                              type="button"
                              class={flagBtnClass}
                              data-tone="none"
                              data-active="false"
                              title={m().inspector.unflagTitle}
                              onClick={() => applyPick('none')}
                            >
                              {m().common.clear}
                            </button>
                          </Show>
                        </div>
                      </div>
                    </section>

                    <Show when={tagActions()}>
                      {(actions) => (
                        <InspectorTagsSection
                          assetIds={selectionIds()}
                          allTags={props.allTags ?? []}
                          disabled={!props.open}
                          onLoadSelectionTags={(ids) => actions().getSelectionTags(ids)}
                          onApplyTags={(addNames, removeTagIds) =>
                            actions().batchUpdateTags(selectionIds(), addNames, removeTagIds)
                          }
                        />
                      )}
                    </Show>

                    <Show when={collectionActions()}>
                      {(actions) => (
                        <InspectorCollectionsSection
                          assetIds={selectionIds()}
                          allCollections={props.allCollections ?? []}
                          targetCollectionId={props.targetCollectionId ?? 0}
                          disabled={!props.open}
                          onSelectCollection={props.onSelectCollection}
                          onLoadSelectionCollections={(ids) => actions().getSelectionCollections(ids)}
                          onAddAssets={(cid, ids) => actions().addAssets(cid, ids)}
                          onRemoveAssets={(cid, ids) => actions().removeAssets(cid, ids)}
                          onCreateCollection={(title, ids, setAsTarget) =>
                            actions().createCollection(title, ids, setAsTarget)
                          }
                          onSetTargetCollection={(cid) => actions().setTargetCollection(cid)}
                        />
                      )}
                    </Show>

                    <Show when={missingIds().length > 0 && (props.onRelocateMissing || props.onPurgeMissing)}>
                      <section class={sectionBlockClass} aria-label={m().inspector.missingFiles}>
                        <span class={sectionTitleClass}>{m().inspector.missingFiles}</span>
                        <div class={missingActionsRowClass}>
                          <Show when={props.onRelocateMissing}>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => props.onRelocateMissing?.(missingIds())}
                            >
                              <FolderSearch size={13} />
                              <span>{m().inspector.relocateEllipsis}</span>
                            </Button>
                          </Show>
                          <Show when={props.onPurgeMissing}>
                            <Button variant="danger" size="sm" onClick={() => props.onPurgeMissing?.(missingIds())}>
                              <Trash2 size={13} />
                              <span>{m().inspector.removeMissingEllipsis}</span>
                            </Button>
                          </Show>
                        </div>
                      </section>
                    </Show>

                    <p class={loadingHintClass}>{m().inspector.singlePhotoHint}</p>
                  </div>
                </>
              }
            >
              {(asset) => (
                <>
                  <div class={headerClass}>
                    <div class={headerTopRowClass}>
                      <span class={kickerClass}>{m().inspector.title}</span>
                      <Tooltip>
                        <TooltipTrigger
                          as={Button}
                          variant="ghost"
                          size="iconXs"
                          aria-label={m().inspector.closeAria}
                          onClick={() => props.onClose()}
                        >
                          <X size={13} />
                        </TooltipTrigger>
                        <TooltipContent>{m().inspector.closeTitle}</TooltipContent>
                      </Tooltip>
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
                          {asset().status === 'missing' ? m().inspector.missing : m().inspector.offline}
                        </Badge>
                      </Show>
                    </div>
                  </div>

                  <div class={bodyClass}>
                    <section class={sectionBlockClass} aria-label={m().inspector.triage}>
                      <span class={sectionTitleClass}>{m().inspector.triage}</span>
                      <div class={triageRowClass}>
                        <StarRating
                          value={ratingSummary().value}
                          onChange={(nextRating) => props.onSetRating(asset().id, nextRating)}
                          label={m().common.rating}
                        />
                        <div class={flagGroupClass} role="group" aria-label={m().inspector.pickFlagAria}>
                          <button
                            type="button"
                            class={flagBtnClass}
                            data-tone="pick"
                            data-active={pickSummary() === 'pick' ? 'true' : 'false'}
                            aria-pressed={pickSummary() === 'pick' ? 'true' : 'false'}
                            title={m().inspector.pickTitle}
                            onClick={() =>
                              props.onSetPickStatus(asset().id, pickSummary() === 'pick' ? 'none' : 'pick')
                            }
                          >
                            <Flag size={11} />
                            {m().batch.pick}
                          </button>
                          <button
                            type="button"
                            class={flagBtnClass}
                            data-tone="reject"
                            data-active={pickSummary() === 'reject' ? 'true' : 'false'}
                            aria-pressed={pickSummary() === 'reject' ? 'true' : 'false'}
                            title={m().inspector.rejectTitle}
                            onClick={() =>
                              props.onSetPickStatus(asset().id, pickSummary() === 'reject' ? 'none' : 'reject')
                            }
                          >
                            <Ban size={11} />
                            {m().batch.reject}
                          </button>
                          <Show when={pickSummary() !== 'none'}>
                            <button
                              type="button"
                              class={flagBtnClass}
                              data-tone="none"
                              data-active="false"
                              title={m().inspector.unflagTitle}
                              onClick={() => props.onSetPickStatus(asset().id, 'none')}
                            >
                              {m().common.clear}
                            </button>
                          </Show>
                        </div>
                      </div>
                    </section>

                    <Show when={asset().status === 'missing' && (props.onRelocateMissing || props.onPurgeMissing)}>
                      <section class={sectionBlockClass} aria-label={m().inspector.missingFile}>
                        <span class={sectionTitleClass}>{m().inspector.missingFile}</span>
                        <div class={missingActionsRowClass}>
                          <Show when={props.onRelocateMissing}>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => props.onRelocateMissing?.([asset().id])}
                            >
                              <FolderSearch size={13} />
                              <span>{m().inspector.relocateEllipsis}</span>
                            </Button>
                          </Show>
                          <Show when={props.onPurgeMissing}>
                            <Button variant="danger" size="sm" onClick={() => props.onPurgeMissing?.([asset().id])}>
                              <Trash2 size={13} />
                              <span>{m().inspector.removeEllipsis}</span>
                            </Button>
                          </Show>
                        </div>
                      </section>
                    </Show>

                    <Show
                      when={matchedDetail()}
                      fallback={
                        <Show when={props.detailLoading}>
                          <section class={sectionBlockClass} aria-busy="true">
                            <span class={loadingHintClass}>{m().inspector.loadingMetadata}</span>
                            <div
                              aria-hidden="true"
                              class={css({
                                minH: 'emptyStageH',
                                borderRadius: 'control',
                                border: 'hairline',
                                bg: 'bg.fill',
                              })}
                            />
                          </section>
                        </Show>
                      }
                    >
                      {(detail) => (
                        <>
                          <Show when={tagActions()}>
                            {(actions) => (
                              <InspectorTagsSection
                                assetIds={[detail().asset.id]}
                                singleTags={detail().tags ?? []}
                                allTags={props.allTags ?? []}
                                disabled={!props.open}
                                onLoadSelectionTags={(ids) => actions().getSelectionTags(ids)}
                                onApplyTags={(addNames, removeTagIds) =>
                                  actions().batchUpdateTags([detail().asset.id], addNames, removeTagIds)
                                }
                              />
                            )}
                          </Show>

                          <Show when={collectionActions()}>
                            {(actions) => (
                              <InspectorCollectionsSection
                                assetIds={[detail().asset.id]}
                                singleCollections={detail().collections ?? []}
                                allCollections={props.allCollections ?? []}
                                targetCollectionId={props.targetCollectionId ?? 0}
                                disabled={!props.open}
                                onSelectCollection={props.onSelectCollection}
                                onLoadSelectionCollections={(ids) => actions().getSelectionCollections(ids)}
                                onAddAssets={(cid, ids) => actions().addAssets(cid, ids)}
                                onRemoveAssets={(cid, ids) => actions().removeAssets(cid, ids)}
                                onCreateCollection={(title, ids, setAsTarget) =>
                                  actions().createCollection(title, ids, setAsTarget)
                                }
                                onSetTargetCollection={(cid) => actions().setTargetCollection(cid)}
                              />
                            )}
                          </Show>

                          <section class={sectionBlockClass} aria-label={m().inspector.details}>
                            <span class={sectionTitleClass}>{m().inspector.details}</span>
                            <MetadataFields
                              assetId={detail().asset.id}
                              title={detail().title}
                              caption={detail().caption}
                              alt={detail().alt}
                              disabled={!props.open}
                              onSave={props.onUpdateTextMetadata}
                            />
                          </section>

                          <section class={sectionBlockClass} aria-label={m().inspector.captureExif}>
                            <span class={sectionTitleClass}>{m().inspector.captureExif}</span>
                            <ExifSection detail={detail()} onSaveOverride={props.onUpdateExifOverride} />
                          </section>

                          <FileDetailsSection
                            detail={detail()}
                            onRevealInFileManager={props.onRevealInFileManager}
                            onCopyPath={props.onCopyPath}
                          />
                        </>
                      )}
                    </Show>
                  </div>
                </>
              )}
            </Show>
          </Show>
        </aside>
      </div>
    </>
  )
}
