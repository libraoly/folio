import * as KobalteToast from '@kobalte/core/toast'
import { AlertCircle, AlertTriangle, CheckCircle2, X } from '@lucide/solid'
import { createEffect, createMemo, Match, onSettled, Show, Switch } from 'solid-js'
import { toast } from 'styled-system/recipes'
import { token } from 'styled-system/tokens'
import { Button } from './button'
import { useUiMessages } from './use-ui-messages'

export type ToastTone = 'default' | 'error' | 'warn' | 'success'

export interface ToastRegionProps {
  topInset?: number
}

export function ToastRegion(props: ToastRegionProps) {
  const styles = toast()
  return (
    <KobalteToast.Region
      limit={3}
      swipeDirection="right"
      pauseOnInteraction
      pauseOnPageIdle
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
  title: string | null
  description?: string | null
  seq?: number
  tone?: ToastTone
  persistent?: boolean
  duration?: number
  actionLabel?: string
  onAction?: () => void
  dismissLabel?: string
  onDismiss: () => void
}

function ToneIcon(props: { tone: ToastTone }) {
  return (
    <Switch fallback={null}>
      <Match when={props.tone === 'error'}>
        <AlertCircle size={15} />
      </Match>
      <Match when={props.tone === 'warn'}>
        <AlertTriangle size={15} />
      </Match>
      <Match when={props.tone === 'success'}>
        <CheckCircle2 size={15} />
      </Match>
    </Switch>
  )
}

// Bridges a controlled notice into Kobalte's imperative toaster so stores keep owning the
// notice state; persistent by default unless persistent={false} is passed.
export function Toast(props: ToastProps) {
  const m = useUiMessages()
  const shownTitle = createMemo<string>((prev) => props.title ?? prev ?? '')
  const shownDescription = createMemo<string>((prev) => {
    if (props.title) {
      return props.description ?? ''
    }
    return prev ?? ''
  })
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
    const activeTone = () => props.tone ?? 'default'
    const styles = () => toast({ tone: activeTone() })
    const isPersistent = () => props.persistent ?? true
    const hasDescription = () => shownDescription().length > 0
    return (
      <KobalteToast.Root
        toastId={toastProps.toastId}
        persistent={isPersistent()}
        duration={isPersistent() ? undefined : (props.duration ?? 5000)}
        priority={activeTone() === 'error' ? 'high' : 'low'}
        data-multiline={hasDescription() ? 'true' : 'false'}
        class={styles().root}
      >
        <Show when={activeTone() !== 'default'}>
          <span aria-hidden="true" data-multiline={hasDescription() ? 'true' : 'false'} class={styles().icon}>
            <ToneIcon tone={activeTone()} />
          </span>
        </Show>
        <div class={styles().body}>
          <KobalteToast.Title class={styles().title}>{shownTitle()}</KobalteToast.Title>
          <Show when={shownDescription()}>
            {(desc) => <KobalteToast.Description class={styles().description}>{desc()}</KobalteToast.Description>}
          </Show>
        </div>
        <div class={styles().actions}>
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
            aria-label={props.dismissLabel ?? m().common.dismissNotice}
          >
            <X size={13} />
          </KobalteToast.CloseButton>
        </div>
      </KobalteToast.Root>
    )
  }

  createEffect(
    () => ({ title: props.title, seq: props.seq }),
    ({ title, seq }) => {
      if (title) {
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
