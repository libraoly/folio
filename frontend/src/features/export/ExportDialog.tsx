import { Folder } from '@lucide/solid'
import { createHotkey } from '@tanstack/solid-hotkeys'
import { createEffect, createMemo, createSignal, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import {
  defaultQualityForFormat,
  readExportPreferences,
  validateExportTemplate,
  writeExportPreferences,
  type ExportCollisionPolicy,
  type ExportFormatId,
  type ExportResizeMode,
} from '@/lib/exportTemplate'
import { middleTruncate } from '@/lib/text'
import { useLibraryStore, useWorkspaceStore } from '@/stores'
import { Button, Dialog } from '@/ui'
import { ExportPreviewPane } from './ExportPreviewPane'
import { ExportSettingsPane } from './ExportSettingsPane'

const dialogContentClass = css({
  maxW: 'exportModalW',
  h: 'exportModalH',
  maxH: 'full',
  p: '0',
  gap: '0',
  overflow: 'hidden',
})

const dialogHeaderClass = css({
  px: '4',
  h: 'topbar',
  borderBottom: 'hairline',
  flexShrink: 0,
})

const splitBodyClass = css({
  flex: '1',
  minH: '0',
  minW: '0',
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1.27fr) minmax(0, 1fr)',
  _compactSidebar: {
    gridTemplateColumns: '1fr',
    gridTemplateRows: 'minmax(0, 1fr) minmax(0, 1.25fr)',
  },
})

const footerClass = css({
  h: 'exportFooter',
  px: '4',
  bg: 'bg.surface',
  borderTop: 'hairline',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  flexShrink: 0,
})

const destinationClusterClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  minW: '0',
  flex: '1',
})

const destinationReadoutClass = css({
  h: 'controlSm',
  px: '2.5',
  maxW: 'full',
  minW: '0',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.fill',
  color: 'fg.default',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  userSelect: 'text',
})

const destinationPathClass = css({
  textStyle: 'mono',
  color: 'fg.default',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
  "&[data-empty='true']": {
    color: 'fg.muted',
  },
})

const footerActionsClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  flexShrink: 0,
})

function ExportDialogHotkeys(props: { canSubmit: boolean; onSubmit: () => void }) {
  createHotkey(
    'Mod+Enter',
    () => {
      props.onSubmit()
    },
    () => ({
      scope: 'export-dialog',
      enabled: props.canSubmit,
      ignoreInputs: false,
    }),
  )
  return null
}

export function ExportDialog() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()

  const [format, setFormat] = createSignal<ExportFormatId>('jpeg')
  const [qualityByFormat, setQualityByFormat] = createSignal<Record<ExportFormatId, number>>({
    jpeg: 90,
    png: 0,
    heic: 85,
    webp: 85,
  })
  const [resizeMode, setResizeMode] = createSignal<ExportResizeMode>('original')
  const [maxEdge, setMaxEdge] = createSignal(2560)
  const [filenameTemplate, setFilenameTemplate] = createSignal('')
  const [collisionPolicy, setCollisionPolicy] = createSignal<ExportCollisionPolicy>('suffix')
  const [destinationDir, setDestinationDir] = createSignal('')
  const [scopeMode, setScopeMode] = createSignal<'selection' | 'collection'>('collection')
  const [previewIndex, setPreviewIndex] = createSignal(0)
  const [submitting, setSubmitting] = createSignal(false)
  const [pickingDir, setPickingDir] = createSignal(false)

  const target = () => workspace.exportDialogTarget()
  const open = () => workspace.exportDialogOpen()

  createEffect(open, (isOpen) => {
    if (!isOpen) {
      setSubmitting(false)
      return
    }
    const libUUID = untrack(() => library.activeLibraryUUID())
    const supported = untrack(() => library.supportedExportFormats())
    const prefs = readExportPreferences(libUUID, supported)
    const curTarget = untrack(() => workspace.exportDialogTarget())

    setFormat(prefs.format)
    setQualityByFormat(prefs.qualityByFormat)
    setResizeMode(prefs.resizeMode)
    setMaxEdge(prefs.maxEdge)
    setCollisionPolicy(prefs.collisionPolicy)
    setDestinationDir(prefs.destinationDir)
    setPreviewIndex(0)

    if (curTarget?.kind === 'collection') {
      const curCol = untrack(() => library.collections()).find((c) => c.id === curTarget.collectionId)
      const hasSubset =
        curTarget.selectedAssetIds.length > 0 && (curCol ? curTarget.selectedAssetIds.length < curCol.itemCount : false)
      setScopeMode(hasSubset ? 'selection' : 'collection')
      setFilenameTemplate(hasSubset ? prefs.filenameTemplate : prefs.collectionFilenameTemplate)
    } else {
      setScopeMode('selection')
      setFilenameTemplate(prefs.filenameTemplate)
    }
  })

  const targetCollection = createMemo(() => {
    const t = target()
    if (!t || t.kind !== 'collection') {
      return null
    }
    return library.collections().find((c) => c.id === t.collectionId) ?? null
  })

  const showScopeToggle = createMemo(() => {
    const t = target()
    const col = targetCollection()
    if (!t || t.kind !== 'collection' || !col) {
      return false
    }
    return t.selectedAssetIds.length > 0 && t.selectedAssetIds.length < col.itemCount
  })

  const candidateAssets = createMemo(() => {
    const t = target()
    if (!t) {
      return []
    }
    const allAssets = library.assets()
    if (t.kind === 'collection') {
      if (scopeMode() === 'selection' && t.selectedAssetIds.length > 0) {
        const set = new Set(t.selectedAssetIds)
        return allAssets.filter((a) => set.has(a.id))
      }
      if (library.selectedCollectionId() === t.collectionId) {
        return allAssets
      }
      return []
    }
    const set = new Set(t.assetIds)
    return allAssets.filter((a) => set.has(a.id))
  })

  const onlinePreviewAssets = createMemo(() => candidateAssets().filter((a) => a.status === 'online'))

  const missingSkippedCount = createMemo(() => {
    const t = target()
    if (!t) {
      return 0
    }
    if (t.kind === 'collection' && scopeMode() === 'collection' && library.selectedCollectionId() !== t.collectionId) {
      return 0
    }
    return Math.max(0, candidateAssets().length - onlinePreviewAssets().length)
  })

  const totalOnlineToExport = createMemo(() => {
    const t = target()
    if (!t) {
      return 0
    }
    if (t.kind === 'collection' && scopeMode() === 'collection' && library.selectedCollectionId() !== t.collectionId) {
      return targetCollection()?.itemCount ?? 0
    }
    return onlinePreviewAssets().length
  })

  const collectionPreview = createMemo(() => {
    const t = target()
    const col = targetCollection()
    if (!t || t.kind !== 'collection' || scopeMode() !== 'collection' || !col || col.itemCount <= 0) {
      return null
    }
    if (onlinePreviewAssets().length > 0) {
      return null
    }
    return {
      title: col.title,
      itemCount: col.itemCount,
      coverThumbUrl: col.coverThumbUrl,
      coverThumbhash: col.coverThumbhash,
    }
  })

  createEffect(
    () => onlinePreviewAssets().length,
    (len) => {
      if (len === 0) {
        setPreviewIndex(0)
      } else if (untrack(previewIndex) >= len) {
        setPreviewIndex(len - 1)
      }
    },
  )

  const activeQuality = createMemo(() => {
    const f = format()
    return f === 'png' ? 0 : (qualityByFormat()[f] ?? defaultQualityForFormat(f))
  })

  const maxEdgeError = createMemo(() => {
    if (resizeMode() !== 'maxEdge') {
      return null
    }
    const edge = maxEdge()
    if (!Number.isFinite(edge) || edge < 16 || edge > 32768) {
      return 'Enter a dimension between 16 and 32,768 px.'
    }
    return null
  })

  const templateError = createMemo(() => validateExportTemplate(filenameTemplate()))

  const canSubmit = createMemo(
    () =>
      open() &&
      !submitting() &&
      library.wailsConnected() &&
      destinationDir().trim().length > 0 &&
      totalOnlineToExport() > 0 &&
      maxEdgeError() === null &&
      templateError() === null,
  )

  const dialogTitle = createMemo(() => {
    const t = target()
    const col = targetCollection()
    if (t?.kind === 'collection' && scopeMode() === 'collection' && col) {
      return `Export “${middleTruncate(col.title, 28)}”`
    }
    const count = totalOnlineToExport()
    return count === 1 ? 'Export 1 Photo' : `Export ${count} Photos`
  })

  const ctaLabel = createMemo(() => {
    if (submitting()) {
      return 'Starting…'
    }
    const count = totalOnlineToExport()
    if (count <= 0) {
      return 'Export'
    }
    return count === 1 ? 'Export 1 Photo' : `Export ${count} Photos`
  })

  const handlePickDestination = async () => {
    if (pickingDir()) {
      return
    }
    setPickingDir(true)
    try {
      const chosen = await library.pickExportDirectory()
      if (chosen) {
        setDestinationDir(chosen)
      }
    } finally {
      setPickingDir(false)
    }
  }

  const handleSubmit = async () => {
    if (!canSubmit()) {
      return
    }
    const t = target()
    if (!t) {
      return
    }

    const curFormat = format()
    const curQuality = activeQuality()
    const curResize = resizeMode()
    const curEdge = curResize === 'maxEdge' ? maxEdge() : 0
    const curTemplate = filenameTemplate().trim()
    const curPolicy = collisionPolicy()
    const curDest = destinationDir().trim()

    const prevPrefs = readExportPreferences(library.activeLibraryUUID(), library.supportedExportFormats())
    const isCollectionTemplate = t.kind === 'collection' && scopeMode() === 'collection'
    writeExportPreferences(library.activeLibraryUUID(), {
      format: curFormat,
      qualityByFormat: qualityByFormat(),
      resizeMode: curResize,
      maxEdge: maxEdge(),
      filenameTemplate: isCollectionTemplate ? prevPrefs.filenameTemplate : curTemplate,
      collectionFilenameTemplate: isCollectionTemplate
        ? curTemplate || '{seq}_{name}'
        : prevPrefs.collectionFilenameTemplate,
      collisionPolicy: curPolicy,
      destinationDir: curDest,
    })

    const isCollectionFull = t.kind === 'collection' && scopeMode() === 'collection'
    const assetIds = isCollectionFull ? [] : onlinePreviewAssets().map((a) => a.id)
    const collectionId = t.kind === 'collection' ? t.collectionId : 0

    setSubmitting(true)
    try {
      const progress = await library.startExport({
        assetIds,
        collectionId,
        label: dialogTitle(),
        format: curFormat,
        quality: curQuality,
        maxEdge: curEdge,
        filenameTemplate: curTemplate,
        collisionPolicy: curPolicy,
        destinationDir: curDest,
      })
      if (progress) {
        workspace.closeExportDialog()
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open()}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          workspace.closeExportDialog()
        }
      }}
      title={dialogTitle()}
      contentClass={dialogContentClass}
      headerClass={dialogHeaderClass}
      hotkeyScope="export-dialog"
    >
      <ExportDialogHotkeys
        canSubmit={canSubmit()}
        onSubmit={() => {
          void handleSubmit()
        }}
      />
      <div class={splitBodyClass}>
        <ExportPreviewPane
          assets={onlinePreviewAssets()}
          activeIndex={previewIndex()}
          onChangeIndex={setPreviewIndex}
          thumbEpoch={library.thumbEpoch()}
          thumbhashes={library.thumbhashById}
          format={format()}
          maxEdge={resizeMode() === 'maxEdge' ? maxEdge() : 0}
          filenameTemplate={filenameTemplate()}
          collectionTitle={targetCollection()?.title}
          collectionPreview={collectionPreview()}
          missingSkippedCount={missingSkippedCount()}
        />

        <ExportSettingsPane
          supportedFormats={library.supportedExportFormats()}
          format={format()}
          onFormatChange={setFormat}
          quality={activeQuality()}
          onQualityChange={(q) => {
            const f = format()
            if (f !== 'png') {
              setQualityByFormat((prev) => ({ ...prev, [f]: q }))
            }
          }}
          resizeMode={resizeMode()}
          onResizeModeChange={setResizeMode}
          maxEdge={maxEdge()}
          onMaxEdgeChange={setMaxEdge}
          maxEdgeError={maxEdgeError()}
          filenameTemplate={filenameTemplate()}
          onFilenameTemplateChange={setFilenameTemplate}
          templateError={templateError()}
          collisionPolicy={collisionPolicy()}
          onCollisionPolicyChange={setCollisionPolicy}
          showScopeToggle={showScopeToggle()}
          scopeMode={scopeMode()}
          selectionCount={(() => {
            const t = target()
            if (t?.kind !== 'collection' || t.selectedAssetIds.length === 0) {
              return 0
            }
            const selSet = new Set(t.selectedAssetIds)
            return library.assets().filter((a) => selSet.has(a.id) && a.status === 'online').length
          })()}
          collectionCount={targetCollection()?.itemCount ?? 0}
          onScopeModeChange={setScopeMode}
          activeExport={library.exportProgress()}
          onCancelActiveExport={() => library.cancelExport()}
        />
      </div>

      <footer class={footerClass}>
        <div class={destinationClusterClass}>
          <div class={destinationReadoutClass} title={destinationDir() || 'No destination folder selected'}>
            <Folder size={14} class={css({ flexShrink: 0, color: 'fg.secondary' })} />
            <span class={destinationPathClass} data-empty={destinationDir() ? 'false' : 'true'}>
              {destinationDir() ? middleTruncate(destinationDir(), 40) : 'No destination folder selected'}
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            aria-label="Choose export folder"
            disabled={pickingDir() || !library.wailsConnected()}
            onClick={() => void handlePickDestination()}
          >
            {pickingDir() ? 'Choosing…' : 'Choose…'}
          </Button>
        </div>

        <div class={footerActionsClass}>
          <Button variant="secondary" size="sm" onClick={() => workspace.closeExportDialog()}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" disabled={!canSubmit()} onClick={() => void handleSubmit()}>
            {ctaLabel()}
          </Button>
        </div>
      </footer>
    </Dialog>
  )
}
