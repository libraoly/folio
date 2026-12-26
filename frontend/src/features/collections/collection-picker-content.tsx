import { Check, Layers, Minus, Plus, Target } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { ShortcutTooltip } from '@/features/commands'
import type { CollectionDTO, SelectionCollectionStateDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'

export interface CollectionPickerContentProps {
  open: boolean
  assetIds: readonly number[]
  collections: readonly CollectionDTO[]
  targetCollectionId: number
  forQuickAdd?: boolean
  initialMemberships?: readonly SelectionCollectionStateDTO[]
  onLoadSelectionCollections: (assetIds: readonly number[]) => Promise<SelectionCollectionStateDTO[]>
  onAddAssets: (collectionId: number, assetIds: readonly number[]) => Promise<unknown>
  onRemoveAssets: (collectionId: number, assetIds: readonly number[]) => Promise<unknown>
  onCreateCollection: (
    title: string,
    assetIds: readonly number[],
    setAsTarget: boolean,
  ) => Promise<CollectionDTO | null>
  onSetTargetCollection: (collectionId: number) => void
  onClose?: () => void
}

type MembershipState = 'all' | 'mixed' | 'none'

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
  maxH: 'collectionListMaxH',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.5',
})

const rowWrapClass = css({
  h: 'row',
  px: '1.5',
  borderRadius: 'control',
  display: 'flex',
  alignItems: 'center',
  gap: '1',
  userSelect: 'none',
  _hover: {
    bg: 'bg.fill',
  },
  "&[data-highlighted='true']": {
    bg: 'bg.raised',
  },
})

const rowMainBtnClass = css({
  flex: '1',
  minW: '0',
  h: 'full',
  border: 'none',
  bg: 'transparent',
  color: 'fg.default',
  textStyle: 'control',
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  p: '0',
  cursor: 'pointer',
  textAlign: 'left',
  _disabled: {
    opacity: 0.42,
    cursor: 'not-allowed',
  },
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

const titleSpanClass = css({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const targetBtnClass = css({
  h: 'kbdMin',
  minW: 'kbdMin',
  px: '1',
  borderRadius: 'badge',
  border: 'hairline',
  bg: 'transparent',
  color: 'fg.muted',
  textStyle: 'badge',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  flexShrink: 0,
  transitionProperty: 'background-color, border-color, color',
  transitionDuration: 'instant',
  _hover: {
    bg: 'bg.fill',
    color: 'fg.default',
  },
  "&[data-target='true']": {
    bg: 'accent.soft',
    borderColor: 'accent.default',
    color: 'accent.default',
  },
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

function normalizeTitleInput(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ')
}

export function CollectionPickerContent(props: CollectionPickerContentProps) {
  const m = useMessages()
  let inputEl: HTMLInputElement | undefined
  const [query, setQuery] = createSignal('')
  const [highlightIndex, setHighlightIndex] = createSignal(0)
  const [saving, setSaving] = createSignal(false)
  const [countsByCollection, setCountsByCollection] = createSignal<Record<number, number>>({})

  let loadSeq = 0

  const applyCounts = (rows: readonly SelectionCollectionStateDTO[]) => {
    const next: Record<number, number> = {}
    for (const r of rows) {
      if (r.count > 0) {
        next[r.collectionId] = r.count
      }
    }
    setCountsByCollection(next)
  }

  const refreshCounts = (ids: readonly number[]) => {
    if (ids.length === 0) {
      setCountsByCollection({})
      return
    }
    const seq = ++loadSeq
    void props.onLoadSelectionCollections(ids).then((rows) => {
      if (seq === loadSeq) {
        applyCounts(rows)
      }
    })
  }

  createEffect(
    () => ({ open: props.open, key: props.assetIds.join(',') }),
    (next) => {
      if (!next.open) {
        setQuery('')
        setHighlightIndex(0)
        return
      }
      if (props.initialMemberships) {
        applyCounts(props.initialMemberships)
      }
      refreshCounts(props.assetIds)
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

  const normalizedQuery = createMemo(() => normalizeTitleInput(query()))
  const lowerQuery = createMemo(() => normalizedQuery().toLowerCase())

  const filteredCollections = createMemo(() => {
    const q = lowerQuery()
    if (!q) {
      return props.collections
    }
    return props.collections.filter((c) => c.title.toLowerCase().includes(q))
  })

  const canCreateQuery = createMemo(() => {
    const q = normalizedQuery()
    if (!q || q.length > 120) {
      return false
    }
    const lower = q.toLowerCase()
    return !props.collections.some((c) => c.title.toLowerCase() === lower)
  })

  const totalItems = createMemo(() => filteredCollections().length + (canCreateQuery() ? 1 : 0))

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

  const getMembershipState = (collectionId: number): MembershipState => {
    const count = countsByCollection()[collectionId] ?? 0
    if (count <= 0) {
      return 'none'
    }
    if (count >= props.assetIds.length) {
      return 'all'
    }
    return 'mixed'
  }

  const handleToggleCollection = async (collection: CollectionDTO) => {
    if (saving() || props.assetIds.length === 0) {
      return
    }
    setSaving(true)
    try {
      const state = getMembershipState(collection.id)
      if (props.forQuickAdd) {
        await props.onAddAssets(collection.id, props.assetIds)
        props.onSetTargetCollection(collection.id)
        props.onClose?.()
        return
      }
      if (state === 'all') {
        await props.onRemoveAssets(collection.id, props.assetIds)
      } else {
        await props.onAddAssets(collection.id, props.assetIds)
      }
      refreshCounts(props.assetIds)
    } finally {
      setSaving(false)
      inputEl?.focus()
    }
  }

  const handleCreateAndAdd = async () => {
    const title = normalizedQuery()
    if (!title || !canCreateQuery() || saving()) {
      return
    }
    setSaving(true)
    try {
      const created = await props.onCreateCollection(title, props.assetIds, Boolean(props.forQuickAdd))
      if (created) {
        setQuery('')
        setHighlightIndex(0)
        if (props.forQuickAdd) {
          props.onClose?.()
          return
        }
        refreshCounts(props.assetIds)
      }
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
      const cols = filteredCollections()
      const idx = highlightIndex()
      if (idx < cols.length) {
        void handleToggleCollection(cols[idx])
        if (query() && !props.forQuickAdd) {
          setQuery('')
          setHighlightIndex(0)
        }
      } else if (canCreateQuery()) {
        void handleCreateAndAdd()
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
        <Layers size={13} class={css({ color: 'fg.muted', flexShrink: 0 })} />
        <input
          ref={(el) => {
            inputEl = el
          }}
          type="text"
          value={query()}
          placeholder={
            props.forQuickAdd ? m().collections.pickerPlaceholderQuickAdd : m().collections.pickerPlaceholder
          }
          aria-label={m().collections.pickerInputAria}
          onInput={(e) => {
            setQuery(e.currentTarget.value)
            setHighlightIndex(0)
          }}
          onKeyDown={handleKeyDown}
          class={inputClass}
        />
      </div>

      <div class={listClass} role="listbox" aria-label={m().sidebar.collections}>
        <Show when={totalItems() > 0} fallback={<p class={emptyHintClass}>{m().collections.pickerEmptyHint}</p>}>
          <For each={filteredCollections()} keyed={(c) => c.id}>
            {(col, idx) => {
              const state = () => getMembershipState(col().id)
              const count = () => countsByCollection()[col().id] ?? 0
              const isTarget = () => props.targetCollectionId === col().id
              return (
                <div
                  class={rowWrapClass}
                  data-highlighted={highlightIndex() === idx() ? 'true' : 'false'}
                  onPointerEnter={() => setHighlightIndex(idx())}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={state() === 'all' ? 'true' : 'false'}
                    disabled={saving()}
                    class={rowMainBtnClass}
                    onClick={() => void handleToggleCollection(col())}
                  >
                    <span class={checkBoxClass} data-state={state()} aria-hidden="true">
                      <Show when={state() === 'all'}>
                        <Check size={11} />
                      </Show>
                      <Show when={state() === 'mixed'}>
                        <Minus size={11} />
                      </Show>
                    </span>
                    <span class={titleSpanClass}>{col().title}</span>
                  </button>

                  <ShortcutTooltip
                    label={isTarget() ? m().collections.clearTargetTip : m().collections.setTargetTip}
                    hotkeyId="collection.quickAdd"
                  >
                    <button
                      type="button"
                      class={targetBtnClass}
                      data-target={isTarget() ? 'true' : 'false'}
                      aria-pressed={isTarget() ? 'true' : 'false'}
                      aria-label={isTarget() ? m().collections.clearTargetTip : m().collections.setTargetTip}
                      onClick={(e) => {
                        e.stopPropagation()
                        props.onSetTargetCollection(isTarget() ? 0 : col().id)
                      }}
                    >
                      <Target size={12} />
                    </button>
                  </ShortcutTooltip>

                  <span class={countMetaClass}>
                    {state() === 'mixed' ? `${count()}/${props.assetIds.length}` : col().itemCount}
                  </span>
                </div>
              )
            }}
          </For>

          <Show when={canCreateQuery()}>
            {(() => {
              const createIdx = () => filteredCollections().length
              return (
                <div
                  class={rowWrapClass}
                  data-highlighted={highlightIndex() === createIdx() ? 'true' : 'false'}
                  onPointerEnter={() => setHighlightIndex(createIdx())}
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected="false"
                    disabled={saving()}
                    class={rowMainBtnClass}
                    onClick={() => void handleCreateAndAdd()}
                  >
                    <Plus size={14} class={css({ color: 'accent.default', flexShrink: 0 })} />
                    <span class={titleSpanClass}>{m().collections.createQuoted(normalizedQuery())}</span>
                  </button>
                </div>
              )
            })()}
          </Show>
        </Show>
      </div>
    </div>
  )
}
