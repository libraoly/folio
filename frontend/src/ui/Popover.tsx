import * as KobaltePopover from '@kobalte/core/popover'
import type { ComponentProps, JSX } from '@solidjs/web'
import { omit } from 'solid-js'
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
  return (
    <KobaltePopover.Portal>
      <KobaltePopover.Content class={cx(styles.content, props.class)} {...rest}>
        {props.children}
      </KobaltePopover.Content>
    </KobaltePopover.Portal>
  )
}
