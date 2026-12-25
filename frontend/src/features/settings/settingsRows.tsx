import type { JSX } from '@solidjs/web'
import { Show } from 'solid-js'
import { css } from 'styled-system/css'

const groupClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  minW: '0',
})

const groupHeaderClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  pb: '1',
  borderBottom: 'hairline',
})

const groupTitleWrapClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '0.5',
  minW: '0',
})

const groupTitleClass = css({
  textStyle: 'badge',
  letterSpacing: 'kicker',
  textTransform: 'uppercase',
  color: 'fg.muted',
})

const groupDescClass = css({
  textStyle: 'meta',
  color: 'fg.secondary',
})

const groupListClass = css({
  display: 'flex',
  flexDirection: 'column',
  '& > *:not(:last-child)': {
    borderBottom: 'hairline',
  },
})

const rowClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '4',
  py: '3',
  minH: 'control',
  minW: '0',
  "&[data-align='start']": {
    alignItems: 'flex-start',
  },
})

const rowTextClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '0.5',
  minW: '0',
  flex: '1',
})

const rowLabelClass = css({
  textStyle: 'control',
  color: 'fg.default',
})

const rowDescClass = css({
  textStyle: 'meta',
  color: 'fg.secondary',
})

const rowControlClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: '2',
  flexShrink: 0,
  minW: '0',
})

const blockRowClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2.5',
  py: '3',
  minW: '0',
})

export interface SettingsGroupProps {
  title: string
  description?: string
  action?: JSX.Element
  children: JSX.Element
}

export function SettingsGroup(props: SettingsGroupProps) {
  return (
    <section class={groupClass}>
      <div class={groupHeaderClass}>
        <div class={groupTitleWrapClass}>
          <h3 class={groupTitleClass}>{props.title}</h3>
          <Show when={props.description}>{(desc) => <p class={groupDescClass}>{desc()}</p>}</Show>
        </div>
        <Show when={props.action}>{(act) => <div>{act()}</div>}</Show>
      </div>
      <div class={groupListClass}>{props.children}</div>
    </section>
  )
}

export interface SettingsRowProps {
  label: string
  description?: string
  align?: 'center' | 'start'
  children: JSX.Element
}

export function SettingsRow(props: SettingsRowProps) {
  return (
    <div class={rowClass} data-align={props.align ?? 'center'}>
      <div class={rowTextClass}>
        <span class={rowLabelClass}>{props.label}</span>
        <Show when={props.description}>{(desc) => <span class={rowDescClass}>{desc()}</span>}</Show>
      </div>
      <div class={rowControlClass}>{props.children}</div>
    </div>
  )
}

export function SettingsBlockRow(props: { children: JSX.Element }) {
  return <div class={blockRowClass}>{props.children}</div>
}
