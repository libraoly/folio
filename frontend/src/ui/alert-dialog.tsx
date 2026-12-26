import * as KobalteAlertDialog from '@kobalte/core/alert-dialog'
import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import type { JSX } from '@solidjs/web'
import { createUniqueId, Show } from 'solid-js'
import { dialog } from 'styled-system/recipes'
import { Button } from './button'
import { useUiMessages } from './use-ui-messages'

export interface AlertDialogProps {
  open: boolean
  title: string
  description?: JSX.Element
  cancelLabel?: string
  cancelDisabled?: boolean
  hotkeyScope?: string
  onOpenChange: (open: boolean) => void
  action: JSX.Element
  children?: JSX.Element
}

export function AlertDialog(props: AlertDialogProps) {
  const styles = dialog()
  const m = useUiMessages()
  const defaultScope = `alert-dialog-${createUniqueId()}`
  return (
    <KobalteAlertDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <KobalteAlertDialog.Portal>
        <KobalteAlertDialog.Overlay class={styles.backdrop} />
        <div class={styles.positioner}>
          <KobalteAlertDialog.Content class={styles.content}>
            <HotkeysProvider scope={props.hotkeyScope ?? defaultScope} exclusive enabled={props.open}>
              <KobalteAlertDialog.Title class={styles.title}>{props.title}</KobalteAlertDialog.Title>
              <Show when={props.description}>
                {(desc) => (
                  <KobalteAlertDialog.Description class={styles.description}>{desc()}</KobalteAlertDialog.Description>
                )}
              </Show>

              {props.children}

              <div class={styles.footer}>
                <KobalteAlertDialog.CloseButton
                  as={Button}
                  variant="secondary"
                  size="md"
                  disabled={props.cancelDisabled}
                >
                  {props.cancelLabel ?? m().common.cancel}
                </KobalteAlertDialog.CloseButton>
                {props.action}
              </div>
            </HotkeysProvider>
          </KobalteAlertDialog.Content>
        </div>
      </KobalteAlertDialog.Portal>
    </KobalteAlertDialog.Root>
  )
}
