import * as KobalteCombobox from '@kobalte/core/combobox'
import { Check, ChevronDown } from '@lucide/solid'
import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import type { JSX } from '@solidjs/web'
import { createMemo, createSignal, createUniqueId, Show } from 'solid-js'
import { cx } from 'styled-system/css'
import { combobox } from 'styled-system/recipes'
import { useUiMessages } from './use-ui-messages'

export interface ComboboxOption<T extends string = string> {
  value: T
  label: string
  disabled?: boolean
}

export interface ComboboxProps<T extends string = string> {
  value: T
  options: readonly ComboboxOption<T>[]
  onChange: (value: T) => void
  renderOption?: (option: ComboboxOption<T>) => JSX.Element
  placeholder?: string
  emptyText?: string
  disabled?: boolean
  size?: 'sm' | 'md'
  'aria-label'?: string
  class?: string
}

function ComboboxEmpty(props: { text?: string; class: string }) {
  const ctx = KobalteCombobox.useComboboxContext()
  return (
    <Show when={props.text && ctx.listState().collection().getSize() === 0}>
      <div class={props.class}>{props.text}</div>
    </Show>
  )
}

export function Combobox<T extends string = string>(props: ComboboxProps<T>) {
  const m = useUiMessages()
  const [open, setOpen] = createSignal(false)
  const [hasTyped, setHasTyped] = createSignal(false)
  const scopeId = `combobox-${createUniqueId()}`
  const styles = () => combobox({ size: props.size })

  const selectedOption = createMemo(() => props.options.find((o) => o.value === props.value) ?? null)

  return (
    <KobalteCombobox.Root<ComboboxOption<T>>
      options={props.options as ComboboxOption<T>[]}
      optionValue="value"
      optionTextValue="label"
      optionLabel="label"
      optionDisabled="disabled"
      value={selectedOption()}
      onChange={(next) => {
        if (next) {
          setHasTyped(false)
          props.onChange(next.value)
        }
      }}
      defaultFilter={(option, inputValue) => {
        if (!hasTyped()) {
          return true
        }
        const query = inputValue.trim().toLowerCase()
        if (!query) {
          return true
        }
        return option.label.toLowerCase().includes(query)
      }}
      triggerMode="focus"
      disallowEmptySelection
      sameWidth
      allowsEmptyCollection
      placeholder={props.placeholder}
      disabled={props.disabled}
      open={open()}
      onOpenChange={(isOpen) => {
        setOpen(isOpen)
        setHasTyped(false)
      }}
      class={cx(styles().root, props.class)}
      itemComponent={(itemProps) => (
        <KobalteCombobox.Item item={itemProps.item} class={styles().item}>
          <KobalteCombobox.ItemLabel class={styles().itemLabel}>
            {props.renderOption ? props.renderOption(itemProps.item.rawValue) : itemProps.item.rawValue.label}
          </KobalteCombobox.ItemLabel>
          <KobalteCombobox.ItemIndicator class={styles().itemIndicator}>
            <Check size={13} />
          </KobalteCombobox.ItemIndicator>
        </KobalteCombobox.Item>
      )}
    >
      <KobalteCombobox.HiddenSelect />
      <KobalteCombobox.Control class={styles().control} aria-label={props['aria-label']}>
        <KobalteCombobox.Input
          class={styles().input}
          aria-label={props['aria-label']}
          onInput={() => setHasTyped(true)}
        />
        <KobalteCombobox.Trigger
          class={styles().trigger}
          aria-label={props['aria-label'] ? m().common.optionsFor(props['aria-label']) : m().common.toggleOptions}
        >
          <KobalteCombobox.Icon>
            <ChevronDown size={13} />
          </KobalteCombobox.Icon>
        </KobalteCombobox.Trigger>
      </KobalteCombobox.Control>
      <KobalteCombobox.Portal>
        <KobalteCombobox.Content class={styles().content} data-kb-top-layer="">
          <HotkeysProvider scope={scopeId} exclusive enabled={open()}>
            <KobalteCombobox.Listbox class={styles().listbox} />
            <ComboboxEmpty text={props.emptyText ?? m().common.noMatchingOptions} class={styles().empty} />
          </HotkeysProvider>
        </KobalteCombobox.Content>
      </KobalteCombobox.Portal>
    </KobalteCombobox.Root>
  )
}
