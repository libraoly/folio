import { createMemo, createSignal, For, Show, untrack } from 'solid-js'
import { cx } from 'styled-system/css'
import { segmentedControl } from 'styled-system/recipes'

export interface SegmentedOption<T extends string = string> {
  value: T
  label: string
  disabled?: boolean
  indicator?: boolean
}

export interface SegmentedControlProps<T extends string = string> {
  value?: T
  defaultValue?: T
  onChange?: (value: T) => void
  options: readonly SegmentedOption<T>[]
  disabled?: boolean
  name?: string
  'aria-label'?: string
  class?: string
}

export function SegmentedControl<T extends string = string>(props: SegmentedControlProps<T>) {
  const styles = segmentedControl()
  const [uncontrolled, setUncontrolled] = createSignal<{ value: T | undefined }>({
    value: untrack(() => props.defaultValue),
  })
  const itemRefs: Array<HTMLButtonElement | undefined> = []

  const selectedValue = createMemo(() => (props.value !== undefined ? props.value : uncontrolled().value))
  const activeIndex = createMemo(() => props.options.findIndex((o) => o.value === selectedValue()))
  const tabStopIndex = createMemo(() => {
    const idx = activeIndex()
    if (idx >= 0 && !props.options[idx]?.disabled) {
      return idx
    }
    return props.options.findIndex((o) => !o.disabled)
  })

  const selectOption = (option: SegmentedOption<T>) => {
    if (props.disabled || option.disabled) {
      return
    }
    if (props.value === undefined) {
      setUncontrolled({ value: option.value })
    }
    props.onChange?.(option.value)
  }

  const findNextEnabledIndex = (start: number, step: 1 | -1): number => {
    const len = props.options.length
    if (len === 0) {
      return -1
    }
    for (let offset = 1; offset <= len; offset += 1) {
      const idx = (start + step * offset + len) % len
      if (!props.options[idx]?.disabled) {
        return idx
      }
    }
    return -1
  }

  const findEdgeEnabledIndex = (fromEnd: boolean): number => {
    const len = props.options.length
    for (let i = 0; i < len; i += 1) {
      const idx = fromEnd ? len - 1 - i : i
      if (!props.options[idx]?.disabled) {
        return idx
      }
    }
    return -1
  }

  const handleKeyDown = (index: number, e: KeyboardEvent) => {
    if (props.disabled) {
      return
    }
    let nextIdx = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = findNextEnabledIndex(index, 1)
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = findNextEnabledIndex(index, -1)
    } else if (e.key === 'Home') {
      nextIdx = findEdgeEnabledIndex(false)
    } else if (e.key === 'End') {
      nextIdx = findEdgeEnabledIndex(true)
    } else {
      return
    }
    e.preventDefault()
    if (nextIdx >= 0) {
      const nextOption = props.options[nextIdx]
      if (nextOption) {
        selectOption(nextOption)
        itemRefs[nextIdx]?.focus()
      }
    }
  }

  return (
    <div
      role="radiogroup"
      aria-label={props['aria-label']}
      aria-disabled={props.disabled ? 'true' : undefined}
      data-disabled={props.disabled ? '' : undefined}
      class={cx(styles.root, props.class)}
    >
      <div class={styles.track}>
        <Show when={activeIndex() >= 0 && props.options.length > 0}>
          <div
            aria-hidden="true"
            class={styles.indicator}
            style={{
              width: `${100 / props.options.length}%`,
              transform: `translate3d(${activeIndex() * 100}%, 0, 0)`,
            }}
          />
        </Show>
        <For each={props.options}>
          {(option, index) => {
            const checked = () => selectedValue() === option.value
            const isDisabled = () => Boolean(props.disabled || option.disabled)
            const isTabStop = () => !isDisabled() && tabStopIndex() === index()
            return (
              <button
                ref={(el) => {
                  itemRefs[index()] = el
                }}
                type="button"
                role="radio"
                aria-checked={checked() ? 'true' : 'false'}
                tabindex={isTabStop() ? 0 : -1}
                disabled={isDisabled()}
                data-checked={checked() ? '' : undefined}
                data-disabled={isDisabled() ? '' : undefined}
                class={styles.item}
                onClick={() => selectOption(option)}
                onKeyDown={(e) => handleKeyDown(index(), e)}
              >
                <span class={styles.itemLabel}>
                  {option.label}
                  <Show when={option.indicator}>
                    <span aria-hidden="true" class={styles.itemDot} />
                  </Show>
                </span>
              </button>
            )
          }}
        </For>
      </div>
    </div>
  )
}
