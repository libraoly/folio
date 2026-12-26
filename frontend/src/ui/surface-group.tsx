import type { JSX } from '@solidjs/web'
import { css, cx } from 'styled-system/css'

export interface SurfaceGroupProps {
  divided?: boolean
  class?: string
  children: JSX.Element
}

const surfaceGroupClass = css({
  bg: 'bg.card',
  border: 'subtle',
  borderRadius: 'panel',
  display: 'flex',
  flexDirection: 'column',
  minW: '0',
  "&[data-divided='true'] > *:not(:last-child)": {
    borderBottom: 'subtle',
  },
})

export function SurfaceGroup(props: SurfaceGroupProps) {
  return (
    <div
      data-theme-surface="true"
      data-divided={props.divided ? 'true' : 'false'}
      class={cx(surfaceGroupClass, props.class)}
    >
      {props.children}
    </div>
  )
}
