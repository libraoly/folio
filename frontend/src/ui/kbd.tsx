import { For, Show } from 'solid-js'
import { css, cx } from 'styled-system/css'
import { useUiMessages } from './use-ui-messages'

export interface KbdProps {
  parts?: readonly string[]
  steps?: readonly (readonly string[])[]
  label?: string
  stepSeparator?: string
  size?: 'sm' | 'md'
  tone?: 'muted' | 'default'
  class?: string
}

const groupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  flexShrink: 0,
  userSelect: 'none',
})

const chordClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.5',
  flexShrink: 0,
})

const keycapClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minW: 'kbdMin',
  h: 'kbdMin',
  px: '1',
  borderRadius: 'badge',
  border: 'hairline',
  bg: 'bg.fill',
  fontFamily: 'mono',
  fontSize: 'badge',
  lineHeight: 'badge',
  fontWeight: 'medium',
  color: 'fg.muted',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  userSelect: 'none',
  "&[data-size='md']": {
    px: '1.5',
    py: '0.5',
  },
  "&[data-tone='default']": {
    color: 'fg.default',
  },
})

const stepSepClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
  userSelect: 'none',
})

export function Kbd(props: KbdProps) {
  const m = useUiMessages()
  const size = () => props.size ?? 'sm'
  const tone = () => props.tone ?? 'muted'

  return (
    <span dir="ltr" aria-hidden="true" class={cx(groupClass, props.class)}>
      <Show
        when={props.steps && props.steps.length > 0}
        fallback={
          <Show
            when={props.parts && props.parts.length > 0}
            fallback={
              <Show when={props.label}>
                {(text) => (
                  <kbd class={keycapClass} data-size={size()} data-tone={tone()}>
                    {text()}
                  </kbd>
                )}
              </Show>
            }
          >
            <span class={chordClass}>
              <For each={props.parts ?? []} keyed={false}>
                {(part) => (
                  <kbd class={keycapClass} data-size={size()} data-tone={tone()}>
                    {part()}
                  </kbd>
                )}
              </For>
            </span>
          </Show>
        }
      >
        <For each={props.steps ?? []} keyed={false}>
          {(step, idx) => (
            <>
              <Show when={idx > 0}>
                <span class={stepSepClass}>{props.stepSeparator ?? m().common.kbdThen}</span>
              </Show>
              <span class={chordClass}>
                <For each={step()} keyed={false}>
                  {(part) => (
                    <kbd class={keycapClass} data-size={size()} data-tone={tone()}>
                      {part()}
                    </kbd>
                  )}
                </For>
              </span>
            </>
          )}
        </For>
      </Show>
    </span>
  )
}
