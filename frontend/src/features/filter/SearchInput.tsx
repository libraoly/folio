import { Search, X } from '@lucide/solid'
import { createEffect, createSignal, onSettled, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { useLibraryStore, useWorkspaceStore } from '@/stores'

const SEARCH_DEBOUNCE_MS = 120
const IME_COMPOSITION_DEBOUNCE_MS = 60

const wrapClass = css({
  position: 'relative',
  w: 'searchInput',
  minW: 'searchInputMin',
  h: 'controlSm',
  px: '2',
  bg: 'bg.surface',
  border: 'hairline',
  borderRadius: 'control',
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  transitionProperty: 'border-color, background-color',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _focusWithin: {
    borderColor: 'accent.default',
  },
  "&[data-disabled='true']": {
    opacity: 0.42,
    pointerEvents: 'none',
  },
})

const inputClass = css({
  flex: '1',
  minW: '0',
  bg: 'transparent',
  border: 'none',
  outline: 'none',
  color: 'fg.default',
  textStyle: 'meta',
  _placeholder: {
    color: 'fg.muted',
  },
})

const clearBtnClass = css({
  w: 'swatch',
  h: 'swatch',
  mr: '-1',
  borderRadius: 'control',
  border: 'none',
  bg: 'transparent',
  color: 'fg.muted',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  flexShrink: 0,
  transitionProperty: 'color, background-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    color: 'fg.default',
    bg: 'bg.fill',
  },
  _active: {
    transform: 'scale(0.97)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '0.5',
  },
  _motionReduce: {
    _active: {
      transform: 'none',
    },
  },
})

const kbdHintClass = css({
  textStyle: 'badge',
  fontFamily: 'mono',
  color: 'fg.muted',
  bg: 'bg.fill',
  border: 'hairline',
  borderRadius: 'badge',
  px: '1',
  lineHeight: 'badge',
  flexShrink: 0,
  pointerEvents: 'none',
  userSelect: 'none',
})

export function SearchInput() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()

  let inputEl: HTMLInputElement | undefined
  let debounceTimer: ReturnType<typeof setTimeout> | undefined
  let composing = false
  let lastCommitted = untrack(() => library.filter().query)

  const [draft, setDraft] = createSignal(lastCommitted)
  const [focused, setFocused] = createSignal(false)

  const clearTimer = () => {
    if (debounceTimer !== undefined) {
      clearTimeout(debounceTimer)
      debounceTimer = undefined
    }
  }

  const commitQuery = (raw: string) => {
    const normalized = raw.trim()
    lastCommitted = normalized
    library.setSearchQuery(normalized)
  }

  const scheduleCommit = (raw: string, delayMs: number) => {
    clearTimer()
    if (delayMs <= 0) {
      commitQuery(raw)
      return
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = undefined
      commitQuery(raw)
    }, delayMs)
  }

  createEffect(
    () => library.filter().query,
    (external) => {
      if (external !== lastCommitted) {
        clearTimer()
        lastCommitted = external
        setDraft(external)
      }
    },
  )

  onSettled(() => {
    workspace.registerSearchInputFocus(() => {
      inputEl?.focus()
      inputEl?.select()
    })
    return () => {
      clearTimer()
      workspace.registerSearchInputFocus(null)
    }
  })

  const disabled = () => !library.hasRoots() && library.assets().length === 0

  return (
    <div style={{ '--wails-draggable': 'no-drag' }} data-disabled={disabled() ? 'true' : 'false'} class={wrapClass}>
      <Search size={13} class={css({ color: 'fg.muted', flexShrink: 0 })} aria-hidden="true" />
      <input
        ref={(el) => {
          inputEl = el
        }}
        type="text"
        value={draft()}
        disabled={disabled()}
        placeholder="Search photos…"
        aria-label="Search photos"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onCompositionStart={() => {
          composing = true
          clearTimer()
        }}
        onCompositionEnd={(e) => {
          composing = false
          const next = e.currentTarget.value
          setDraft(next)
          scheduleCommit(next, IME_COMPOSITION_DEBOUNCE_MS)
        }}
        onInput={(e) => {
          const next = e.currentTarget.value
          setDraft(next)
          if (composing || e.isComposing) {
            return
          }
          if (next.trim() === '') {
            scheduleCommit('', 0)
            return
          }
          scheduleCommit(next, SEARCH_DEBOUNCE_MS)
        }}
        onKeyDown={(e) => {
          if (composing || e.isComposing || e.keyCode === 229) {
            return
          }
          if (e.key === 'Enter') {
            e.preventDefault()
            scheduleCommit(draft(), 0)
            return
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            if (draft().length > 0) {
              setDraft('')
              scheduleCommit('', 0)
            } else {
              inputEl?.blur()
            }
          }
        }}
        class={inputClass}
      />

      <Show
        when={draft().length > 0}
        fallback={
          <Show when={!focused() && !disabled()}>
            <kbd class={kbdHintClass} aria-hidden="true">
              /
            </kbd>
          </Show>
        }
      >
        <button
          type="button"
          aria-label="Clear search"
          class={clearBtnClass}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            setDraft('')
            scheduleCommit('', 0)
            inputEl?.focus()
          }}
        >
          <X size={12} />
        </button>
      </Show>
    </div>
  )
}
