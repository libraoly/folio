import { ChevronDown, ChevronRight, Copy, FolderOpen } from '@lucide/solid'
import { createMemo, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { formatCapturedAt, formatFileSize, formatGPS } from '@/lib/exif'
import type { AssetDetailDTO } from '@/platform/bindings'
import { detectIsMacDesktop } from '@/platform/runtime'
import { useMessages } from '@/stores'
import { Button, SurfaceGroup, Tooltip, TooltipContent, TooltipTrigger } from '@/ui'

export interface FileDetailsSectionProps {
  detail: AssetDetailDTO
  onRevealInFileManager?: (assetId: number) => void
  onCopyPath?: (assetId: number) => void
}

const sectionBlockClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
})

const sectionTitleClass = css({
  textStyle: 'meta',
  fontWeight: 'medium',
  color: 'fg.muted',
})

const infoRowClass = css({
  minH: 'row',
  py: '1.5',
  px: '2.5',
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: '2',
})

const infoKeyClass = css({
  w: 'inspectorKeyW',
  flexShrink: 0,
  textStyle: 'meta',
  color: 'fg.secondary',
})

const infoValueClass = css({
  flex: '1',
  minW: '0',
  textAlign: 'right',
  textStyle: 'mono',
  color: 'fg.default',
  wordBreak: 'break-word',
})

const infoMonoValueClass = css({
  flex: '1',
  minW: '0',
  textAlign: 'right',
  textStyle: 'meta',
  fontFamily: 'mono',
  color: 'fg.secondary',
  wordBreak: 'break-all',
})

const pathValueWrapClass = css({
  flex: '1',
  minW: '0',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  gap: '1',
})

const pathActionsClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.5',
  flexShrink: 0,
})

const moreToggleClass = css({
  w: 'full',
  minH: 'row',
  px: '2.5',
  py: '1.5',
  bg: 'transparent',
  border: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  textStyle: 'meta',
  color: 'fg.secondary',
  cursor: 'pointer',
  textAlign: 'left',
  _hover: {
    bg: 'bg.fill',
    color: 'fg.default',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '-0.5',
  },
})

export function FileDetailsSection(props: FileDetailsSectionProps) {
  const m = useMessages()
  const isMac = detectIsMacDesktop()
  const [expanded, setExpanded] = createSignal(false)
  const revealLabel = () => (isMac ? m().inspector.revealInFinder : m().inspector.revealInFileManager)
  const gpsText = createMemo(() =>
    formatGPS(props.detail.exifMeta.gpsLat, props.detail.exifMeta.gpsLon, props.detail.exifMeta.gpsAlt),
  )

  return (
    <section class={sectionBlockClass} aria-label={m().inspector.fileDetailsAria}>
      <span class={sectionTitleClass}>{m().inspector.fileDevice}</span>
      <SurfaceGroup divided>
        <div class={infoRowClass}>
          <span class={infoKeyClass}>{m().inspector.folder}</span>
          <span class={infoValueClass}>{props.detail.rootLabel || '—'}</span>
        </div>
        <div class={infoRowClass}>
          <span class={infoKeyClass}>{m().inspector.path}</span>
          <div class={pathValueWrapClass}>
            <span class={infoMonoValueClass}>{props.detail.asset.relPath}</span>
            <Show when={props.onCopyPath || props.onRevealInFileManager}>
              <div class={pathActionsClass}>
                <Show when={props.onCopyPath}>
                  {(onCopy) => (
                    <Tooltip>
                      <TooltipTrigger
                        as={Button}
                        variant="ghost"
                        size="iconSm"
                        aria-label={m().inspector.copyPath}
                        onClick={() => onCopy()(props.detail.asset.id)}
                      >
                        <Copy size={12} />
                      </TooltipTrigger>
                      <TooltipContent>{m().inspector.copyPath}</TooltipContent>
                    </Tooltip>
                  )}
                </Show>
                <Show when={props.onRevealInFileManager && props.detail.asset.status === 'online'}>
                  <Tooltip>
                    <TooltipTrigger
                      as={Button}
                      variant="ghost"
                      size="iconSm"
                      aria-label={revealLabel()}
                      onClick={() => props.onRevealInFileManager?.(props.detail.asset.id)}
                    >
                      <FolderOpen size={12} />
                    </TooltipTrigger>
                    <TooltipContent>{revealLabel()}</TooltipContent>
                  </Tooltip>
                </Show>
              </div>
            </Show>
          </div>
        </div>
        <div class={infoRowClass}>
          <span class={infoKeyClass}>{m().inspector.size}</span>
          <span class={infoValueClass}>{formatFileSize(props.detail.sizeBytes)}</span>
        </div>

        <button
          type="button"
          class={moreToggleClass}
          aria-expanded={expanded() ? 'true' : 'false'}
          onClick={() => setExpanded((prev) => !prev)}
        >
          <span>{expanded() ? m().inspector.lessFileInfo : m().inspector.moreFileInfo}</span>
          <Show when={expanded()} fallback={<ChevronRight size={13} />}>
            <ChevronDown size={13} />
          </Show>
        </button>

        <Show when={expanded()}>
          <div class={infoRowClass}>
            <span class={infoKeyClass}>{m().inspector.fileModified}</span>
            <span class={infoValueClass}>{formatCapturedAt(props.detail.mtimeMs)}</span>
          </div>
          <div class={infoRowClass}>
            <span class={infoKeyClass}>{m().inspector.colorSpace}</span>
            <span class={infoValueClass}>{props.detail.exifMeta.colorSpace || '—'}</span>
          </div>
          <Show when={gpsText()}>
            {(gps) => (
              <div class={infoRowClass}>
                <span class={infoKeyClass}>{m().inspector.location}</span>
                <span class={infoValueClass}>{gps()}</span>
              </div>
            )}
          </Show>
          <Show when={props.detail.exifMeta.cameraSerial}>
            {(serial) => (
              <div class={infoRowClass}>
                <span class={infoKeyClass}>{m().inspector.bodySerial}</span>
                <span class={infoMonoValueClass}>{serial()}</span>
              </div>
            )}
          </Show>
          <Show when={props.detail.exifMeta.lensSerial}>
            {(serial) => (
              <div class={infoRowClass}>
                <span class={infoKeyClass}>{m().inspector.lensSerial}</span>
                <span class={infoMonoValueClass}>{serial()}</span>
              </div>
            )}
          </Show>
        </Show>
      </SurfaceGroup>
    </section>
  )
}
