import { createMemo, onSettled, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { formatByteSize, getThumbCapOptions } from '@/lib/format-bytes'
import { middleTruncate } from '@/lib/text'
import { useAppLocale, useLibraryStore, useMessages, useSettingsStore, useWorkspaceStore } from '@/stores'
import { Badge, Button, ProgressBar, Select, type SelectOption } from '@/ui'
import { SettingsBlockRow, SettingsGroup, SettingsRow } from './settings-rows'

const usageStackClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  minW: '0',
})

const usageHeaderClass = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
})

const monoClass = css({
  textStyle: 'mono',
  color: 'fg.secondary',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

export function StorageSettingsSection() {
  const library = useLibraryStore()
  const settings = useSettingsStore()
  const workspace = useWorkspaceStore()
  const locale = useAppLocale()
  const m = useMessages()

  const stats = () => settings?.storageStats() ?? null
  const capBytes = createMemo(() => stats()?.capBytes ?? settings?.librarySettings()?.thumbCapBytes ?? 2 * 1024 ** 3)
  const usedBytes = createMemo(() => stats()?.usedBytes ?? 0)
  const fileCount = createMemo(() => stats()?.fileCount ?? 0)

  const capOptions = createMemo<readonly SelectOption<string>[]>(() => {
    const baseOptions = getThumbCapOptions(locale())
    const cur = String(capBytes())
    if (baseOptions.some((o) => o.value === cur)) {
      return baseOptions
    }
    const label = capBytes() < 0 ? m().common.unlimited : formatByteSize(capBytes())
    return [{ value: cur, label }, ...baseOptions]
  })

  const usageSummary = createMemo(() => {
    if (settings?.storageLoading() && !stats()) {
      return m().settings.storage.measuring
    }
    const usedText = formatByteSize(usedBytes())
    if (capBytes() < 0) {
      return m().settings.storage.usageUnlimited(usedText, fileCount())
    }
    return m().settings.storage.usageBounded(usedText, formatByteSize(capBytes()), fileCount())
  })

  const usageTone = createMemo(() => {
    const cap = capBytes()
    if (cap <= 0) {
      return 'neutral' as const
    }
    return usedBytes() / cap >= 0.9 ? ('accent' as const) : ('neutral' as const)
  })

  const appData = () => settings?.appData() ?? null
  const overrideLabel = createMemo(() => {
    const src = appData()?.appDirSource
    if (src === 'flag') {
      return '--data-dir'
    }
    if (src === 'env') {
      return 'FOLIO_DATA_DIR'
    }
    return null
  })

  let statsTimer: ReturnType<typeof setTimeout> | undefined
  onSettled(() => () => {
    if (statsTimer !== undefined) {
      clearTimeout(statsTimer)
      statsTimer = undefined
    }
  })

  const handleCapChange = async (value: string) => {
    const parsed = Number(value)
    if (!Number.isFinite(parsed) || !settings) {
      return
    }
    const ok = await settings.updateLibrarySettings({ thumbCapBytes: parsed })
    if (ok) {
      if (statsTimer !== undefined) {
        clearTimeout(statsTimer)
      }
      statsTimer = setTimeout(() => {
        statsTimer = undefined
        void settings.refreshStorageStats()
      }, 250)
    }
  }

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '6' })}>
      <SettingsGroup
        title={m().settings.storage.cacheGroup}
        description={m().settings.storage.cacheGroupDesc(library.activeLibrary().name)}
      >
        <SettingsBlockRow>
          <div class={usageStackClass}>
            <div class={usageHeaderClass}>
              <span class={css({ textStyle: 'control', color: 'fg.default' })}>
                {m().settings.storage.currentUsage}
              </span>
              <span class={monoClass}>{usageSummary()}</span>
            </div>
            <Show when={capBytes() > 0}>
              <ProgressBar
                tone={usageTone()}
                value={Math.min(capBytes(), usedBytes())}
                maxValue={capBytes()}
                aria-label={m().settings.storage.usageAria}
              />
            </Show>
          </div>
        </SettingsBlockRow>

        <SettingsRow label={m().settings.storage.cacheLimitLabel} description={m().settings.storage.cacheLimitDesc}>
          <Select<string>
            aria-label={m().settings.storage.cacheLimitAria}
            size="sm"
            value={String(capBytes())}
            options={capOptions()}
            disabled={!library.wailsConnected()}
            class={css({ w: 'settingsControlW' })}
            onChange={(val) => void handleCapChange(val)}
          />
        </SettingsRow>

        <SettingsRow label={m().settings.storage.cacheActionsLabel} description={m().settings.storage.cacheActionsDesc}>
          <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '2' })}>
            <Button
              variant="secondary"
              size="sm"
              disabled={!library.wailsConnected() || !stats()?.thumbsDir}
              onClick={() => void settings?.revealPath(stats()?.thumbsDir ?? '')}
            >
              {m().settings.storage.revealFolderBtn}
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={!library.wailsConnected() || library.busy()}
              onClick={() => workspace.setPurgeCacheConfirmOpen(true)}
            >
              {m().settings.storage.purgeCacheBtn}
            </Button>
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={m().settings.storage.appDataGroup}>
        <SettingsRow label={m().settings.storage.dataDirLabel} description={m().settings.storage.dataDirDesc}>
          <div class={css({ display: 'inline-flex', alignItems: 'center', gap: '2', minW: '0' })}>
            <Show when={overrideLabel()}>{(src) => <Badge>{src()}</Badge>}</Show>
            <span class={monoClass} title={appData()?.appDir ?? ''}>
              {appData()?.appDir ? middleTruncate(appData()?.appDir ?? '', 30) : '~/.folio'}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={!library.wailsConnected() || !appData()?.appDir}
              onClick={() => void settings?.revealPath(appData()?.appDir ?? '')}
            >
              {m().common.reveal}
            </Button>
          </div>
        </SettingsRow>
      </SettingsGroup>
    </div>
  )
}
