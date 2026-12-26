import { Plus, X } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { CollectionPickerContent } from '@/features/collections'
import type { CollectionDTO, CollectionSummaryDTO, SelectionCollectionStateDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'
import { Button, Popover, PopoverContent, PopoverTrigger } from '@/ui'

export interface InspectorCollectionsSectionProps {
  assetIds: readonly number[]
  singleCollections?: readonly CollectionSummaryDTO[]
  allCollections: readonly CollectionDTO[]
  targetCollectionId: number
  disabled?: boolean
  onSelectCollection?: (collectionId: number) => void
  onLoadSelectionCollections: (assetIds: readonly number[]) => Promise<SelectionCollectionStateDTO[]>
  onAddAssets: (collectionId: number, assetIds: readonly number[]) => Promise<unknown>
  onRemoveAssets: (collectionId: number, assetIds: readonly number[]) => Promise<unknown>
  onCreateCollection: (
    title: string,
    assetIds: readonly number[],
    setAsTarget: boolean,
  ) => Promise<CollectionDTO | null>
  onSetTargetCollection: (collectionId: number) => void
}

const sectionBlockClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
})

const headerRowClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
})

const sectionTitleClass = css({
  textStyle: 'meta',
  letterSpacing: 'kicker',
  fontWeight: 'medium',
  color: 'fg.muted',
  textTransform: 'uppercase',
})

const chipsWrapClass = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '1.5',
})

const chipClass = css({
  h: 'chip',
  pl: '2',
  pr: '1',
  borderRadius: 'control',
  bg: 'bg.fill',
  border: 'hairline',
  color: 'fg.default',
  textStyle: 'meta',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  maxW: 'full',
  "&[data-mixed='true']": {
    border: 'dashedHairline',
    color: 'fg.secondary',
  },
})

const chipLinkBtnClass = css({
  border: 'none',
  bg: 'transparent',
  p: '0',
  color: 'inherit',
  fontFamily: 'inherit',
  fontSize: 'inherit',
  lineHeight: 'inherit',
  cursor: 'pointer',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
  _hover: {
    textDecoration: 'underline',
  },
})

const chipCountClass = css({
  textStyle: 'mono',
  fontSize: 'badge',
  color: 'fg.muted',
})

const chipRemoveBtnClass = css({
  w: 'icon',
  h: 'icon',
  borderRadius: 'badge',
  border: 'none',
  bg: 'transparent',
  color: 'fg.muted',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  p: '0',
  _hover: {
    bg: 'bg.raised',
    color: 'fg.default',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
})

const emptyHintClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
})

export function InspectorCollectionsSection(props: InspectorCollectionsSectionProps) {
  const m = useMessages()
  const [popoverOpen, setPopoverOpen] = createSignal(false)
  const [multiMemberships, setMultiMemberships] = createSignal<SelectionCollectionStateDTO[]>([])

  let multiReqSeq = 0

  createEffect(
    () => Boolean(props.disabled),
    (disabled) => {
      if (disabled) {
        setPopoverOpen(false)
      }
    },
  )

  const refreshMulti = (ids: readonly number[]) => {
    const seq = ++multiReqSeq
    void props.onLoadSelectionCollections(ids).then((rows) => {
      if (seq === multiReqSeq) {
        setMultiMemberships(rows)
      }
    })
  }

  const multiLoadKey = createMemo(() => {
    if (props.disabled || props.assetIds.length <= 1) {
      return ''
    }
    const colKey = props.allCollections.map((c) => `${c.id}:${c.title}:${c.itemCount}`).join(',')
    return `${props.assetIds.join(',')}|${colKey}`
  })

  createEffect(
    () => multiLoadKey(),
    (key) => {
      if (!key) {
        if (untrack(() => props.assetIds.length) <= 1) {
          setMultiMemberships([])
        }
        return
      }
      const targetIds = [...untrack(() => props.assetIds)]
      const timer = window.setTimeout(() => refreshMulti(targetIds), 50)
      return () => window.clearTimeout(timer)
    },
  )

  const displayedCollections = createMemo<SelectionCollectionStateDTO[]>(() => {
    if (props.assetIds.length <= 1) {
      return (props.singleCollections ?? []).map((c) => ({
        collectionId: c.id,
        title: c.title,
        count: 1,
      }))
    }
    return multiMemberships()
  })

  return (
    <section class={sectionBlockClass} aria-label={m().inspector.collections}>
      <div class={headerRowClass}>
        <span class={sectionTitleClass}>{m().inspector.collections}</span>
        <Popover open={popoverOpen()} onOpenChange={setPopoverOpen} placement="left-start" gutter={8}>
          <PopoverTrigger
            as={Button}
            variant="ghost"
            size="sm"
            disabled={props.disabled || props.assetIds.length === 0}
          >
            <Plus size={12} />
            <span>{m().inspector.add}</span>
          </PopoverTrigger>
          <PopoverContent>
            <CollectionPickerContent
              open={popoverOpen()}
              assetIds={props.assetIds}
              collections={props.allCollections}
              targetCollectionId={props.targetCollectionId}
              initialMemberships={displayedCollections()}
              onLoadSelectionCollections={props.onLoadSelectionCollections}
              onAddAssets={async (cid, ids) => {
                const res = await props.onAddAssets(cid, ids)
                if (props.assetIds.length > 1) {
                  refreshMulti(props.assetIds)
                }
                return res
              }}
              onRemoveAssets={async (cid, ids) => {
                const res = await props.onRemoveAssets(cid, ids)
                if (props.assetIds.length > 1) {
                  refreshMulti(props.assetIds)
                }
                return res
              }}
              onCreateCollection={async (title, ids, setAsTarget) => {
                const res = await props.onCreateCollection(title, ids, setAsTarget)
                if (props.assetIds.length > 1) {
                  refreshMulti(props.assetIds)
                }
                return res
              }}
              onSetTargetCollection={props.onSetTargetCollection}
              onClose={() => setPopoverOpen(false)}
            />
          </PopoverContent>
        </Popover>
      </div>

      <Show
        when={displayedCollections().length > 0}
        fallback={<span class={emptyHintClass}>{m().inspector.notInCollection}</span>}
      >
        <div class={chipsWrapClass}>
          <For each={displayedCollections()} keyed={(c) => c.collectionId}>
            {(col) => {
              const isMixed = () => props.assetIds.length > 1 && col().count < props.assetIds.length
              return (
                <span class={chipClass} data-mixed={isMixed() ? 'true' : 'false'}>
                  <button
                    type="button"
                    class={chipLinkBtnClass}
                    title={m().inspector.openCollectionTitle(col().title)}
                    onClick={() => props.onSelectCollection?.(col().collectionId)}
                  >
                    {col().title}
                  </button>
                  <Show when={isMixed()}>
                    <span class={chipCountClass}>
                      {col().count}/{props.assetIds.length}
                    </span>
                  </Show>
                  <button
                    type="button"
                    class={chipRemoveBtnClass}
                    disabled={props.disabled}
                    aria-label={m().inspector.removeFromCollectionAria(col().title)}
                    title={m().inspector.removeFromCollectionAria(col().title)}
                    onClick={() => void props.onRemoveAssets(col().collectionId, props.assetIds)}
                  >
                    <X size={11} />
                  </button>
                </span>
              )
            }}
          </For>
        </div>
      </Show>
    </section>
  )
}
