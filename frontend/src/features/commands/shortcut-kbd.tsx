import { createFormatForDisplay, useAppHotkeys, useHotkeysContext } from '@tanstack/solid-hotkeys'
import { createMemo, Show } from 'solid-js'
import { Kbd, type KbdProps } from '@/ui'
import { folioAppHotkeys, type FolioHotkeyId } from './app-hotkeys'

export interface ShortcutKbdProps {
  id?: FolioHotkeyId
  label?: string
  size?: KbdProps['size']
  tone?: KbdProps['tone']
  class?: string
}

function isSequenceParts(value: string[] | string[][]): value is string[][] {
  return Array.isArray(value[0])
}

export function ShortcutKbd(props: ShortcutKbdProps) {
  const ctx = useHotkeysContext()
  const appHotkeys = ctx?.appHotkeysStore ? useAppHotkeys() : null
  const formatForDisplay = createFormatForDisplay()

  const resolvedBinding = createMemo(() => {
    const id = props.id
    if (!id) {
      return null
    }
    if (appHotkeys) {
      return appHotkeys()[id]?.hotkey ?? null
    }
    return folioAppHotkeys[id]?.hotkey ?? null
  })

  const formatted = createMemo<{ parts?: string[]; steps?: string[][] } | null>(() => {
    const binding = resolvedBinding()
    if (!binding) {
      return null
    }
    const result = formatForDisplay(binding, { parts: true })
    if (typeof result === 'string') {
      return result ? { parts: [result] } : null
    }
    if (result.length === 0) {
      return null
    }
    if (isSequenceParts(result)) {
      return { steps: result }
    }
    return { parts: result }
  })

  return (
    <Show
      when={formatted()}
      fallback={
        <Show when={props.label}>
          {(text) => <Kbd label={text()} size={props.size} tone={props.tone} class={props.class} />}
        </Show>
      }
    >
      {(fmt) => <Kbd parts={fmt().parts} steps={fmt().steps} size={props.size} tone={props.tone} class={props.class} />}
    </Show>
  )
}
