import * as KobalteDialog from '@kobalte/core/dialog'
import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import type { JSX } from '@solidjs/web'
import { css } from 'styled-system/css'
import { commandDialog } from 'styled-system/recipes'

export interface CommandDialogProps {
  open: boolean
  ariaLabel: string
  hotkeyScope?: string
  onOpenChange: (open: boolean) => void
  onOpenAutoFocus?: (event: Event) => void
  onCloseAutoFocus?: (event: Event) => void
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  children: JSX.Element
}

const srOnlyTitleClass = css({
  position: 'absolute',
  w: '0',
  h: '0',
  overflow: 'hidden',
  opacity: 0,
  pointerEvents: 'none',
})

export function CommandDialog(props: CommandDialogProps) {
  const styles = commandDialog()
  return (
    <KobalteDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <KobalteDialog.Portal>
        <KobalteDialog.Overlay class={styles.backdrop} />
        <div class={styles.positioner}>
          <KobalteDialog.Content
            class={styles.content}
            onOpenAutoFocus={props.onOpenAutoFocus}
            onCloseAutoFocus={props.onCloseAutoFocus}
            onEscapeKeyDown={props.onEscapeKeyDown}
          >
            <KobalteDialog.Title class={srOnlyTitleClass}>{props.ariaLabel}</KobalteDialog.Title>
            <HotkeysProvider scope={props.hotkeyScope ?? 'command-palette'} exclusive enabled={props.open}>
              {props.children}
            </HotkeysProvider>
          </KobalteDialog.Content>
        </div>
      </KobalteDialog.Portal>
    </KobalteDialog.Root>
  )
}
