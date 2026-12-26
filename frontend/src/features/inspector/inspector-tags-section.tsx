import { Plus, X } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { TagPickerContent } from '@/features/tags'
import type { BatchAssetTagsResultDTO, SelectionTagStateDTO, TagDTO, TagSummaryDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'
import { Button, Popover, PopoverContent, PopoverTrigger } from '@/ui'

export interface InspectorTagsSectionProps {
  assetIds: readonly number[]
  singleTags?: readonly TagSummaryDTO[]
  allTags: readonly TagDTO[]
  disabled?: boolean
  onLoadSelectionTags: (assetIds: readonly number[]) => Promise<SelectionTagStateDTO[]>
  onApplyTags: (addNames: string[], removeTagIds: number[]) => Promise<BatchAssetTagsResultDTO | null>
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

const chipNameClass = css({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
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

export function InspectorTagsSection(props: InspectorTagsSectionProps) {
  const m = useMessages()
  const [popoverOpen, setPopoverOpen] = createSignal(false)
  const [multiTags, setMultiTags] = createSignal<SelectionTagStateDTO[]>([])

  let multiReqSeq = 0

  createEffect(
    () => Boolean(props.disabled),
    (disabled) => {
      if (disabled) {
        setPopoverOpen(false)
      }
    },
  )

  const multiLoadKey = createMemo(() => {
    if (props.disabled || props.assetIds.length <= 1) {
      return ''
    }
    const libTagKey = props.allTags.map((t) => `${t.id}:${t.name}`).join(',')
    return `${props.assetIds.join(',')}|${libTagKey}`
  })

  createEffect(
    () => multiLoadKey(),
    (key) => {
      if (!key) {
        if (untrack(() => props.assetIds.length) <= 1) {
          setMultiTags([])
        }
        return
      }
      const targetIds = [...untrack(() => props.assetIds)]
      const seq = ++multiReqSeq
      const timer = window.setTimeout(() => {
        void props.onLoadSelectionTags(targetIds).then((rows) => {
          if (seq === multiReqSeq) {
            setMultiTags(rows)
          }
        })
      }, 50)
      return () => window.clearTimeout(timer)
    },
  )

  const displayedTags = createMemo<SelectionTagStateDTO[]>(() => {
    if (props.assetIds.length <= 1) {
      return (props.singleTags ?? []).map((t) => ({
        tagId: t.id,
        name: t.name,
        count: 1,
      }))
    }
    return multiTags()
  })

  const handleApply = async (addNames: string[], removeTagIds: number[]) => {
    const res = await props.onApplyTags(addNames, removeTagIds)
    if (res?.selectionTags && props.assetIds.length > 1) {
      setMultiTags(res.selectionTags)
    }
    return res
  }

  return (
    <section class={sectionBlockClass} aria-label={m().inspector.tags}>
      <div class={headerRowClass}>
        <span class={sectionTitleClass}>{m().inspector.tags}</span>
        <Popover open={popoverOpen()} onOpenChange={setPopoverOpen} placement="left-start" gutter={8}>
          <PopoverTrigger
            as={Button}
            variant="ghost"
            size="sm"
            disabled={props.disabled || props.assetIds.length === 0}
          >
            <Plus size={12} />
            <span>{props.assetIds.length > 1 ? m().inspector.editTags : m().inspector.addTag}</span>
          </PopoverTrigger>
          <PopoverContent>
            <TagPickerContent
              open={popoverOpen()}
              assetIds={props.assetIds}
              allTags={props.allTags}
              initialSelectionTags={displayedTags()}
              onLoadSelectionTags={props.onLoadSelectionTags}
              onApply={handleApply}
              onClose={() => setPopoverOpen(false)}
            />
          </PopoverContent>
        </Popover>
      </div>

      <Show
        when={displayedTags().length > 0}
        fallback={<span class={emptyHintClass}>{m().inspector.noTagsAssigned}</span>}
      >
        <div class={chipsWrapClass}>
          <For each={displayedTags()} keyed={(t) => t.tagId}>
            {(tag) => {
              const isMixed = () => props.assetIds.length > 1 && tag().count < props.assetIds.length
              return (
                <span class={chipClass} data-mixed={isMixed() ? 'true' : 'false'}>
                  <span class={chipNameClass} title={tag().name}>
                    {tag().name}
                  </span>
                  <Show when={isMixed()}>
                    <span class={chipCountClass}>
                      {tag().count}/{props.assetIds.length}
                    </span>
                  </Show>
                  <button
                    type="button"
                    class={chipRemoveBtnClass}
                    disabled={props.disabled}
                    aria-label={m().inspector.removeTagAria(tag().name)}
                    title={m().inspector.removeTagAria(tag().name)}
                    onClick={() => void handleApply([], [tag().tagId])}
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
