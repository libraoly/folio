import { Show, type Accessor } from 'solid-js'
import { Portal } from '@solidjs/web'
import { css } from 'styled-system/css'
import type { DragGhostState } from './grid-drag'

const ghostWrapClass = css({
  position: 'fixed',
  top: '0',
  left: '0',
  zIndex: 'popover',
  pointerEvents: 'none',
  borderRadius: 'photo',
  border: 'accent',
  bg: 'bg.raised',
  boxShadow: 'float',
  overflow: 'hidden',
  willChange: 'transform',
})

const ghostImgClass = css({
  display: 'block',
  w: 'full',
  h: 'full',
  objectFit: 'cover',
})

const ghostCountBadgeClass = css({
  position: 'absolute',
  top: '1.5',
  right: '1.5',
  px: '1.5',
  py: '0.5',
  borderRadius: 'full',
  bg: 'accent.default',
  color: 'fg.onAccent',
  textStyle: 'mono',
  fontSize: 'badge',
  fontWeight: 'semibold',
  boxShadow: 'subtle',
})

export function GridDragGhost(props: {
  ghost: Accessor<DragGhostState | null>
  setGhostEl: (el: HTMLDivElement | undefined) => void
}) {
  return (
    <Show when={props.ghost()}>
      {(g) => (
        <Portal>
          <div
            ref={(el) => props.setGhostEl(el)}
            data-drag-ghost="true"
            aria-hidden="true"
            style={{
              width: `${g().width}px`,
              height: `${g().height}px`,
              transform: `translate3d(${g().initialX}px, ${g().initialY}px, 0) scale(1.03)`,
            }}
            class={ghostWrapClass}
          >
            <img src={g().thumbUrl} alt="" draggable="false" class={ghostImgClass} />
            <Show when={g().count > 1}>
              <span class={ghostCountBadgeClass}>{g().count}</span>
            </Show>
          </div>
        </Portal>
      )}
    </Show>
  )
}
