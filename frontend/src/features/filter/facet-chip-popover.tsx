import { Check, ChevronDown, Search } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { filterChip } from 'styled-system/recipes'
import { useMessages } from '@/stores'
import { Button, Popover, PopoverContent, PopoverTrigger } from '@/ui'

export type FacetSwatchTone = 'pick' | 'muted' | 'reject' | 'warn'

export interface FacetOption {
  value: string
  label: string
  count?: number
  disabled?: boolean
  swatchTone?: FacetSwatchTone
}

export interface FacetChipPopoverProps {
  label: string
  ariaLabel: string
  active: boolean
  multiple?: boolean
  options: readonly FacetOption[]
  selectedValues: readonly string[]
  searchable?: boolean
  searchPlaceholder?: string
  emptyLabel?: string
  clearLabel?: string
  onToggle: (value: string) => void
  onClear?: () => void
}

const contentClass = css({
  w: 'facetPopoverW',
  p: '1.5',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
})

const searchWrapClass = css({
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

const searchInputClass = css({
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

const listClass = css({
  maxH: 'facetListMaxH',
  overflowY: 'auto',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.5',
})

const optionBtnClass = css({
  minH: 'row',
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
  transitionProperty: 'background-color, color',
  transitionDuration: 'instant',
  _hover: {
    bg: 'bg.fill',
  },
  "&[data-highlighted='true']": {
    bg: 'bg.raised',
  },
  _disabled: {
    opacity: 0.42,
    cursor: 'not-allowed',
    pointerEvents: 'none',
  },
})

const optionLeftClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  minW: '0',
  flex: '1',
})

const checkboxClass = css({
  w: 'iconSm',
  h: 'iconSm',
  borderRadius: 'badge',
  border: 'hairline',
  bg: 'bg.surface',
  color: 'fg.onAccent',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  "&[data-checked='true']": {
    bg: 'accent.default',
    borderColor: 'accent.default',
  },
})

const swatchClass = css({
  w: 'dot',
  h: 'dot',
  borderRadius: 'full',
  flexShrink: 0,
  "&[data-tone='pick']": {
    bg: 'status.pick',
  },
  "&[data-tone='muted']": {
    bg: 'fg.muted',
  },
  "&[data-tone='reject']": {
    bg: 'status.reject',
  },
  "&[data-tone='warn']": {
    bg: 'status.warn',
  },
})

const labelTextClass = css({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const chipLabelClass = css({
  maxW: 'chipLabelMax',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
})

const countClass = css({
  textStyle: 'mono',
  color: 'fg.muted',
  flexShrink: 0,
})

const footerClass = css({
  pt: '1',
  borderTop: 'hairline',
  display: 'flex',
  justifyContent: 'flex-end',
})

export function FacetChipPopover(props: FacetChipPopoverProps) {
  const m = useMessages()
  let searchInputEl: HTMLInputElement | undefined
  const [open, setOpen] = createSignal(false)
  const [searchQuery, setSearchQuery] = createSignal('')
  const [highlightIdx, setHighlightIdx] = createSignal(0)

  const selectedSet = createMemo(() => new Set(props.selectedValues))

  const visibleOptions = createMemo(() => {
    const q = searchQuery().trim().toLowerCase()
    if (!q) {
      return props.options
    }
    return props.options.filter((opt) => opt.label.toLowerCase().includes(q))
  })

  createEffect(
    () => open(),
    (isOpen) => {
      if (!isOpen) {
        setSearchQuery('')
        setHighlightIdx(0)
        return undefined
      }
      setHighlightIdx(0)
      if (!props.searchable) {
        return undefined
      }
      const raf = window.requestAnimationFrame(() => {
        searchInputEl?.focus()
      })
      return () => window.cancelAnimationFrame(raf)
    },
  )

  createEffect(
    () => visibleOptions().length,
    (count) => {
      if (count <= 0) {
        setHighlightIdx(0)
      } else {
        setHighlightIdx((idx) => (idx >= count ? count - 1 : idx))
      }
    },
  )

  const handleSelectOption = (opt: FacetOption) => {
    if (opt.disabled) {
      return
    }
    props.onToggle(opt.value)
    if (!props.multiple) {
      setOpen(false)
    }
  }

  const handleListKeyDown = (e: KeyboardEvent) => {
    if (e.isComposing || e.keyCode === 229) {
      return
    }
    const opts = visibleOptions()
    if (opts.length === 0) {
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightIdx((idx) => (idx + 1) % opts.length)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightIdx((idx) => (idx - 1 + opts.length) % opts.length)
      return
    }
    if (e.key === 'Enter' && document.activeElement === searchInputEl) {
      e.preventDefault()
      const target = opts[highlightIdx()]
      if (target) {
        handleSelectOption(target)
      }
    }
  }

  return (
    <Popover open={open()} onOpenChange={setOpen} placement="bottom-start" gutter={6}>
      <PopoverTrigger
        as={Button}
        unstyled
        class={filterChip()}
        data-active={props.active ? 'true' : 'false'}
        aria-label={props.ariaLabel}
      >
        <span class={chipLabelClass}>{props.label}</span>
        <ChevronDown size={12} aria-hidden="true" class={css({ color: 'fg.muted', flexShrink: 0 })} />
      </PopoverTrigger>

      <PopoverContent class={contentClass} onKeyDown={handleListKeyDown}>
        <Show when={props.searchable}>
          <div class={searchWrapClass}>
            <Search size={12} class={css({ color: 'fg.muted', flexShrink: 0 })} aria-hidden="true" />
            <input
              ref={(el) => {
                searchInputEl = el
              }}
              type="text"
              value={searchQuery()}
              placeholder={props.searchPlaceholder ?? m().filter.filterPlaceholder}
              aria-label={props.searchPlaceholder ?? m().filter.filterOptionsAria}
              onInput={(e) => {
                setSearchQuery(e.currentTarget.value)
                setHighlightIdx(0)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery().length > 0) {
                  e.preventDefault()
                  e.stopPropagation()
                  setSearchQuery('')
                  setHighlightIdx(0)
                }
              }}
              class={searchInputClass}
            />
          </div>
        </Show>

        <div class={listClass} role="listbox" aria-label={props.ariaLabel}>
          <Show
            when={visibleOptions().length > 0}
            fallback={
              <p class={css({ px: '2', py: '2', textStyle: 'meta', color: 'fg.muted' })}>
                {props.emptyLabel ?? m().filter.noOptions}
              </p>
            }
          >
            <For each={visibleOptions()} keyed={(opt) => opt.value}>
              {(opt, idx) => {
                const isSelected = () => selectedSet().has(opt().value)
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected() ? 'true' : 'false'}
                    data-highlighted={highlightIdx() === idx() ? 'true' : 'false'}
                    disabled={opt().disabled}
                    class={optionBtnClass}
                    onPointerEnter={() => setHighlightIdx(idx())}
                    onClick={() => handleSelectOption(opt())}
                  >
                    <span class={optionLeftClass}>
                      <Show
                        when={props.multiple}
                        fallback={
                          <span
                            class={css({
                              w: 'iconSm',
                              h: 'iconSm',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: isSelected() ? 'accent.default' : 'transparent',
                              flexShrink: 0,
                            })}
                            aria-hidden="true"
                          >
                            <Check size={12} />
                          </span>
                        }
                      >
                        <span class={checkboxClass} data-checked={isSelected() ? 'true' : 'false'} aria-hidden="true">
                          <Show when={isSelected()}>
                            <Check size={10} />
                          </Show>
                        </span>
                      </Show>

                      <Show when={opt().swatchTone}>
                        {(tone) => <span class={swatchClass} data-tone={tone()} aria-hidden="true" />}
                      </Show>

                      <span class={labelTextClass}>{opt().label}</span>
                    </span>

                    <Show when={opt().count !== undefined}>
                      <span class={countClass}>{opt().count}</span>
                    </Show>
                  </button>
                )
              }}
            </For>
          </Show>
        </div>

        <Show when={props.active && props.onClear}>
          <div class={footerClass}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                props.onClear?.()
                if (!props.multiple) {
                  setOpen(false)
                }
              }}
            >
              {props.clearLabel ?? m().common.clear}
            </Button>
          </div>
        </Show>
      </PopoverContent>
    </Popover>
  )
}
