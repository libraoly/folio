import { createFormatForAria, useAppHotkeys, useHotkeysContext } from '@tanstack/solid-hotkeys'
import type { JSX } from '@solidjs/web'
import { createMemo, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { Tooltip, TooltipContent, TooltipTrigger, type TooltipProps } from '@/ui'
import { folioAppHotkeys, type FolioHotkeyId } from './app-hotkeys'
import { ShortcutKbd } from './shortcut-kbd'

export interface ShortcutTooltipProps {
  label: string
  hotkeyId?: FolioHotkeyId
  shortcutLabel?: string
  placement?: TooltipProps['placement']
  disabled?: boolean
  children: JSX.Element
}

const triggerWrapClass = css({
  display: 'inline-flex',
  alignItems: 'center',
})

const contentRowClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
})

export function useHotkeyAria(id: () => FolioHotkeyId | undefined): () => string | undefined {
  const ctx = useHotkeysContext()
  const appHotkeys = ctx?.appHotkeysStore ? useAppHotkeys() : null
  const formatForAria = createFormatForAria()

  return createMemo(() => {
    const hotkeyId = id()
    if (!hotkeyId) {
      return undefined
    }
    const binding = appHotkeys ? appHotkeys()[hotkeyId]?.hotkey : folioAppHotkeys[hotkeyId]?.hotkey
    return formatForAria(binding)
  })
}

export function ShortcutTooltip(props: ShortcutTooltipProps) {
  return (
    <Tooltip openDelay={450} closeDelay={0} placement={props.placement} disabled={props.disabled}>
      <TooltipTrigger as="span" class={triggerWrapClass}>
        {props.children}
      </TooltipTrigger>
      <TooltipContent>
        <span class={contentRowClass}>
          <span>{props.label}</span>
          <Show when={props.hotkeyId || props.shortcutLabel}>
            <ShortcutKbd id={props.hotkeyId} label={props.shortcutLabel} size="sm" tone="default" />
          </Show>
        </span>
      </TooltipContent>
    </Tooltip>
  )
}
