import { createHotkey, useAppHotkeys } from '@tanstack/solid-hotkeys'
import { createEffect, createSignal } from 'solid-js'
import { css } from 'styled-system/css'
import { useMessages, useWorkspaceStore } from '@/stores'
import { Dialog } from '@/ui'
import { folioAppHotkeys } from './app-hotkeys'
import { ShortcutReferenceList } from './shortcut-reference-list'

const dialogContentClass = css({
  maxW: 'shortcutsModalW',
  gap: '3',
})

const scrollAreaClass = css({
  maxH: 'shortcutsModalMaxH',
  overflowY: 'auto',
  pr: '1',
})

interface ShortcutsDialogBodyProps {
  open: boolean
  query: string
  onQueryChange: (next: string) => void
  onInputRef: (el: HTMLInputElement) => void
  onClose: () => void
  onOpenCommandPalette: () => void
}

function ShortcutsDialogBody(props: ShortcutsDialogBodyProps) {
  const appHotkeys = useAppHotkeys()

  createHotkey(
    () => appHotkeys()['help.shortcuts'] ?? folioAppHotkeys['help.shortcuts'],
    () => {
      props.onClose()
    },
    () => ({
      scope: 'shortcuts-help',
      enabled: props.open,
      ignoreInputs: props.query.length > 0 ? 'auto' : false,
    }),
  )

  createHotkey(
    () => appHotkeys()['command.palette'] ?? folioAppHotkeys['command.palette'],
    () => {
      props.onOpenCommandPalette()
    },
    () => ({
      scope: 'shortcuts-help',
      enabled: props.open,
    }),
  )

  return (
    <ShortcutReferenceList
      layout="double"
      query={props.query}
      onQueryChange={props.onQueryChange}
      onInputRef={props.onInputRef}
      onEscapeEmpty={props.onClose}
      listClass={scrollAreaClass}
    />
  )
}

export function ShortcutsDialog() {
  const workspace = useWorkspaceStore()
  const m = useMessages()
  const [query, setQuery] = createSignal('')
  let inputEl: HTMLInputElement | undefined

  createEffect(
    () => workspace.shortcutsHelpOpen(),
    (isOpen) => {
      if (!isOpen) {
        setQuery('')
      }
    },
  )

  return (
    <Dialog
      open={workspace.shortcutsHelpOpen()}
      onOpenChange={workspace.setShortcutsHelpOpen}
      title={m().shortcuts.dialogTitle}
      hotkeyScope="shortcuts-help"
      contentClass={dialogContentClass}
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        inputEl?.focus()
      }}
      onEscapeKeyDown={(e) => {
        if (e.isComposing || e.keyCode === 229) {
          e.preventDefault()
          return
        }
        if (query().length > 0) {
          e.preventDefault()
          setQuery('')
          inputEl?.focus()
        }
      }}
    >
      <ShortcutsDialogBody
        open={workspace.shortcutsHelpOpen()}
        query={query()}
        onQueryChange={setQuery}
        onInputRef={(el) => {
          inputEl = el
        }}
        onClose={() => workspace.setShortcutsHelpOpen(false)}
        onOpenCommandPalette={() => {
          workspace.setShortcutsHelpOpen(false)
          workspace.openCommandPalette()
        }}
      />
    </Dialog>
  )
}
