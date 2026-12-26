import * as KobalteSwitch from '@kobalte/core/switch'
import type { JSX } from '@solidjs/web'
import { omit, Show } from 'solid-js'
import { cx } from 'styled-system/css'
import { switchControl } from 'styled-system/recipes'

export interface SwitchProps {
  checked?: boolean
  defaultChecked?: boolean
  onChange?: (checked: boolean) => void
  disabled?: boolean
  readOnly?: boolean
  name?: string
  id?: string
  'aria-label'?: string
  class?: string
  label?: JSX.Element
}

export function Switch(props: SwitchProps) {
  const rest = omit(props, 'class', 'label', 'aria-label')
  const styles = switchControl()
  return (
    <KobalteSwitch.Root class={cx(styles.root, props.class)} {...rest}>
      <KobalteSwitch.Input aria-label={props['aria-label']} />
      <KobalteSwitch.Control class={styles.control}>
        <KobalteSwitch.Thumb class={styles.thumb} />
      </KobalteSwitch.Control>
      <Show when={props.label}>
        {(label) => <KobalteSwitch.Label class={styles.label}>{label()}</KobalteSwitch.Label>}
      </Show>
    </KobalteSwitch.Root>
  )
}
