import * as KobalteToast from '@kobalte/core/toast'
import { X } from '@lucide/solid'
import { createEffect, createMemo, onSettled, Show } from 'solid-js'
import { toast } from 'styled-system/recipes'
import { token } from 'styled-system/tokens'
import { Button } from './Button'

export type ToastTone = 'default' | 'error' | 'warn' | 'success'

export interface ToastRegionProps {
  topInset?: number
}

export function ToastRegion(props: ToastRegionProps) {
  const styles = toast()
  return (
    <KobalteToast.Region
      class={styles.region}
      style={
        props.topInset === undefined ? undefined : { top: `calc(${props.topInset}px + ${token.var('spacing.4')})` }
      }
    >
      <KobalteToast.List class={styles.list} />
    </KobalteToast.Region>
  )
}

export interface ToastProps {
  message: string | null
  seq?: number
  tone?: ToastTone
  persistent?: boolean
  duration?: number
  actionLabel?: string
  onAction?: () => void
  dismissLabel?: string
  onDismiss: () => void
}

// Bridges a controlled message into Kobalte's imperative toaster so stores keep owning the
// notice state; persistent by default unless persistent={false} is passed.
export function Toast(props: ToastProps) {
  const shownMessage = createMemo<string>((prev) => props.message ?? prev ?? '')
  let activeId: number | undefined
  let lastSeq: number | undefined

  const dismissActive = () => {
    if (activeId !== undefined) {
      const id = activeId
      activeId = undefined
      KobalteToast.toaster.dismiss(id)
    }
  }

  const renderToast = (toastProps: { toastId: number }) => {
    onSettled(() => () => {
      if (activeId === toastProps.toastId) {
        activeId = undefined
        props.onDismiss()
      }
    })
    const styles = () => toast({ tone: props.tone ?? 'default' })
    const isPersistent = () => props.persistent ?? true
    return (
      <KobalteToast.Root
        toastId={toastProps.toastId}
        persistent={isPersistent()}
        duration={isPersistent() ? undefined : props.duration}
        priority={props.tone === 'error' ? 'high' : 'low'}
        class={styles().root}
      >
        <KobalteToast.Title class={styles().message}>{shownMessage()}</KobalteToast.Title>
        <Show when={props.actionLabel && props.onAction}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              props.onAction?.()
              dismissActive()
            }}
          >
            {props.actionLabel}
          </Button>
        </Show>
        <KobalteToast.CloseButton
          as={Button}
          variant="ghost"
          size="iconXs"
          aria-label={props.dismissLabel ?? 'Dismiss notice'}
        >
          <X size={13} />
        </KobalteToast.CloseButton>
      </KobalteToast.Root>
    )
  }

  createEffect(
    () => ({ message: props.message, seq: props.seq }),
    ({ message, seq }) => {
      if (message) {
        if (activeId !== undefined && seq !== undefined && seq !== lastSeq) {
          dismissActive()
        }
        lastSeq = seq
        activeId ??= KobalteToast.toaster.show(renderToast)
        return
      }
      lastSeq = seq
      dismissActive()
    },
  )

  onSettled(() => dismissActive)

  return null
}
