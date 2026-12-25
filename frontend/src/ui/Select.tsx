import * as KobalteSelect from '@kobalte/core/select'
import { Check, ChevronDown } from '@lucide/solid'
import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { createMemo, createSignal, createUniqueId } from 'solid-js'
import { cx } from 'styled-system/css'
import { select } from 'styled-system/recipes'

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  disabled?: boolean
}

export interface SelectProps<T extends string = string> {
  value: T
  options: readonly SelectOption<T>[]
  onChange: (value: T) => void
  placeholder?: string
  disabled?: boolean
  size?: 'sm' | 'md'
  'aria-label'?: string
  class?: string
}

export function Select<T extends string = string>(props: SelectProps<T>) {
  const [open, setOpen] = createSignal(false)
  const scopeId = `select-${createUniqueId()}`
  const styles = () => select({ size: props.size })

  const selectedOption = createMemo(() => props.options.find((o) => o.value === props.value) ?? null)

  return (
    <KobalteSelect.Root<SelectOption<T>>
      options={props.options as SelectOption<T>[]}
      optionValue="value"
      optionTextValue="label"
      optionDisabled="disabled"
      value={selectedOption()}
      onChange={(next) => {
        if (next) {
          props.onChange(next.value)
        }
      }}
      placeholder={props.placeholder}
      disabled={props.disabled}
      disallowEmptySelection
      sameWidth
      open={open()}
      onOpenChange={setOpen}
      class={cx(styles().root, props.class)}
      itemComponent={(itemProps) => (
        <KobalteSelect.Item item={itemProps.item} class={styles().item}>
          <KobalteSelect.ItemLabel class={styles().itemLabel}>{itemProps.item.rawValue.label}</KobalteSelect.ItemLabel>
          <KobalteSelect.ItemIndicator class={styles().itemIndicator}>
            <Check size={13} />
          </KobalteSelect.ItemIndicator>
        </KobalteSelect.Item>
      )}
    >
      <KobalteSelect.HiddenSelect />
      <KobalteSelect.Trigger class={styles().trigger} aria-label={props['aria-label']}>
        <KobalteSelect.Value<SelectOption<T>> class={styles().value}>
          {(state) => state.selectedOption()?.label ?? props.placeholder ?? ''}
        </KobalteSelect.Value>
        <KobalteSelect.Icon class={styles().icon}>
          <ChevronDown size={13} />
        </KobalteSelect.Icon>
      </KobalteSelect.Trigger>
      <KobalteSelect.Portal>
        <KobalteSelect.Content class={styles().content} data-kb-top-layer="">
          <HotkeysProvider scope={scopeId} exclusive enabled={open()}>
            <KobalteSelect.Listbox class={styles().listbox} />
          </HotkeysProvider>
        </KobalteSelect.Content>
      </KobalteSelect.Portal>
    </KobalteSelect.Root>
  )
}
