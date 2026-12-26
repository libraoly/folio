import * as KobaltePopover from '@kobalte/core/popover'
import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import type { ComponentProps, JSX } from '@solidjs/web'
import { createUniqueId, omit } from 'solid-js'
import { cx } from 'styled-system/css'
import { popover } from 'styled-system/recipes'

export type PopoverProps = KobaltePopover.PopoverRootProps

export const Popover = KobaltePopover.Root
export const PopoverTrigger = KobaltePopover.Trigger
export const PopoverAnchor = KobaltePopover.Anchor

export interface PopoverContentProps extends ComponentProps<typeof KobaltePopover.Content> {
  class?: string
  children: JSX.Element
}

export function PopoverContent(props: PopoverContentProps) {
  const rest = omit(props, 'class', 'children')
  const styles = popover()
  const popoverCtx = KobaltePopover.usePopoverContext()
  const scopeId = `popover-${createUniqueId()}`
  return (
    <KobaltePopover.Portal>
      <KobaltePopover.Content class={cx(styles.content, props.class)} {...rest}>
        <HotkeysProvider scope={scopeId} exclusive enabled={popoverCtx.isOpen()}>
          {props.children}
        </HotkeysProvider>
      </KobaltePopover.Content>
    </KobaltePopover.Portal>
  )
}
