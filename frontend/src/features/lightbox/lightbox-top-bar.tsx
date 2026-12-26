import { Ban, Eye, EyeOff, Flag, Maximize2, Minimize2, PanelRight, Share } from '@lucide/solid'
import { Show } from 'solid-js'
import { css } from 'styled-system/css'
import { ShortcutTooltip, useHotkeyAria } from '@/features/commands'
import { formatLocaleNumber } from '@/lib/i18n'
import { middleTruncate } from '@/lib/text'
import type { AssetDTO, ExportProgressDTO } from '@/platform/bindings'
import { useMessages } from '@/stores'
import { Badge, Button, ProgressRing, StarRating } from '@/ui'

export interface LightboxTopBarProps {
  asset: AssetDTO
  activeIndex: number
  totalAssets: number
  chromeHidden: boolean
  inspectorOpen: boolean
  isZoomed: boolean
  zoomLabel: string
  canZoom: boolean
  showTrafficLightInset?: boolean
  windowFocused?: boolean
  exportProgress?: ExportProgressDTO | null
  onSetRating: (assetId: number, rating: number) => void
  onSetPickStatus: (assetId: number, pickStatus: 'none' | 'pick' | 'reject') => void
  onToggleZoom: () => void
  onToggleChrome: () => void
  onToggleInspector: () => void
  onExport?: () => void
}

const topBarClass = css({
  h: 'topbarLightbox',
  flexShrink: 0,
  px: '3',
  bg: 'bg.surface',
  borderBottom: 'hairline',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  '& > *': {
    transitionProperty: 'opacity',
    transitionDuration: 'press',
    transitionTimingFunction: 'out',
  },
  "&[data-window-focused='false'] > *": {
    opacity: 0.6,
  },
  "&[data-hidden='true']": {
    display: 'none',
  },
  _motionReduce: {
    '& > *': {
      transitionDuration: 'instant',
    },
  },
})

const trafficLightsSpacerClass = css({
  w: 'trafficLights',
  h: 'controlSm',
  flexShrink: 0,
})

const topLeftClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2.5',
  minW: '0',
  flex: '1',
})

const filenameClass = css({
  textStyle: 'control',
  color: 'fg.default',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const counterClass = css({
  textStyle: 'mono',
  fontVariantNumeric: 'tabular-nums',
  color: 'fg.secondary',
  flexShrink: 0,
})

const topRightClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  flexShrink: 0,
})

const exportStatusPillClass = css({
  h: 'controlSm',
  px: '2',
  borderRadius: 'full',
  bg: 'bg.fill',
  border: 'hairline',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  flexShrink: 0,
})

const exportStatusTextClass = css({
  textStyle: 'mono',
  fontVariantNumeric: 'tabular-nums',
  color: 'fg.secondary',
})

const triageQuickGroupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  pr: '1',
  borderRight: 'hairline',
})

const zoomLabelClass = css({
  display: 'inline-block',
  minW: 'zoomReadout',
  textStyle: 'mono',
  fontVariantNumeric: 'tabular-nums',
  textAlign: 'right',
})

const flagPillBtnClass = css({
  h: 'controlSm',
  w: 'controlSm',
  borderRadius: 'control',
  border: 'none',
  bg: 'transparent',
  color: 'fg.secondary',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  transitionProperty: 'background-color, color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.fill',
    color: 'fg.default',
  },
  _active: {
    transform: 'scale(0.95)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
  _motionReduce: {
    transitionProperty: 'background-color, color',
    _active: {
      transform: 'none',
    },
  },
  "&[data-tone='pick'][data-active='true']": {
    bg: 'status.pickSoft',
    color: 'status.pick',
  },
  "&[data-tone='reject'][data-active='true']": {
    bg: 'status.rejectSoft',
    color: 'status.reject',
  },
})

export function LightboxTopBar(props: LightboxTopBarProps) {
  const m = useMessages()
  const pickAria = useHotkeyAria(() => 'triage.pick')
  const rejectAria = useHotkeyAria(() => 'triage.reject')
  const zoomAria = useHotkeyAria(() => 'lightbox.toggleZoom')
  const chromeAria = useHotkeyAria(() => 'lightbox.toggleChrome')
  const inspectorAria = useHotkeyAria(() => 'view.toggleInspector')
  const exportAria = useHotkeyAria(() => 'export.open')

  return (
    <header
      class={topBarClass}
      data-hidden={props.chromeHidden ? 'true' : 'false'}
      data-window-focused={props.windowFocused === false ? 'false' : 'true'}
      inert={props.chromeHidden}
      style={{ '--wails-draggable': 'drag' }}
    >
      <div class={topLeftClass}>
        <Show when={props.showTrafficLightInset}>
          <div data-traffic-lights-spacer="true" class={trafficLightsSpacerClass} />
        </Show>

        <span class={filenameClass} title={props.asset.filename}>
          {middleTruncate(props.asset.filename, 36)}
        </span>

        <span class={counterClass}>
          {props.activeIndex + 1} / {props.totalAssets}
        </span>

        <Show when={props.asset.width > 0 && props.asset.height > 0}>
          <span class={counterClass}>
            {props.asset.width} × {props.asset.height}
          </span>
        </Show>

        <Badge tone="neutral" pad="sm">
          2560px sRGB
        </Badge>
      </div>

      <div class={topRightClass} style={{ '--wails-draggable': 'no-drag' }}>
        <div class={triageQuickGroupClass}>
          <StarRating
            value={props.asset.rating}
            onChange={(rating) => props.onSetRating(props.asset.id, rating)}
            label={m().lightbox.ratingAria}
          />
          <ShortcutTooltip label={m().batch.pick} hotkeyId="triage.pick">
            <button
              type="button"
              class={flagPillBtnClass}
              data-tone="pick"
              data-active={props.asset.pickStatus === 'pick' ? 'true' : 'false'}
              aria-label={m().lightbox.pickPhotoAria}
              aria-pressed={props.asset.pickStatus === 'pick' ? 'true' : 'false'}
              aria-keyshortcuts={pickAria()}
              onClick={() => props.onSetPickStatus(props.asset.id, props.asset.pickStatus === 'pick' ? 'none' : 'pick')}
            >
              <Flag size={13} />
            </button>
          </ShortcutTooltip>
          <ShortcutTooltip label={m().batch.reject} hotkeyId="triage.reject">
            <button
              type="button"
              class={flagPillBtnClass}
              data-tone="reject"
              data-active={props.asset.pickStatus === 'reject' ? 'true' : 'false'}
              aria-label={m().lightbox.rejectPhotoAria}
              aria-pressed={props.asset.pickStatus === 'reject' ? 'true' : 'false'}
              aria-keyshortcuts={rejectAria()}
              onClick={() =>
                props.onSetPickStatus(props.asset.id, props.asset.pickStatus === 'reject' ? 'none' : 'reject')
              }
            >
              <Ban size={13} />
            </button>
          </ShortcutTooltip>
        </div>

        <ShortcutTooltip label={m().lightbox.zoomTooltip} hotkeyId="lightbox.toggleZoom">
          <Button
            variant="ghost"
            size="sm"
            disabled={!props.canZoom}
            aria-label={props.isZoomed ? m().lightbox.zoomToFitAria : m().lightbox.zoomTo100Aria}
            aria-pressed={props.isZoomed ? 'true' : 'false'}
            aria-keyshortcuts={zoomAria()}
            onClick={() => props.onToggleZoom()}
          >
            <Show when={!props.isZoomed} fallback={<Minimize2 size={13} />}>
              <Maximize2 size={13} />
            </Show>
            <span class={zoomLabelClass}>{props.zoomLabel}</span>
          </Button>
        </ShortcutTooltip>

        <ShortcutTooltip
          label={props.chromeHidden ? m().lightbox.showChrome : m().lightbox.hideChrome}
          hotkeyId="lightbox.toggleChrome"
        >
          <Button
            variant="ghost"
            size="iconSm"
            aria-label={m().lightbox.toggleChromeAria}
            aria-pressed={!props.chromeHidden ? 'true' : 'false'}
            aria-keyshortcuts={chromeAria()}
            onClick={() => props.onToggleChrome()}
          >
            <Show when={props.chromeHidden} fallback={<EyeOff size={14} />}>
              <Eye size={14} />
            </Show>
          </Button>
        </ShortcutTooltip>

        <ShortcutTooltip label={m().topBar.toggleInspector} hotkeyId="view.toggleInspector">
          <Button
            variant="ghost"
            size="iconSm"
            aria-label={m().topBar.toggleInspector}
            aria-pressed={props.inspectorOpen ? 'true' : 'false'}
            aria-keyshortcuts={inspectorAria()}
            onClick={() => props.onToggleInspector()}
          >
            <PanelRight size={14} />
          </Button>
        </ShortcutTooltip>

        <Show when={props.exportProgress?.active ? props.exportProgress : null}>
          {(prog) => (
            <div
              class={exportStatusPillClass}
              role="status"
              aria-live="polite"
              aria-label={
                prog().total > 0
                  ? m().lightbox.exportingCount(prog().completed, prog().total)
                  : m().lightbox.exportingLabel
              }
            >
              <ProgressRing
                size={13}
                tone="accent"
                value={prog().completed}
                maxValue={Math.max(1, prog().total)}
                indeterminate={prog().total <= 0}
                aria-hidden="true"
              />
              <Show when={prog().total > 0}>
                <span class={exportStatusTextClass}>
                  {`${formatLocaleNumber(prog().completed)}/${formatLocaleNumber(prog().total)}`}
                </span>
              </Show>
            </div>
          )}
        </Show>

        <Show when={props.onExport}>
          {(onExport) => (
            <ShortcutTooltip label={m().lightbox.exportPhoto} hotkeyId="export.open">
              <Button
                variant="primary"
                size="sm"
                disabled={props.asset.status !== 'online'}
                aria-label={m().lightbox.exportPhoto}
                aria-keyshortcuts={exportAria()}
                onClick={() => onExport()()}
              >
                <Share size={13} />
                <span>{m().common.export}</span>
              </Button>
            </ShortcutTooltip>
          )}
        </Show>
      </div>
    </header>
  )
}
