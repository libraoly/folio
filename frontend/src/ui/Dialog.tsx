import * as KobalteDialog from '@kobalte/core/dialog'
import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { X } from '@lucide/solid'
import type { JSX } from '@solidjs/web'
import { createUniqueId, Show } from 'solid-js'
import { cx } from 'styled-system/css'
import { dialog } from 'styled-system/recipes'
import { Button } from './Button'

export interface DialogProps {
  open: boolean
  title: string
  description?: JSX.Element
  contentClass?: string
  hotkeyScope?: string
  onOpenChange: (open: boolean) => void
  children: JSX.Element
}

export function Dialog(props: DialogProps) {
  const styles = dialog()
  const defaultScope = `dialog-${createUniqueId()}`
  return (
    <KobalteDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <KobalteDialog.Portal>
        <KobalteDialog.Overlay class={styles.backdrop} />
        <div class={styles.positioner}>
          <KobalteDialog.Content class={cx(styles.content, props.contentClass)}>
            <div class={styles.header}>
              <KobalteDialog.Title class={styles.title}>{props.title}</KobalteDialog.Title>
              <KobalteDialog.CloseButton as={Button} variant="ghost" size="iconSm" aria-label="Close">
                <X size={14} />
              </KobalteDialog.CloseButton>
            </div>

            <Show when={props.description}>
              {(desc) => <KobalteDialog.Description class={styles.description}>{desc()}</KobalteDialog.Description>}
            </Show>

            <HotkeysProvider scope={props.hotkeyScope ?? defaultScope} exclusive enabled={props.open}>
              {props.children}
            </HotkeysProvider>
          </KobalteDialog.Content>
        </div>
      </KobalteDialog.Portal>
    </KobalteDialog.Root>
  )
}

export function DialogFooter(props: { children: JSX.Element }) {
  const styles = dialog()
  return <div class={styles.footer}>{props.children}</div>
}
