import * as KobalteContextMenu from '@kobalte/core/context-menu'
import * as KobalteDropdownMenu from '@kobalte/core/dropdown-menu'
import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import type { JSX } from '@solidjs/web'
import { createContext, createSignal, createUniqueId, omit, Show, untrack, useContext, type Accessor } from 'solid-js'
import { cx } from 'styled-system/css'
import { menu } from 'styled-system/recipes'

const MenuOpenContext = createContext<Accessor<boolean>>(() => true)

export function DropdownMenu(props: KobalteDropdownMenu.DropdownMenuRootProps) {
  const [internalOpen, setInternalOpen] = createSignal(untrack(() => props.defaultOpen ?? false))
  const isOpen = () => props.open ?? internalOpen()
  const rest = omit(props, 'open', 'onOpenChange')

  return (
    <MenuOpenContext value={isOpen}>
      <KobalteDropdownMenu.Root
        open={props.open}
        onOpenChange={(next) => {
          setInternalOpen(next)
          props.onOpenChange?.(next)
        }}
        {...rest}
      />
    </MenuOpenContext>
  )
}

export const DropdownMenuTrigger = KobalteDropdownMenu.Trigger

export function ContextMenu(props: KobalteContextMenu.ContextMenuRootProps) {
  const [internalOpen, setInternalOpen] = createSignal(false)
  const rest = omit(props, 'onOpenChange')

  return (
    <MenuOpenContext value={internalOpen}>
      <KobalteContextMenu.Root
        onOpenChange={(next) => {
          setInternalOpen(next)
          props.onOpenChange?.(next)
        }}
        {...rest}
      />
    </MenuOpenContext>
  )
}

export const ContextMenuTrigger = KobalteContextMenu.Trigger

export function DropdownMenuContent(props: { children: JSX.Element; class?: string }) {
  const styles = menu()
  const isOpen = useContext(MenuOpenContext)
  const scopeId = `menu-${createUniqueId()}`
  return (
    <KobalteDropdownMenu.Portal>
      <KobalteDropdownMenu.Content class={cx(styles.content, props.class)} data-kb-top-layer="">
        <HotkeysProvider scope={scopeId} exclusive enabled={isOpen()}>
          {props.children}
        </HotkeysProvider>
      </KobalteDropdownMenu.Content>
    </KobalteDropdownMenu.Portal>
  )
}

export function ContextMenuContent(props: { children: JSX.Element; class?: string }) {
  const styles = menu()
  const isOpen = useContext(MenuOpenContext)
  const scopeId = `context-menu-${createUniqueId()}`
  return (
    <KobalteContextMenu.Portal>
      <KobalteContextMenu.Content class={cx(styles.content, props.class)}>
        <HotkeysProvider scope={scopeId} exclusive enabled={isOpen()}>
          {props.children}
        </HotkeysProvider>
      </KobalteContextMenu.Content>
    </KobalteContextMenu.Portal>
  )
}

export interface MenuItemProps {
  tone?: 'default' | 'danger'
  disabled?: boolean
  shortcut?: JSX.Element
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
