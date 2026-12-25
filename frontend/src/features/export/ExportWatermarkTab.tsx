import { Image, Type, X } from '@lucide/solid'
import { createEffect, createSignal, For, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import type {
  WatermarkAnchor,
  WatermarkColor,
  WatermarkFont,
  WatermarkMode,
  WatermarkOptions,
} from '@/lib/exportTemplate'
import { middleTruncate } from '@/lib/text'
import type { WatermarkLogoDTO } from '@/platform/bindings'
import { Button, SegmentedControl, Slider, Switch, TextField, TextFieldTextArea } from '@/ui'

export interface ExportWatermarkTabProps {
  watermark: WatermarkOptions
  onChange: (next: WatermarkOptions) => void
  logoMeta: WatermarkLogoDTO | null
  logoError: string | null
  pickingLogo: boolean
  onPickLogo: () => void
  onClearLogo: () => void
}

const MODE_OPTIONS: ReadonlyArray<{ value: WatermarkMode; label: string }> = [
  { value: 'none', label: 'Off' },
  { value: 'text', label: 'Text' },
  { value: 'logo', label: 'Logo' },
]

const FONT_OPTIONS: ReadonlyArray<{ value: WatermarkFont; label: string }> = [
  { value: 'sans', label: 'Sans' },
  { value: 'mono', label: 'Mono' },
  { value: 'italic', label: 'Italic' },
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

const emptyCardClass = css({
  p: '4',
  borderRadius: 'control',
  border: 'dashedHairline',
  bg: 'bg.fill',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  textAlign: 'center',
  gap: '2.5',
})

const quickActionsClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  flexWrap: 'wrap',
  justifyContent: 'center',
})

const textAreaClass = css({
  minH: 'exportQualityRowH',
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

const logoCardClass = css({
  p: '2.5',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.fill',
  display: 'flex',
  alignItems: 'center',
  gap: '3',
})

const logoThumbBoxClass = css({
  w: 'logoThumb',
  h: 'logoThumb',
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

const positionGridRowClass = css({
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0, 1fr)',
  gap: '4',
  alignItems: 'start',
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

const slidersColumnClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  minW: '0',
})

const errorTextClass = css({
  textStyle: 'meta',
  color: 'status.reject',
})

export function ExportWatermarkTab(props: ExportWatermarkTabProps) {
  const [textDraft, setTextDraft] = createSignal(untrack(() => props.watermark.text))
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

  const handleModeChange = (nextMode: WatermarkMode) => {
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
    props.onChange({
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
      props.onChange({ ...props.watermark, anchor: target.id })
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
      props.onChange({ ...props.watermark, color: target.id })
      colorRefs[next]?.focus()
    }
  }

  return (
    <div class={rootClass}>
      <div class={fieldGroupClass}>
        <span class={labelClass}>Watermark Mode</span>
        <SegmentedControl
          aria-label="Watermark mode"
          value={props.watermark.mode}
          onChange={handleModeChange}
          options={MODE_OPTIONS}
        />
      </div>

      <Show when={props.watermark.mode === 'none'}>
        <div class={emptyCardClass}>
          <span class={css({ textStyle: 'control', color: 'fg.default' })}>No watermark applied</span>
          <span class={hintClass}>
            Scale and position stay proportional to the photo short edge across portrait, landscape, and resized
            exports.
          </span>
          <div class={quickActionsClass}>
            <Button variant="secondary" size="sm" onClick={() => handleModeChange('text')}>
              <Type size={13} />
              Add Text Watermark
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleModeChange('logo')}>
              <Image size={13} />
              Add PNG Logo
            </Button>
          </div>
        </div>
      </Show>

      <Show when={props.watermark.mode === 'text'}>
        <div class={fieldGroupClass}>
          <div class={labelRowClass}>
            <span class={labelClass}>Watermark Text</span>
            <span class={hintClass}>Up to 3 lines</span>
          </div>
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
                props.onChange({ ...props.watermark, text: next })
              }}
            />
          </TextField>
          <Show when={textDraft().trim().length === 0}>
            <span class={hintClass}>Enter text to render a live watermark preview.</span>
          </Show>
        </div>

        <div class={fieldGroupClass}>
          <span class={labelClass}>Typeface</span>
          <SegmentedControl
            aria-label="Watermark typeface"
            value={props.watermark.font}
            onChange={(font) => props.onChange({ ...props.watermark, font })}
            options={FONT_OPTIONS}
          />
        </div>

        <div class={colorAndShadowRowClass}>
          <div class={fieldGroupClass}>
            <span class={labelClass}>Ink Swatch</span>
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
                      onClick={() => props.onChange({ ...props.watermark, color: swatch.id })}
                      onKeyDown={(e) => handleColorKeyDown(index(), e)}
                    >
                      <span class={swatchFillClass} data-swatch={swatch.id} />
                    </button>
                  )
                }}
              </For>
            </div>
          </div>

          <Switch
            label="Drop Shadow"
            checked={props.watermark.shadow}
            onChange={(shadow) => props.onChange({ ...props.watermark, shadow })}
          />
        </div>
      </Show>

      <Show when={props.watermark.mode === 'logo'}>
        <div class={fieldGroupClass}>
          <div class={labelRowClass}>
            <span class={labelClass}>PNG Logo</span>
            <span class={hintClass}>Supports transparent sRGB/P3 PNG</span>
          </div>
          <div class={logoCardClass}>
            <div class={logoThumbBoxClass}>
              <Show
                when={props.logoMeta?.previewDataUrl}
                fallback={<Image size={18} class={css({ color: 'fg.muted' })} />}
              >
                {(url) => <img src={url()} alt={props.logoMeta?.filename ?? 'Logo'} class={logoThumbImgClass} />}
              </Show>
            </div>
            <div class={css({ flex: '1', minW: '0', display: 'flex', flexDirection: 'column', gap: '0.5' })}>
              <span
                class={css({
                  textStyle: 'control',
                  color: 'fg.default',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                })}
                title={props.logoMeta?.path ?? props.watermark.logoPath}
              >
                {props.logoMeta
                  ? middleTruncate(props.logoMeta.filename, 26)
                  : props.watermark.logoPath
                    ? middleTruncate(props.watermark.logoPath, 26)
                    : 'No PNG logo chosen'}
              </span>
              <span class={css({ textStyle: 'mono', color: 'fg.muted' })}>
                <Show when={props.logoMeta} fallback="Transparent PNG up to 20 MiB">
                  {(meta) => `${meta().width} × ${meta().height} px`}
                </Show>
              </span>
            </div>
            <div class={css({ display: 'flex', alignItems: 'center', gap: '1', flexShrink: 0 })}>
              <Button variant="secondary" size="sm" disabled={props.pickingLogo} onClick={() => props.onPickLogo()}>
                {props.pickingLogo ? 'Choosing…' : props.logoMeta ? 'Replace…' : 'Choose PNG…'}
              </Button>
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
          </div>
          <Show when={props.logoError}>{(err) => <span class={errorTextClass}>{err()}</span>}</Show>
        </div>
      </Show>

      <Show when={props.watermark.mode !== 'none'}>
        <div class={fieldGroupClass}>
          <span class={labelClass}>Position & Scale</span>
          <div class={positionGridRowClass}>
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
                      onClick={() => props.onChange({ ...props.watermark, anchor: anchor.id })}
                      onKeyDown={(e) => handleAnchorKeyDown(index(), e)}
                    >
                      <span class={anchorDotClass} data-active={checked() ? 'true' : 'false'} />
                    </button>
                  )
                }}
              </For>
            </div>

            <div class={slidersColumnClass}>
              <Slider
                label="Size"
                value={props.watermark.sizePercent}
                minValue={props.watermark.mode === 'logo' ? 2 : 1}
                maxValue={props.watermark.mode === 'logo' ? 40 : 15}
                step={props.watermark.mode === 'logo' ? 1 : 0.5}
                valueText={`${props.watermark.sizePercent}%`}
                onChange={(sizePercent) => props.onChange({ ...props.watermark, sizePercent })}
              />
              <Slider
                label="Margin"
                value={props.watermark.marginPercent}
                minValue={0}
                maxValue={15}
                step={0.5}
                valueText={`${props.watermark.marginPercent}%`}
                onChange={(marginPercent) => props.onChange({ ...props.watermark, marginPercent })}
              />
              <Slider
                label="Opacity"
                value={props.watermark.opacity}
                minValue={10}
                maxValue={100}
                step={1}
                valueText={`${props.watermark.opacity}%`}
                onChange={(opacity) => props.onChange({ ...props.watermark, opacity })}
              />
            </div>
          </div>
        </div>
      </Show>
    </div>
  )
}
