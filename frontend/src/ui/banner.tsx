import * as KobalteAlert from '@kobalte/core/alert'
import { AlertTriangle, X } from '@lucide/solid'
import { For, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { Button } from './button'
import { useUiMessages } from './use-ui-messages'

export interface BannerProps {
  items: readonly string[]
  dismissLabel?: string
  onDismiss: () => void
}

export function Banner(props: BannerProps) {
  const m = useUiMessages()
  return (
    <Show when={props.items.length > 0}>
      <div
        data-theme-surface="true"
        class={css({
          pointerEvents: 'auto',
          bg: 'bg.chrome',
          backdropFilter: 'auto',
          backdropBlur: 'chrome',
          borderBottom: 'hairline',
          _reducedTransparency: {
            bg: 'bg.surface',
            backdropBlur: 'none',
          },
        })}
      >
        <KobalteAlert.Root
          class={css({
            px: '4',
            py: '2',
            bg: 'status.warnSoft',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '3',
            opacity: 1,
            transitionProperty: 'opacity',
            transitionDuration: 'popover',
            transitionTimingFunction: 'out',
            _starting: {
              opacity: 0,
            },
          })}
        >
          <div class={css({ display: 'flex', alignItems: 'center', gap: '2', minW: '0', flex: '1' })}>
            <span
              class={css({
                color: 'status.warn',
                display: 'inline-flex',
                alignItems: 'center',
                flexShrink: 0,
              })}
            >
              <AlertTriangle size={15} />
            </span>
            <div class={css({ display: 'flex', flexDirection: 'column', gap: '0.5', minW: '0' })}>
              <For each={props.items}>
                {(item) => (
                  <p
                    class={css({
                      textStyle: 'meta',
                      color: 'fg.default',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    })}
                    title={item}
                  >
                    {item}
                  </p>
                )}
              </For>
            </div>
          </div>
          <Button
            variant="ghost"
            size="iconSm"
            aria-label={props.dismissLabel ?? m().common.dismissNotice}
            onClick={props.onDismiss}
          >
            <X size={14} />
          </Button>
        </KobalteAlert.Root>
      </div>
    </Show>
  )
}
