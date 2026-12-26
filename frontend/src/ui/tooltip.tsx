import * as KobalteTooltip from '@kobalte/core/tooltip'
import type { ComponentProps, JSX } from '@solidjs/web'
import { omit } from 'solid-js'
import { cx } from 'styled-system/css'
import { tooltip } from 'styled-system/recipes'

export type TooltipProps = KobalteTooltip.TooltipRootProps

export function Tooltip(props: TooltipProps) {
  const rest = omit(props, 'openDelay', 'skipDelayDuration')
  return (
    <KobalteTooltip.Root
      openDelay={props.openDelay ?? 400}
      skipDelayDuration={props.skipDelayDuration ?? 300}
      {...rest}
    />
  )
}

export const TooltipTrigger = KobalteTooltip.Trigger

export interface TooltipContentProps extends ComponentProps<typeof KobalteTooltip.Content> {
  class?: string
  children: JSX.Element
}

export function TooltipContent(props: TooltipContentProps) {
  const rest = omit(props, 'class', 'children')
  const styles = tooltip()
  return (
    <KobalteTooltip.Portal>
      <KobalteTooltip.Content class={cx(styles.content, props.class)} {...rest}>
        {props.children}
      </KobalteTooltip.Content>
    </KobalteTooltip.Portal>
  )
}
