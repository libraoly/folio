import * as KobalteDialog from '@kobalte/core/dialog'
import { HotkeysProvider } from '@tanstack/solid-hotkeys'
import { X } from '@lucide/solid'
import type { JSX } from '@solidjs/web'
import { createEffect, createUniqueId, Show } from 'solid-js'
import { cx } from 'styled-system/css'
import { dialog } from 'styled-system/recipes'
import { Button } from './button'
import { useUiMessages } from './use-ui-messages'

export interface DialogProps {
  open: boolean
  title: string
  description?: JSX.Element
  closeLabel?: string
  contentClass?: string
  headerClass?: string
  hotkeyScope?: string
  onOpenChange: (open: boolean) => void
  onOpenAutoFocus?: (event: Event) => void
  onCloseAutoFocus?: (event: Event) => void
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  children: JSX.Element
}

const DEFAULT_BODY_FOCUS_SELECTOR =
  'input:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]):not([data-dialog-close="true"]), a[href]:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"]):not([data-dialog-close="true"])'

export function Dialog(props: DialogProps) {
  const styles = dialog()
  const m = useUiMessages()
  const defaultScope = `dialog-${createUniqueId()}`
  let contentEl: HTMLDivElement | undefined

  const handleOpenAutoFocus = (event: Event) => {
    props.onOpenAutoFocus?.(event)
    if (event.defaultPrevented || !contentEl) {
      return
    }
    const autofocusTarget = contentEl.querySelector<HTMLElement>('[autofocus]:not([disabled]):not([tabindex="-1"])')
    const bodyTarget = autofocusTarget ?? contentEl.querySelector<HTMLElement>(DEFAULT_BODY_FOCUS_SELECTOR)
    event.preventDefault()
    if (bodyTarget) {
      bodyTarget.focus()
    } else {
      contentEl.focus()
    }
  }

  const handleCloseAutoFocus = (event: Event) => {
    props.onCloseAutoFocus?.(event)
    if (
      !event.defaultPrevented &&
      contentEl &&
      document.activeElement instanceof HTMLElement &&
      contentEl.contains(document.activeElement)
    ) {
      document.activeElement.blur()
    }
  }

  createEffect(
    () => props.open,
    (isOpen) => {
      if (
        !isOpen &&
        contentEl &&
        document.activeElement instanceof HTMLElement &&
        contentEl.contains(document.activeElement)
      ) {
        document.activeElement.blur()
      }
    },
  )

  return (
    <KobalteDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <KobalteDialog.Portal>
        <KobalteDialog.Overlay class={styles.backdrop} />
        <div class={styles.positioner}>
          <KobalteDialog.Content
            ref={(el) => {
              contentEl = el
            }}
            class={cx(styles.content, props.contentClass)}
            onOpenAutoFocus={handleOpenAutoFocus}
            onCloseAutoFocus={handleCloseAutoFocus}
            onEscapeKeyDown={props.onEscapeKeyDown}
          >
            <div class={cx(styles.header, props.headerClass)}>
              <KobalteDialog.Title class={styles.title}>{props.title}</KobalteDialog.Title>
              <KobalteDialog.CloseButton
                as={Button}
                variant="ghost"
                size="iconSm"
                aria-label={props.closeLabel ?? m().common.close}
                data-dialog-close="true"
              >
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
