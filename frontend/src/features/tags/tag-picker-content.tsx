import { Check, Minus, Plus, Tag } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, onSettled, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import type { BatchAssetTagsResultDTO, SelectionTagStateDTO, TagDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'

export interface TagPickerContentProps {
  open: boolean
  assetIds: readonly number[]
  allTags: readonly TagDTO[]
  initialSelectionTags?: readonly SelectionTagStateDTO[]
  onLoadSelectionTags: (assetIds: readonly number[]) => Promise<SelectionTagStateDTO[]>
  onApply: (addNames: string[], removeTagIds: number[]) => Promise<BatchAssetTagsResultDTO | null>
  onClose?: () => void
}

type TagTriState = 'all' | 'mixed' | 'none'

const containerClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  w: 'full',
})

const inputWrapClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  px: '2',
  h: 'controlSm',
  bg: 'bg.surface',
  border: 'hairline',
  borderRadius: 'control',
  _focusWithin: {
    borderColor: 'accent.default',
  },
})

const inputClass = css({
  flex: '1',
  minW: '0',
  bg: 'transparent',
  border: 'none',
  outline: 'none',
  color: 'fg.default',
  textStyle: 'control',
  _placeholder: {
    color: 'fg.muted',
  },
})

const listClass = css({
  maxH: 'tagListMaxH',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.5',
})

const rowBtnClass = css({
  h: 'row',
  px: '2',
  borderRadius: 'control',
  border: 'none',
  bg: 'transparent',
  color: 'fg.default',
  textStyle: 'control',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  cursor: 'pointer',
  userSelect: 'none',
  textAlign: 'left',
  _hover: {
    bg: 'bg.fill',
  },
  "&[data-highlighted='true']": {
    bg: 'bg.raised',
  },
  _disabled: {
    opacity: 0.42,
    cursor: 'not-allowed',
  },
})

const rowLeftClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  minW: '0',
  flex: '1',
})

const checkBoxClass = css({
  w: 'icon',
  h: 'icon',
  borderRadius: 'badge',
  border: 'hairline',
  bg: 'bg.surface',
  color: 'fg.onAccent',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  "&[data-state='all']": {
    bg: 'accent.default',
    borderColor: 'accent.default',
  },
  "&[data-state='mixed']": {
    bg: 'bg.raised',
    borderColor: 'border.floatTop',
    color: 'fg.default',
  },
})

const tagNameClass = css({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const countMetaClass = css({
  textStyle: 'mono',
  color: 'fg.muted',
  flexShrink: 0,
})

const emptyHintClass = css({
  px: '2',
  py: '2',
  textStyle: 'meta',
  color: 'fg.muted',
})

function normalizeTagInput(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ')
}

export function TagPickerContent(props: TagPickerContentProps) {
  const m = useMessages()
  let inputEl: HTMLInputElement | undefined
  const [query, setQuery] = createSignal('')
  const [highlightIndex, setHighlightIndex] = createSignal(0)
  const [saving, setSaving] = createSignal(false)
  const [selectionCounts, setSelectionCounts] = createSignal<Record<number, number>>({})

  let loadSeq = 0

  const applySelectionTagList = (rows: readonly SelectionTagStateDTO[]) => {
    const next: Record<number, number> = {}
    for (const row of rows) {
      if (row.count > 0) {
        next[row.tagId] = row.count
      }
    }
    setSelectionCounts(next)
  }

  createEffect(
    () => ({ open: props.open, key: props.assetIds.join(',') }),
    (next) => {
      if (!next.open) {
        setQuery('')
        setHighlightIndex(0)
        return
      }
      const initial = untrack(() => props.initialSelectionTags)
      if (initial) {
        applySelectionTagList(initial)
      }
      const ids = untrack(() => props.assetIds)
      if (ids.length === 0) {
        setSelectionCounts({})
        return
      }
      const seq = ++loadSeq
      void props.onLoadSelectionTags(ids).then((rows) => {
        if (seq === loadSeq) {
          applySelectionTagList(rows)
        }
      })

      const raf = window.requestAnimationFrame(() => {
        inputEl?.focus()
      })
      return () => window.cancelAnimationFrame(raf)
    },
  )

  onSettled(() => {
    if (props.open) {
      inputEl?.focus()
    }
  })

  const normalizedQuery = createMemo(() => normalizeTagInput(query()))
  const lowerQuery = createMemo(() => normalizedQuery().toLowerCase())

  const filteredTags = createMemo(() => {
    const q = lowerQuery()
    if (!q) {
      return props.allTags
    }
    return props.allTags.filter((t) => t.name.toLowerCase().includes(q))
  })

  const canCreateQuery = createMemo(() => {
    const q = normalizedQuery()
    if (!q || q.length > 64) {
      return false
    }
    const lower = q.toLowerCase()
    return !props.allTags.some((t) => t.name.toLowerCase() === lower)
  })

  const totalItems = createMemo(() => filteredTags().length + (canCreateQuery() ? 1 : 0))

  createEffect(
    () => totalItems(),
    (count) => {
      if (count <= 0) {
        setHighlightIndex(0)
      } else {
        setHighlightIndex((idx) => (idx >= count ? count - 1 : idx))
      }
    },
  )

  const getTagState = (tagId: number): TagTriState => {
    const count = selectionCounts()[tagId] ?? 0
    if (count <= 0) {
      return 'none'
    }
    if (count >= props.assetIds.length) {
      return 'all'
    }
    return 'mixed'
  }

  const toggleExistingTag = async (tag: TagDTO) => {
    if (saving() || props.assetIds.length === 0) {
      return
    }
    const state = getTagState(tag.id)
    setSaving(true)
    try {
      const res = await props.onApply(state === 'all' ? [] : [tag.name], state === 'all' ? [tag.id] : [])
      if (res?.selectionTags) {
        applySelectionTagList(res.selectionTags)
      }
    } finally {
      setSaving(false)
      inputEl?.focus()
    }
  }

  const createAndApplyTag = async () => {
    const name = normalizedQuery()
    if (!name || !canCreateQuery() || saving() || props.assetIds.length === 0) {
      return
    }
    setSaving(true)
    try {
      const res = await props.onApply([name], [])
      if (res?.selectionTags) {
        applySelectionTagList(res.selectionTags)
      }
      setQuery('')
      setHighlightIndex(0)
    } finally {
      setSaving(false)
      inputEl?.focus()
    }
  }

  const handleKeyDown = (e: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    if (e.isComposing || e.keyCode === 229) {
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      const count = totalItems()
      if (count > 0) {
        setHighlightIndex((idx) => (idx + 1) % count)
      }
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      const count = totalItems()
      if (count > 0) {
        setHighlightIndex((idx) => (idx - 1 + count) % count)
      }
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      const tags = filteredTags()
      const idx = highlightIndex()
      if (idx < tags.length) {
        void toggleExistingTag(tags[idx])
        if (query()) {
          setQuery('')
          setHighlightIndex(0)
        }
      } else if (canCreateQuery()) {
        void createAndApplyTag()
      }
      return
    }
    if (e.key === 'Escape') {
      if (query().length > 0) {
        e.preventDefault()
        e.stopPropagation()
        setQuery('')
        setHighlightIndex(0)
      } else if (props.onClose) {
        e.preventDefault()
        e.stopPropagation()
        props.onClose()
      }
    }
  }

  return (
    <div class={containerClass}>
      <div class={inputWrapClass}>
        <Tag size={13} class={css({ color: 'fg.muted', flexShrink: 0 })} />
        <input
          ref={(el) => {
            inputEl = el
          }}
          type="text"
          value={query()}
          placeholder={m().tags.pickerPlaceholder}
          aria-label={m().tags.pickerInputAria}
          onInput={(e) => {
            setQuery(e.currentTarget.value)
            setHighlightIndex(0)
          }}
          onKeyDown={handleKeyDown}
          class={inputClass}
        />
      </div>

      <div class={listClass} role="listbox" aria-label={m().sidebar.tags}>
        <Show when={totalItems() > 0} fallback={<p class={emptyHintClass}>{m().tags.pickerEmptyHint}</p>}>
          <For each={filteredTags()} keyed={(tag) => tag.id}>
            {(tag, idx) => {
              const state = () => getTagState(tag().id)
              const count = () => selectionCounts()[tag().id] ?? 0
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={state() === 'all' ? 'true' : 'false'}
                  data-highlighted={highlightIndex() === idx() ? 'true' : 'false'}
                  disabled={saving()}
                  class={rowBtnClass}
                  onPointerEnter={() => setHighlightIndex(idx())}
                  onClick={() => void toggleExistingTag(tag())}
                >
                  <span class={rowLeftClass}>
                    <span class={checkBoxClass} data-state={state()} aria-hidden="true">
                      <Show when={state() === 'all'}>
                        <Check size={11} />
                      </Show>
                      <Show when={state() === 'mixed'}>
                        <Minus size={11} />
                      </Show>
                    </span>
                    <span class={tagNameClass}>{tag().name}</span>
                  </span>

                  <span class={countMetaClass}>
                    {state() === 'mixed' ? `${count()}/${props.assetIds.length}` : tag().assetCount}
                  </span>
                </button>
              )
            }}
          </For>

          <Show when={canCreateQuery()}>
            {(() => {
              const createIdx = () => filteredTags().length
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected="false"
                  data-highlighted={highlightIndex() === createIdx() ? 'true' : 'false'}
                  disabled={saving()}
                  class={rowBtnClass}
                  onPointerEnter={() => setHighlightIndex(createIdx())}
                  onClick={() => void createAndApplyTag()}
                >
                  <span class={rowLeftClass}>
                    <Plus size={14} class={css({ color: 'accent.default', flexShrink: 0 })} />
                    <span class={tagNameClass}>{m().tags.createQuoted(normalizedQuery())}</span>
                  </span>
                </button>
              )
            })()}
          </Show>
        </Show>
      </div>
    </div>
  )
}
