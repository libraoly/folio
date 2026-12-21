import type { JSX } from '@solidjs/web'
import { omit } from 'solid-js'
import { css, cx } from 'styled-system/css'

export type BadgeTone = 'neutral' | 'warn' | 'accent' | 'pick' | 'reject'
export type BadgePad = 'sm' | 'md'

export interface BadgeProps extends Omit<JSX.HTMLAttributes<HTMLSpanElement>, 'class'> {
  tone?: BadgeTone
  pad?: BadgePad
  class?: string
}

const badgeBaseClass = css({
  borderRadius: 'badge',
  textStyle: 'badge',
  fontVariantNumeric: 'tabular-nums',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  flexShrink: 0,
})

const toneClasses: Record<BadgeTone, string> = {
  neutral: css({ bg: 'bg.fill', color: 'fg.muted' }),
  warn: css({ bg: 'status.warnSoft', color: 'status.warn' }),
  accent: css({ bg: 'accent.soft', color: 'accent.default' }),
  pick: css({ bg: 'status.pickSoft', color: 'status.pick' }),
  reject: css({ bg: 'status.rejectSoft', color: 'status.reject' }),
}

const padClasses: Record<BadgePad, string> = {
  sm: css({ px: '1' }),
  md: css({ px: '1.5' }),
}

export function Badge(props: BadgeProps) {
  const rest = omit(props, 'tone', 'pad', 'class', 'children')
  return (
    <span
      class={cx(badgeBaseClass, toneClasses[props.tone ?? 'neutral'], padClasses[props.pad ?? 'sm'], props.class)}
      {...rest}
    >
      {props.children}
    </span>
  )
}
