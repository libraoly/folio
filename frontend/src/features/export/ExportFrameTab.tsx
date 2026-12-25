import { For, Show } from 'solid-js'
import { css } from 'styled-system/css'
import type { FrameFields, FrameOptions, FrameTemplate, FrameTone } from '@/lib/exportTemplate'
import type { ExportExifSummaryDTO } from '@/platform/bindings'
import { SegmentedControl } from '@/ui'

export interface ExportFrameTabProps {
  frame: FrameOptions
  onChange: (next: FrameOptions) => void
  exifSummary: ExportExifSummaryDTO | null
  hasPreviewPhoto: boolean
}

const TEMPLATES: ReadonlyArray<{ id: FrameTemplate; label: string; caption: string }> = [
  { id: 'none', label: 'Off', caption: 'Full bleed' },
  { id: 'classic', label: 'Classic', caption: 'Bottom bar' },
  { id: 'gallery', label: 'Gallery', caption: 'Museum mat' },
  { id: 'darkroom', label: 'Darkroom', caption: 'Index bar' },
  { id: 'instant', label: 'Instant', caption: 'Polaroid' },
]

const TONE_OPTIONS: ReadonlyArray<{ value: FrameTone; label: string }> = [
  { value: 'paper', label: 'Paper' },
  { value: 'warm', label: 'Warm' },
  { value: 'darkroom', label: 'Darkroom' },
]

const FIELD_TOGGLES: ReadonlyArray<{ key: keyof FrameFields; label: string }> = [
  { key: 'camera', label: 'Camera' },
  { key: 'lens', label: 'Lens' },
  { key: 'settings', label: 'Settings' },
  { key: 'date', label: 'Date' },
  { key: 'title', label: 'Title' },
]

const rootClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
})

const fieldGroupClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1.5',
})

const labelRowClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
})

const labelClass = css({
  textStyle: 'meta',
  fontWeight: 'medium',
  color: 'fg.secondary',
})

const hintClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
})

const templateGridClass = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: '2',
})

const templateCardClass = css({
  p: '2',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.fill',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: '1.5',
  cursor: 'pointer',
  userSelect: 'none',
  transitionProperty: 'background-color, border-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.raised',
  },
  _active: {
    transform: 'scale(0.97)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '0.5',
  },
  "&[aria-checked='true']": {
    borderColor: 'accent.default',
    bg: 'bg.surface',
  },
})

const cardThumbBaseClass = css({
  w: 'frameCardThumbW',
  h: 'frameCardThumbH',
  borderRadius: 'photo',
  border: 'hairline',
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  flexShrink: 0,
  bg: 'swatch.paper',
  p: '0',
  "&[data-template='gallery'], &[data-template='instant']": {
    pt: '1',
    px: '1',
    pb: '0',
  },
  "&[data-template='darkroom']": {
    bg: 'swatch.darkroom',
    pt: '0.5',
    px: '0.5',
    pb: '0',
  },
})

const cardThumbInnerClass = css({
  w: 'full',
  h: 'full',
  display: 'flex',
  flexDirection: 'column',
})

const cardThumbPhotoClass = css({
  flex: '1',
  minH: '0',
  w: 'full',
  bg: 'bg.scrim',
  "&[data-dark='true']": {
    bg: 'bg.raised',
  },
})

const cardThumbFooterClass = css({
  w: 'full',
  h: 'frameThumbFooterH',
  px: '1',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '1',
  flexShrink: 0,
  "&[data-align='split']": {
    justifyContent: 'space-between',
  },
  "&[data-template='instant']": {
    h: 'frameThumbInstantH',
  },
})

const cardThumbIndexBarClass = css({
  w: 'accentBarW',
  h: 'frameThumbBarH',
  bg: 'accent.default',
  borderRadius: 'full',
})

const cardThumbLinePrimaryClass = css({
  w: 'frameThumbLineW',
  h: 'frameThumbLineH',
  bg: 'swatch.darkroom',
  opacity: 0.72,
  borderRadius: 'full',
  "&[data-wide='true']": {
    w: 'frameThumbLineWideW',
  },
  "&[data-dark='true']": {
    bg: 'swatch.paper',
  },
})

const cardThumbLineSecondaryClass = css({
  w: 'frameThumbLineShortW',
  h: 'frameThumbLineH',
  bg: 'fg.muted',
  opacity: 0.65,
  borderRadius: 'full',
  "&[data-dark='true']": {
    bg: 'swatch.silver',
  },
})

const chipRowClass = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '1.5',
})

const fieldChipClass = css({
  h: 'chip',
  px: '2.5',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.surface',
  color: 'fg.secondary',
  textStyle: 'meta',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  cursor: 'pointer',
  userSelect: 'none',
  transitionProperty: 'border-color, color, background-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.fill',
    color: 'fg.default',
  },
  _active: {
    transform: 'scale(0.97)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '0.5',
  },
  "&[aria-pressed='true']": {
    borderColor: 'accent.default',
    color: 'fg.default',
  },
})

const summaryBoxClass = css({
  p: '2.5',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.fill',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
})

const summaryRowClass = css({
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: '2',
  minW: '0',
})

function TemplateSchematic(props: { template: FrameTemplate }) {
  const isDark = () => props.template === 'darkroom'
  const isSplit = () => props.template === 'classic' || props.template === 'darkroom'
  const isWide = () => props.template === 'gallery' || props.template === 'instant'

  return (
    <div aria-hidden="true" class={cardThumbBaseClass} data-template={props.template}>
      <div class={cardThumbInnerClass}>
        <div class={cardThumbPhotoClass} data-dark={isDark() ? 'true' : 'false'} />
        <Show when={props.template !== 'none'}>
          <div class={cardThumbFooterClass} data-align={isSplit() ? 'split' : 'center'} data-template={props.template}>
            <div class={css({ display: 'flex', alignItems: 'center', gap: '0.5' })}>
              <Show when={props.template === 'darkroom'}>
                <span class={cardThumbIndexBarClass} />
              </Show>
              <span
                class={cardThumbLinePrimaryClass}
                data-wide={isWide() ? 'true' : 'false'}
                data-dark={isDark() ? 'true' : 'false'}
              />
            </div>
            <Show when={isSplit()}>
              <span class={cardThumbLineSecondaryClass} data-dark={isDark() ? 'true' : 'false'} />
            </Show>
          </div>
        </Show>
      </div>
    </div>
  )
}

export function ExportFrameTab(props: ExportFrameTabProps) {
  const itemRefs: Array<HTMLButtonElement | undefined> = []

  const selectTemplate = (nextTemplate: FrameTemplate) => {
    const prev = props.frame
    let nextTone = prev.tone
    if (nextTemplate === 'darkroom' && prev.template !== 'darkroom') {
      nextTone = 'darkroom'
    } else if (nextTemplate !== 'darkroom' && prev.template === 'darkroom' && prev.tone === 'darkroom') {
      nextTone = 'paper'
    }
    props.onChange({
      ...prev,
      template: nextTemplate,
      tone: nextTone,
    })
  }

  const toggleField = (key: keyof FrameFields) => {
    props.onChange({
      ...props.frame,
      fields: {
        ...props.frame.fields,
        [key]: !props.frame.fields[key],
      },
    })
  }

  const handleCardKeyDown = (idx: number, e: KeyboardEvent) => {
    let next = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      next = (idx + 1) % TEMPLATES.length
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      next = (idx - 1 + TEMPLATES.length) % TEMPLATES.length
    } else {
      return
    }
    e.preventDefault()
    const target = TEMPLATES[next]
    if (target) {
      selectTemplate(target.id)
      itemRefs[next]?.focus()
    }
  }

  const activeFieldList = () => {
    const summary = props.exifSummary
    if (!summary) {
      return []
    }
    const items: Array<{ label: string; value: string }> = []
    if (props.frame.fields.camera && summary.camera) items.push({ label: 'Camera', value: summary.camera })
    if (props.frame.fields.lens && summary.lens) items.push({ label: 'Lens', value: summary.lens })
    if (props.frame.fields.settings && summary.settings) items.push({ label: 'Settings', value: summary.settings })
    if (props.frame.fields.date && summary.date) items.push({ label: 'Date', value: summary.date })
    if (props.frame.fields.title && summary.title) items.push({ label: 'Title', value: summary.title })
    return items
  }

  return (
    <div class={rootClass}>
      <div class={fieldGroupClass}>
        <div class={labelRowClass}>
          <span class={labelClass}>Frame Template</span>
          <span class={hintClass}>Border expands output dimensions</span>
        </div>
        <div role="radiogroup" aria-label="EXIF frame template" class={templateGridClass}>
          <For each={TEMPLATES}>
            {(tpl, index) => {
              const checked = () => props.frame.template === tpl.id
              return (
                <button
                  ref={(el) => {
                    itemRefs[index()] = el
                  }}
                  type="button"
                  role="radio"
                  aria-checked={checked() ? 'true' : 'false'}
                  tabindex={checked() ? 0 : -1}
                  class={templateCardClass}
                  onClick={() => selectTemplate(tpl.id)}
                  onKeyDown={(e) => handleCardKeyDown(index(), e)}
                >
                  <TemplateSchematic template={tpl.id} />
                  <div class={css({ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0' })}>
                    <span class={css({ textStyle: 'meta', fontWeight: 'medium', color: 'fg.default' })}>
                      {tpl.label}
                    </span>
                    <span class={css({ textStyle: 'badge', color: 'fg.muted' })}>{tpl.caption}</span>
                  </div>
                </button>
              )
            }}
          </For>
        </div>
      </div>

      <Show when={props.frame.template !== 'none'}>
        <div class={fieldGroupClass}>
          <span class={labelClass}>Frame Tone</span>
          <SegmentedControl
            aria-label="Frame tone"
            value={props.frame.tone}
            onChange={(tone) => props.onChange({ ...props.frame, tone })}
            options={TONE_OPTIONS}
          />
        </div>

        <div class={fieldGroupClass}>
          <div class={labelRowClass}>
            <span class={labelClass}>Shooting Fields</span>
            <span class={hintClass}>Missing or hidden fields omit cleanly</span>
          </div>
          <div class={chipRowClass}>
            <For each={FIELD_TOGGLES}>
              {(item) => (
                <button
                  type="button"
                  aria-pressed={props.frame.fields[item.key] ? 'true' : 'false'}
                  class={fieldChipClass}
                  onClick={() => toggleField(item.key)}
                >
                  {item.label}
                </button>
              )}
            </For>
          </div>
        </div>

        <Show when={props.hasPreviewPhoto}>
          <div class={summaryBoxClass}>
            <span class={labelClass}>Preview Photo EXIF</span>
            <Show
              when={activeFieldList().length > 0}
              fallback={
                <span class={hintClass}>
                  {props.exifSummary && !props.exifSummary.hasAny
                    ? 'No EXIF shooting metadata on this photo. Add overrides in the Inspector to print them.'
                    : 'Selected fields are empty or hidden for this photo.'}
                </span>
              }
            >
              <For each={activeFieldList()}>
                {(entry) => (
                  <div class={summaryRowClass}>
                    <span class={css({ textStyle: 'meta', color: 'fg.muted', flexShrink: 0 })}>{entry.label}</span>
                    <span
                      class={css({
                        textStyle: 'mono',
                        color: 'fg.default',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      })}
                    >
                      {entry.value}
                    </span>
                  </div>
                )}
              </For>
            </Show>
          </div>
        </Show>
      </Show>
    </div>
  )
}
