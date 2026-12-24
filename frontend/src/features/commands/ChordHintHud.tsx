import { createFormatForDisplay, createHotkeyHints, type HotkeySequenceRegistrationView } from '@tanstack/solid-hotkeys'
import { createMemo, For, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { Kbd } from '@/ui'

const hudContainerClass = css({
  position: 'fixed',
  bottom: '4',
  left: '0',
  right: '0',
  zIndex: 'popover',
  display: 'flex',
  justifyContent: 'center',
  px: '4',
  pointerEvents: 'none',
})

const hudClass = css({
  pointerEvents: 'none',
  maxW: 'cmdk',
  px: '3',
  py: '2',
  bg: 'bg.float',
  border: 'floatTop',
  borderRadius: 'panel',
  boxShadow: 'float',
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '3',
  userSelect: 'none',
  opacity: 1,
  transitionProperty: 'opacity, transform',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  _starting: {
    opacity: 0,
    transform: 'translateY(6px) scale(0.97)',
  },
  _motionReduce: {
    transitionProperty: 'opacity',
    _starting: {
      opacity: 0,
    },
  },
})

const prefixGroupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  flexShrink: 0,
})

const thenLabelClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
})

const dividerClass = css({
  h: 'icon',
  borderLeft: 'hairline',
  flexShrink: 0,
})

const targetsWrapClass = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '2.5',
})

const targetItemClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  textStyle: 'meta',
  color: 'fg.default',
  whiteSpace: 'nowrap',
})

export function ChordHintHud() {
  const hints = createHotkeyHints()
  const formatForDisplay = createFormatForDisplay()

  const activeSequences = createMemo<HotkeySequenceRegistrationView[]>(() => {
    const out: HotkeySequenceRegistrationView[] = []
    for (const reg of hints()) {
      if (reg.kind === 'sequence' && reg.matchedStepCount > 0 && reg.status === 'active') {
        out.push(reg)
      }
    }
    return out
  })

  const prefixParts = createMemo<string[]>(() => {
    const first = activeSequences()[0]
    if (!first) {
      return []
    }
    const prefix = first.parsedSequence.slice(0, first.matchedStepCount)
    const parts = formatForDisplay(prefix, { parts: true })
    return parts.flat()
  })

  return (
    <Show when={activeSequences().length > 0}>
      <div class={hudContainerClass}>
        <div role="status" aria-live="polite" data-chord-hint-hud="true" class={hudClass}>
          <div class={prefixGroupClass}>
            <Kbd parts={prefixParts()} tone="default" />
            <span class={thenLabelClass}>then</span>
          </div>

          <span aria-hidden="true" class={dividerClass} />

          <div class={targetsWrapClass}>
            <For each={activeSequences()}>
              {(seq) => {
                const remainingSteps = () => {
                  const rest = seq.parsedSequence.slice(seq.matchedStepCount)
                  return formatForDisplay(rest, { parts: true })
                }
                const label = () => seq.options.meta?.name ?? seq.id
                return (
                  <span class={targetItemClass}>
                    <Kbd steps={remainingSteps()} />
                    <span>{label()}</span>
                  </span>
                )
              }}
            </For>
          </div>
        </div>
      </div>
    </Show>
  )
}
