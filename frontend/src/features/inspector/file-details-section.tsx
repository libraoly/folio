import { createMemo, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { formatCapturedAt, formatFileSize, formatGPS } from '@/lib/exif'
import type { AssetDetailDTO } from '@/platform/bindings'

export interface FileDetailsSectionProps {
  detail: AssetDetailDTO
}

const sectionBlockClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
})

const sectionTitleClass = css({
  textStyle: 'meta',
  letterSpacing: 'kicker',
  fontWeight: 'medium',
  color: 'fg.muted',
  textTransform: 'uppercase',
})

const infoTableClass = css({
  borderTop: 'hairline',
  display: 'flex',
  flexDirection: 'column',
})

const infoRowClass = css({
  minH: 'row',
  py: '1.5',
  px: '1',
  borderBottom: 'hairline',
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

export function FileDetailsSection(props: FileDetailsSectionProps) {
  const gpsText = createMemo(() =>
    formatGPS(props.detail.exifMeta.gpsLat, props.detail.exifMeta.gpsLon, props.detail.exifMeta.gpsAlt),
  )

  return (
    <section class={sectionBlockClass} aria-label="File details">
      <span class={sectionTitleClass}>File & Device</span>
      <div class={infoTableClass}>
        <div class={infoRowClass}>
          <span class={infoKeyClass}>Folder</span>
          <span class={infoValueClass}>{props.detail.rootLabel || '—'}</span>
        </div>
        <div class={infoRowClass}>
          <span class={infoKeyClass}>Path</span>
          <span class={infoMonoValueClass}>{props.detail.asset.relPath}</span>
        </div>
        <div class={infoRowClass}>
          <span class={infoKeyClass}>Size</span>
          <span class={infoValueClass}>{formatFileSize(props.detail.sizeBytes)}</span>
        </div>
        <div class={infoRowClass}>
          <span class={infoKeyClass}>File Modified</span>
          <span class={infoValueClass}>{formatCapturedAt(props.detail.mtimeMs)}</span>
        </div>
        <div class={infoRowClass}>
          <span class={infoKeyClass}>Color Space</span>
          <span class={infoValueClass}>{props.detail.exifMeta.colorSpace || '—'}</span>
        </div>
        <Show when={gpsText()}>
          {(gps) => (
            <div class={infoRowClass}>
              <span class={infoKeyClass}>Location</span>
              <span class={infoValueClass}>{gps()}</span>
            </div>
          )}
        </Show>
        <Show when={props.detail.exifMeta.cameraSerial}>
          {(serial) => (
            <div class={infoRowClass}>
              <span class={infoKeyClass}>Body Serial</span>
              <span class={infoMonoValueClass}>{serial()}</span>
            </div>
          )}
        </Show>
        <Show when={props.detail.exifMeta.lensSerial}>
          {(serial) => (
            <div class={infoRowClass}>
              <span class={infoKeyClass}>Lens Serial</span>
              <span class={infoMonoValueClass}>{serial()}</span>
            </div>
          )}
        </Show>
      </div>
    </section>
  )
}
