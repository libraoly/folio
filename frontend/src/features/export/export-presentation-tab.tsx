import { Image, X } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import type {
  FrameFields,
  FrameOptions,
  FrameTemplate,
  FrameTone,
  WatermarkAnchor,
  WatermarkColor,
  WatermarkMode,
  WatermarkOptions,
} from '@/lib/export-template'
import { middleTruncate } from '@/lib/text'
import type { ExportExifSummaryDTO, SystemFontDTO, WatermarkLogoDTO } from '@/platform/bindings'
import {
  Button,
  Combobox,
  Select,
  Switch,
  TextField,
  TextFieldTextArea,
  type ComboboxOption,
  type SelectOption,
} from '@/ui'
import { ExportFieldRow, ExportSliderRow } from './export-form'

export interface ExportPresentationTabProps {
  frame: FrameOptions
  onFrameChange: (next: FrameOptions) => void
  exifSummary: ExportExifSummaryDTO | null
  hasPreviewPhoto: boolean
  watermark: WatermarkOptions
  onWatermarkChange: (next: WatermarkOptions) => void
  systemFonts: readonly SystemFontDTO[]
  logoMeta: WatermarkLogoDTO | null
  logoError: string | null
  pickingLogo: boolean
  onPickLogo: () => void
  onClearLogo: () => void
}

const TEMPLATES: ReadonlyArray<{ id: FrameTemplate; label: string; caption: string }> = [
  { id: 'none', label: 'Off', caption: 'Full bleed' },
  { id: 'classic', label: 'Classic', caption: 'Bottom bar' },
  { id: 'gallery', label: 'Gallery', caption: 'Museum mat' },
  { id: 'darkroom', label: 'Darkroom', caption: 'Index bar' },
  { id: 'instant', label: 'Instant', caption: 'Polaroid' },
]

const TONE_OPTIONS: readonly SelectOption<FrameTone>[] = [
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

const MODE_OPTIONS: readonly SelectOption<WatermarkMode>[] = [
  { value: 'none', label: 'Off' },
  { value: 'text', label: 'Text' },
  { value: 'logo', label: 'Logo' },
]

const COLOR_SWATCHES: ReadonlyArray<{ id: WatermarkColor; label: string }> = [
  { id: 'white', label: 'Pure white' },
  { id: 'warm', label: 'Warm paper' },
  { id: 'silver', label: 'Silver gray' },
  { id: 'black', label: 'Charcoal black' },
]

const ANCHORS: ReadonlyArray<{ id: WatermarkAnchor; label: string }> = [
  { id: 'top-left', label: 'Top left' },
  { id: 'top-center', label: 'Top center' },
  { id: 'top-right', label: 'Top right' },
  { id: 'middle-left', label: 'Middle left' },
  { id: 'center', label: 'Center' },
  { id: 'middle-right', label: 'Middle right' },
  { id: 'bottom-left', label: 'Bottom left' },
  { id: 'bottom-center', label: 'Bottom center' },
  { id: 'bottom-right', label: 'Bottom right' },
]

interface FontComboboxOption extends ComboboxOption<string> {
  cssFamily: string
}

const rootClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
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

const dividerClass = css({
  borderTop: 'hairline',
  my: '0.5',
})

const textAreaClass = css({
  minH: 'textareaMinH',
})

const colorAndShadowRowClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  flexWrap: 'wrap',
})

const swatchGroupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
})

const swatchBtnClass = css({
  w: 'swatch',
  h: 'swatch',
  p: '0.5',
  borderRadius: 'full',
  border: 'hairline',
  bg: 'transparent',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  transitionProperty: 'border-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _active: {
    transform: 'scale(0.95)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '0.5',
  },
  "&[aria-checked='true']": {
    borderColor: 'accent.default',
  },
})

const swatchFillClass = css({
  w: 'full',
  h: 'full',
  borderRadius: 'full',
  border: 'hairline',
  "&[data-swatch='white']": {
    bg: 'swatch.paper',
  },
  "&[data-swatch='warm']": {
    bg: 'swatch.warm',
  },
  "&[data-swatch='silver']": {
    bg: 'swatch.silver',
  },
  "&[data-swatch='black']": {
    bg: 'swatch.darkroom',
  },
})

const logoRowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  minW: '0',
})

const logoTriggerClass = css({
  flex: '1',
  minW: '0',
  h: 'control',
  px: '2',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.fill',
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  textAlign: 'left',
  cursor: 'pointer',
  transitionProperty: 'background-color, border-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.raised',
  },
  _active: {
    transform: 'scale(0.99)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
  _disabled: {
    opacity: 0.42,
    cursor: 'not-allowed',
  },
})

const logoThumbBoxClass = css({
  w: 'swatch',
  h: 'swatch',
  borderRadius: 'photo',
  border: 'hairline',
  bg: 'bg.raised',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  overflow: 'hidden',
  flexShrink: 0,
})

const logoThumbImgClass = css({
  maxW: 'full',
  maxH: 'full',
  objectFit: 'contain',
})

const anchorGridClass = css({
  w: 'anchorGrid',
  h: 'anchorGrid',
  p: '1',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.canvas',
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gridTemplateRows: 'repeat(3, minmax(0, 1fr))',
  gap: '1',
  flexShrink: 0,
})

const anchorCellClass = css({
  borderRadius: 'photo',
  border: 'none',
  bg: 'transparent',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  transitionProperty: 'background-color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.fill',
  },
  _active: {
    transform: 'scale(0.92)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
  "&[aria-checked='true']": {
    bg: 'bg.raised',
  },
})

const anchorDotClass = css({
  w: 'anchorDot',
  h: 'anchorDot',
  borderRadius: 'full',
  bg: 'fg.muted',
  opacity: 0.45,
  transitionProperty: 'background-color, opacity, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  "&[data-active='true']": {
    bg: 'accent.default',
    opacity: 1,
    transform: 'scale(1.15)',
  },
})

const errorTextClass = css({
  textStyle: 'meta',
  color: 'status.reject',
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

export function ExportPresentationTab(props: ExportPresentationTabProps) {
  const [textDraft, setTextDraft] = createSignal(untrack(() => props.watermark.text))
  const templateRefs: Array<HTMLButtonElement | undefined> = []
  const anchorRefs: Array<HTMLButtonElement | undefined> = []
  const colorRefs: Array<HTMLButtonElement | undefined> = []

  createEffect(
    () => props.watermark.text,
    (text) => {
      if (text !== untrack(textDraft)) {
        setTextDraft(text)
      }
    },
  )

  const fontOptions = createMemo<readonly FontComboboxOption[]>(() => {
    if (props.systemFonts.length > 0) {
      return props.systemFonts.map((f) => ({
        value: f.id,
        label: f.label || f.family,
        cssFamily: f.cssFamily,
      }))
    }
    return [
      { value: 'sans', label: 'Default Sans', cssFamily: '' },
      { value: 'mono', label: 'Default Mono', cssFamily: '' },
      { value: 'italic', label: 'Default Italic', cssFamily: '' },
    ]
  })

  const watermarkActive = createMemo(
    () =>
      (props.watermark.mode === 'text' && props.watermark.text.trim().length > 0) ||
      (props.watermark.mode === 'logo' && Boolean(props.logoMeta || props.watermark.logoPath)),
  )

  const selectTemplate = (nextTemplate: FrameTemplate) => {
    const prev = props.frame
    let nextTone = prev.tone
    if (nextTemplate === 'darkroom' && prev.template !== 'darkroom') {
      nextTone = 'darkroom'
    } else if (nextTemplate !== 'darkroom' && prev.template === 'darkroom' && prev.tone === 'darkroom') {
      nextTone = 'paper'
    }
    props.onFrameChange({
      ...prev,
      template: nextTemplate,
      tone: nextTone,
    })
  }

  const toggleField = (key: keyof FrameFields) => {
    props.onFrameChange({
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
      templateRefs[next]?.focus()
    }
  }

  const handleWatermarkModeChange = (nextMode: WatermarkMode) => {
    const cur = props.watermark
    if (nextMode === cur.mode) {
      return
    }
    let nextSize = cur.sizePercent
    let nextOpacity = cur.opacity
    if (nextMode === 'logo' && cur.mode !== 'logo') {
      if (Math.abs(cur.sizePercent - 3.5) < 0.05 || cur.sizePercent > 40 || cur.sizePercent < 2) {
        nextSize = 8
      }
      if (cur.opacity === 75) {
        nextOpacity = 80
      }
    } else if (nextMode === 'text' && cur.mode === 'logo') {
      if (Math.abs(cur.sizePercent - 8) < 0.05 || cur.sizePercent > 15 || cur.sizePercent < 1) {
        nextSize = 3.5
      }
      if (cur.opacity === 80) {
        nextOpacity = 75
      }
    }
    props.onWatermarkChange({
      ...cur,
      mode: nextMode,
      sizePercent: nextSize,
      opacity: nextOpacity,
    })
  }

  const handleAnchorKeyDown = (idx: number, e: KeyboardEvent) => {
    const row = Math.floor(idx / 3)
    const col = idx % 3
    let nextRow = row
    let nextCol = col
    switch (e.key) {
      case 'ArrowRight':
        nextCol = (col + 1) % 3
        break
      case 'ArrowLeft':
        nextCol = (col + 2) % 3
        break
      case 'ArrowDown':
        nextRow = (row + 1) % 3
        break
      case 'ArrowUp':
        nextRow = (row + 2) % 3
        break
      default:
        return
    }
    e.preventDefault()
    const nextIdx = nextRow * 3 + nextCol
    const target = ANCHORS[nextIdx]
    if (target) {
      props.onWatermarkChange({ ...props.watermark, anchor: target.id })
      anchorRefs[nextIdx]?.focus()
    }
  }

  const handleColorKeyDown = (idx: number, e: KeyboardEvent) => {
    let next = -1
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      next = (idx + 1) % COLOR_SWATCHES.length
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      next = (idx - 1 + COLOR_SWATCHES.length) % COLOR_SWATCHES.length
    } else {
      return
    }
    e.preventDefault()
    const target = COLOR_SWATCHES[next]
    if (target) {
      props.onWatermarkChange({ ...props.watermark, color: target.id })
      colorRefs[next]?.focus()
    }
  }

  return (
    <div class={rootClass}>
      <div class={fieldGroupClass}>
        <div class={labelRowClass}>
          <span class={labelClass}>Frame</span>
          <span class={hintClass}>Border expands output dimensions</span>
        </div>
        <div role="radiogroup" aria-label="EXIF frame template" class={templateGridClass}>
          <For each={TEMPLATES}>
            {(tpl, index) => {
              const checked = () => props.frame.template === tpl.id
              return (
                <button
                  ref={(el) => {
                    templateRefs[index()] = el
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
        <ExportFieldRow label="Tone">
          <Select<FrameTone>
            aria-label="Frame tone"
            value={props.frame.tone}
            options={TONE_OPTIONS}
            onChange={(tone) => props.onFrameChange({ ...props.frame, tone })}
          />
        </ExportFieldRow>

        <ExportFieldRow label="Fields" align="start">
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
        </ExportFieldRow>

        <Show when={props.hasPreviewPhoto && props.exifSummary && !props.exifSummary.hasAny && !watermarkActive()}>
          <span class={hintClass}>
            No EXIF shooting metadata on this photo. Add overrides in the Inspector or enable a watermark below.
          </span>
        </Show>
      </Show>

      <div class={dividerClass} />

      <ExportFieldRow label="Watermark">
        <Select<WatermarkMode>
          aria-label="Watermark mode"
          value={props.watermark.mode}
          options={MODE_OPTIONS}
          onChange={handleWatermarkModeChange}
        />
      </ExportFieldRow>

      <Show when={props.watermark.mode === 'text'}>
        <ExportFieldRow label="Text" align="start">
          <TextField size="sm" value={textDraft()}>
            <TextFieldTextArea
              aria-label="Watermark text"
              placeholder="© Your Name"
              maxlength={200}
              class={textAreaClass}
              value={textDraft()}
              onInput={(e) => {
                const next = e.currentTarget.value
                setTextDraft(next)
                props.onWatermarkChange({ ...props.watermark, text: next })
              }}
            />
          </TextField>
        </ExportFieldRow>

        <ExportFieldRow label="Font">
          <Combobox<string>
            aria-label="Watermark font"
            value={props.watermark.font}
            options={fontOptions()}
            placeholder="Search fonts…"
            emptyText="No matching font"
            onChange={(font) => props.onWatermarkChange({ ...props.watermark, font })}
            renderOption={(opt) => {
              const cssFamily = (opt as FontComboboxOption).cssFamily
              return (
                <span style={cssFamily ? { 'font-family': `"${cssFamily}", sans-serif` } : undefined}>{opt.label}</span>
              )
            }}
          />
        </ExportFieldRow>

        <Show when={props.frame.template === 'none'}>
          <ExportFieldRow label="Color">
            <div class={colorAndShadowRowClass}>
              <div role="radiogroup" aria-label="Watermark color" class={swatchGroupClass}>
                <For each={COLOR_SWATCHES}>
                  {(swatch, index) => {
                    const checked = () => props.watermark.color === swatch.id
                    return (
                      <button
                        ref={(el) => {
                          colorRefs[index()] = el
                        }}
                        type="button"
                        role="radio"
                        aria-label={swatch.label}
                        aria-checked={checked() ? 'true' : 'false'}
                        tabindex={checked() ? 0 : -1}
                        title={swatch.label}
                        class={swatchBtnClass}
                        onClick={() => props.onWatermarkChange({ ...props.watermark, color: swatch.id })}
                        onKeyDown={(e) => handleColorKeyDown(index(), e)}
                      >
                        <span class={swatchFillClass} data-swatch={swatch.id} />
                      </button>
                    )
                  }}
                </For>
              </div>
              <Switch
                label="Shadow"
                checked={props.watermark.shadow}
                onChange={(shadow) => props.onWatermarkChange({ ...props.watermark, shadow })}
              />
            </div>
          </ExportFieldRow>
        </Show>
      </Show>

      <Show when={props.watermark.mode === 'logo'}>
        <ExportFieldRow label="Logo" align={props.logoError ? 'start' : 'center'}>
          <div class={css({ display: 'flex', flexDirection: 'column', gap: '1', minW: '0' })}>
            <div class={logoRowClass}>
              <button
                type="button"
                class={logoTriggerClass}
                aria-label={props.logoMeta ? 'Replace PNG logo' : 'Choose PNG logo'}
                disabled={props.pickingLogo}
                onClick={() => props.onPickLogo()}
              >
                <div class={logoThumbBoxClass}>
                  <Show
                    when={props.logoMeta?.previewDataUrl}
                    fallback={<Image size={14} class={css({ color: 'fg.muted' })} />}
                  >
                    {(url) => <img src={url()} alt={props.logoMeta?.filename ?? 'Logo'} class={logoThumbImgClass} />}
                  </Show>
                </div>
                <span
                  class={css({
                    textStyle: 'meta',
                    color: props.logoMeta || props.watermark.logoPath ? 'fg.default' : 'fg.muted',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    minW: '0',
                    flex: '1',
                  })}
                  title={props.logoMeta?.path ?? props.watermark.logoPath}
                >
                  {props.pickingLogo
                    ? 'Choosing…'
                    : props.logoMeta
                      ? middleTruncate(props.logoMeta.filename, 24)
                      : props.watermark.logoPath
                        ? middleTruncate(props.watermark.logoPath, 24)
                        : 'Choose PNG logo…'}
                </span>
                <Show when={props.logoMeta}>
                  {(meta) => (
                    <span class={css({ textStyle: 'mono', color: 'fg.muted', flexShrink: 0 })}>
                      {meta().width}×{meta().height}
                    </span>
                  )}
                </Show>
              </button>
              <Show when={props.logoMeta || props.watermark.logoPath}>
                <Button
                  variant="ghost"
                  size="iconSm"
                  aria-label="Clear watermark logo"
                  onClick={() => props.onClearLogo()}
                >
                  <X size={14} />
                </Button>
              </Show>
            </div>
            <Show when={props.logoError}>{(err) => <span class={errorTextClass}>{err()}</span>}</Show>
          </div>
        </ExportFieldRow>
      </Show>

      <Show when={props.watermark.mode !== 'none'}>
        <Show when={props.frame.template === 'none'}>
          <ExportFieldRow label="Position" align="start">
            <div role="radiogroup" aria-label="Watermark position" class={anchorGridClass}>
              <For each={ANCHORS}>
                {(anchor, index) => {
                  const checked = () => props.watermark.anchor === anchor.id
                  return (
                    <button
                      ref={(el) => {
                        anchorRefs[index()] = el
                      }}
                      type="button"
                      role="radio"
                      aria-label={anchor.label}
                      aria-checked={checked() ? 'true' : 'false'}
                      tabindex={checked() ? 0 : -1}
                      title={anchor.label}
                      class={anchorCellClass}
                      onClick={() => props.onWatermarkChange({ ...props.watermark, anchor: anchor.id })}
                      onKeyDown={(e) => handleAnchorKeyDown(index(), e)}
                    >
                      <span class={anchorDotClass} data-active={checked() ? 'true' : 'false'} />
                    </button>
                  )
                }}
              </For>
            </div>
          </ExportFieldRow>
        </Show>

        <ExportSliderRow
          label="Size"
          value={props.watermark.sizePercent}
          minValue={props.watermark.mode === 'logo' ? 2 : 1}
          maxValue={props.watermark.mode === 'logo' ? 40 : 15}
          step={props.watermark.mode === 'logo' ? 1 : 0.5}
          suffix="%"
          aria-label="Watermark size"
          onChange={(sizePercent) => props.onWatermarkChange({ ...props.watermark, sizePercent })}
        />

        <Show when={props.frame.template === 'none'}>
          <ExportSliderRow
            label="Margin"
            value={props.watermark.marginPercent}
            minValue={0}
            maxValue={15}
            step={0.5}
            suffix="%"
            aria-label="Watermark margin"
            onChange={(marginPercent) => props.onWatermarkChange({ ...props.watermark, marginPercent })}
          />
        </Show>

        <ExportSliderRow
          label="Opacity"
          value={props.watermark.opacity}
          minValue={10}
          maxValue={100}
          step={1}
          suffix="%"
          aria-label="Watermark opacity"
          onChange={(opacity) => props.onWatermarkChange({ ...props.watermark, opacity })}
        />
      </Show>
    </div>
  )
}
