import * as KobalteContextMenu from '@kobalte/core/context-menu'
import * as KobalteDropdownMenu from '@kobalte/core/dropdown-menu'
import type { JSX } from '@solidjs/web'
import { omit, Show } from 'solid-js'
import { cx } from 'styled-system/css'
import { menu } from 'styled-system/recipes'

export const DropdownMenu = KobalteDropdownMenu.Root
export const DropdownMenuTrigger = KobalteDropdownMenu.Trigger
export const ContextMenu = KobalteContextMenu.Root
export const ContextMenuTrigger = KobalteContextMenu.Trigger

export function DropdownMenuContent(props: { children: JSX.Element; class?: string }) {
  const styles = menu()
  return (
    <KobalteDropdownMenu.Portal>
      <KobalteDropdownMenu.Content class={cx(styles.content, props.class)}>
        {props.children}
      </KobalteDropdownMenu.Content>
    </KobalteDropdownMenu.Portal>
  )
}

export function ContextMenuContent(props: { children: JSX.Element; class?: string }) {
  const styles = menu()
  return (
    <KobalteContextMenu.Portal>
      <KobalteContextMenu.Content class={cx(styles.content, props.class)}>{props.children}</KobalteContextMenu.Content>
    </KobalteContextMenu.Portal>
  )
}

export interface MenuItemProps {
  tone?: 'default' | 'danger'
  disabled?: boolean
  shortcut?: string
  active?: boolean
  textValue?: string
  onSelect?: () => void
  class?: string
  children: JSX.Element
}

export function MenuItem(props: MenuItemProps) {
  const rest = omit(props, 'tone', 'shortcut', 'active', 'class', 'children')
  const styles = () => menu({ tone: props.tone })
  return (
    <KobalteDropdownMenu.Item
      data-active={props.active ? 'true' : undefined}
      class={cx(styles().item, props.class)}
      {...rest}
    >
      {props.children}
      <Show when={props.shortcut}>{(sc) => <span class={styles().shortcut}>{sc()}</span>}</Show>
    </KobalteDropdownMenu.Item>
  )
}

export function MenuSeparator(props: { class?: string }) {
  const styles = menu()
  return <KobalteDropdownMenu.Separator class={cx(styles.separator, props.class)} />
}

export const MenuGroup = KobalteDropdownMenu.Group

export function MenuGroupLabel(props: { children: JSX.Element; class?: string }) {
  const styles = menu()
  return (
    <KobalteDropdownMenu.GroupLabel class={cx(styles.groupLabel, props.class)}>
      {props.children}
    </KobalteDropdownMenu.GroupLabel>
  )
}
