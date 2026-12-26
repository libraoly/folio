import { Folder } from '@lucide/solid'
import { createHotkey } from '@tanstack/solid-hotkeys'
import { createEffect, createMemo, createSignal, For, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import {
  areAllAssetsJpeg,
  defaultFrameFields,
  defaultFrameOptions,
  defaultQualityForFormat,
  defaultWatermarkOptions,
  readExportPreferences,
  validateExportTemplate,
  writeExportPreferences,
  type ConcreteCollisionPolicy,
  type ExportCollisionPolicy,
  type ExportFormatId,
  type FrameOptions,
  type FrameTemplate,
  type FrameTone,
  type WatermarkAnchor,
  type WatermarkColor,
  type WatermarkMode,
  type WatermarkOptions,
} from '@/lib/export-template'
import { middleTruncate } from '@/lib/text'
import type {
  ExportCollectionPreviewDTO,
  ExportConflictCheckResultDTO,
  ExportExifSummaryDTO,
  SystemFontDTO,
  WatermarkLogoDTO,
} from '@/platform/bindings'
import { useAppLocale, useLibraryStore, useMessages, useSettingsStore, useWorkspaceStore } from '@/stores'
import { AlertDialog, Button, Dialog } from '@/ui'
import { ExportPreviewPane } from './export-preview-pane'
import { ExportSettingsPane, type ExportSettingsTab } from './export-settings-pane'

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
  borderBottom: 'subtle',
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
  borderTop: 'subtle',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  flexShrink: 0,
})

const destinationClusterClass = css({
  display: 'flex',
  alignItems: 'center',
  minW: '0',
  flex: '1',
})

const destinationBtnClass = css({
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

const conflictListClass = css({
  maxH: 'conflictListMaxH',
  overflowY: 'auto',
  p: '2.5',
  borderRadius: 'control',
  border: 'hairline',
  bg: 'bg.surface',
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
})

const conflictItemClass = css({
  textStyle: 'mono',
  color: 'fg.default',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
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
  const settings = useSettingsStore()
  const workspace = useWorkspaceStore()
  const locale = useAppLocale()
  const m = useMessages()

  const [activeTab, setActiveTab] = createSignal<ExportSettingsTab>('output')
  const [selectedPresetId, setSelectedPresetId] = createSignal('')
  const [format, setFormat] = createSignal<ExportFormatId>('jpeg')
  const [qualityByFormat, setQualityByFormat] = createSignal<Record<ExportFormatId, number>>({
    jpeg: 90,
    png: 0,
    heic: 85,
    webp: 85,
  })
  const [scalePercent, setScalePercent] = createSignal(100)
  const [filenameTemplate, setFilenameTemplate] = createSignal('')
  const [collisionPolicy, setCollisionPolicy] = createSignal<ExportCollisionPolicy>('ask')
  const [destinationDir, setDestinationDir] = createSignal('')
  const [watermark, setWatermark] = createSignal<WatermarkOptions>(defaultWatermarkOptions())
  const [systemFonts, setSystemFonts] = createSignal<SystemFontDTO[]>([])
  const [logoMeta, setLogoMeta] = createSignal<WatermarkLogoDTO | null>(null)
  const [logoError, setLogoError] = createSignal<string | null>(null)
  const [pickingLogo, setPickingLogo] = createSignal(false)
  const [frame, setFrame] = createSignal<FrameOptions>(defaultFrameOptions())
  const [compareOriginal, setCompareOriginal] = createSignal(false)
  const [collectionPreviewInfo, setCollectionPreviewInfo] = createSignal<ExportCollectionPreviewDTO | null>(null)
  const [exifSummary, setExifSummary] = createSignal<ExportExifSummaryDTO | null>(null)
  const [scopeMode, setScopeMode] = createSignal<'selection' | 'collection'>('collection')
  const [previewIndex, setPreviewIndex] = createSignal(0)
  const [submitting, setSubmitting] = createSignal(false)
  const [pickingDir, setPickingDir] = createSignal(false)
  const [conflictState, setConflictState] = createSignal<ExportConflictCheckResultDTO | null>(null)

  let logoInspectSeq = 0
  let coverAssetSeq = 0
  let exifSummarySeq = 0
  let fontListSeq = 0

  const target = () => workspace.exportDialogTarget()
  const open = () => workspace.exportDialogOpen()

  createEffect(open, (isOpen) => {
    if (!isOpen) {
      setSubmitting(false)
      setConflictState(null)
      setCollectionPreviewInfo(null)
      setExifSummary(null)
      return
    }
    const libUUID = untrack(() => library.activeLibraryUUID())
    const supported = untrack(() => library.supportedExportFormats())
    const defaultDir = untrack(() => library.defaultExportDir())
    if (settings && !untrack(() => settings.snapshot?.())) {
      void (settings.ensureLoaded?.() ?? settings.refreshSettings?.())
    }
    const prefs = readExportPreferences(libUUID, supported)
    const curTarget = untrack(() => workspace.exportDialogTarget())

    setActiveTab('output')
    setSelectedPresetId('')
    setFormat(prefs.format)
    setQualityByFormat(prefs.qualityByFormat)
    setScalePercent(prefs.scalePercent)
    setCollisionPolicy(prefs.collisionPolicy)
    setDestinationDir(prefs.destinationDir || defaultDir)
    setWatermark(prefs.watermark)
    setFrame(
      curTarget?.kind === 'collection' && curTarget.initialFrameTemplate
        ? { ...prefs.frame, template: curTarget.initialFrameTemplate }
        : prefs.frame,
    )
    setCompareOriginal(false)
    setConflictState(null)
    setLogoMeta(null)
    setLogoError(null)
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

    const fSeq = ++fontListSeq
    void library.listSystemFonts().then((fonts) => {
      if (fSeq !== fontListSeq || !untrack(open)) {
        return
      }
      setSystemFonts(fonts)
      const curFont = untrack(watermark).font
      if (curFont.startsWith('sys:') && !fonts.some((f) => f.id === curFont)) {
        setWatermark((prev) => ({ ...prev, font: 'sans' }))
      }
    })

    if (prefs.watermark.mode === 'logo' && prefs.watermark.logoPath && untrack(() => library.wailsConnected())) {
      const seq = ++logoInspectSeq
      const savedPath = prefs.watermark.logoPath
      void library.inspectWatermarkLogo(savedPath).then((dto) => {
        if (seq !== logoInspectSeq || !untrack(open)) {
          return
        }
        if (dto) {
          setLogoMeta(dto)
          setLogoError(null)
        } else {
          setLogoMeta(null)
          setLogoError(m().export.savedLogoLoadError)
        }
      })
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

  const onlineCandidateAssets = createMemo(() => candidateAssets().filter((a) => a.status === 'online'))

  const onlinePreviewAssets = createMemo(() => {
    const list = onlineCandidateAssets()
    if (list.length > 0) {
      return list
    }
    const fallback = collectionPreviewInfo()?.asset ?? null
    if (fallback && fallback.status === 'online') {
      return [fallback]
    }
    return []
  })

  createEffect(
    () => {
      if (!open()) {
        return 0
      }
      const t = target()
      const col = targetCollection()
      if (
        t?.kind === 'collection' &&
        scopeMode() === 'collection' &&
        col &&
        col.itemCount > 0 &&
        library.selectedCollectionId() !== t.collectionId &&
        library.wailsConnected()
      ) {
        return t.collectionId
      }
      return 0
    },
    (colId) => {
      if (colId <= 0) {
        setCollectionPreviewInfo(null)
        return
      }
      const seq = ++coverAssetSeq
      void library.getExportCollectionPreview(colId).then((info) => {
        if (seq === coverAssetSeq && untrack(open)) {
          setCollectionPreviewInfo(info)
        }
      })
    },
  )

  const allTargetsAreJpeg = createMemo(() => {
    const online = onlineCandidateAssets()
    if (online.length > 0) {
      return areAllAssetsJpeg(online)
    }
    const t = target()
    if (t?.kind === 'collection' && scopeMode() === 'collection') {
      return collectionPreviewInfo()?.allJpeg ?? false
    }
    return false
  })

  const availableFormats = createMemo<ExportFormatId[]>(() => {
    const allowed: ExportFormatId[] = ['jpeg', 'png', 'heic', 'webp']
    const supported = new Set(library.supportedExportFormats().map((f) => f.toLowerCase()))
    const hidePng = allTargetsAreJpeg()
    const filtered = allowed.filter((f) => supported.has(f) && !(hidePng && f === 'png'))
    if (filtered.length > 0) {
      return filtered
    }
    return hidePng ? ['jpeg', 'webp'] : ['jpeg', 'png', 'webp']
  })

  createEffect(
    () => (open() ? { available: availableFormats(), cur: format() } : null),
    (state) => {
      if (state && !state.available.includes(state.cur)) {
        setFormat(state.available[0] ?? 'jpeg')
      }
    },
  )

  const currentPreviewAsset = createMemo(() => {
    const list = onlinePreviewAssets()
    if (list.length === 0) {
      return null
    }
    const idx = Math.min(list.length - 1, Math.max(0, previewIndex()))
    return list[idx] ?? null
  })

  createEffect(
    () => (open() && library.wailsConnected() ? (currentPreviewAsset()?.id ?? 0) : 0),
    (assetId) => {
      if (assetId <= 0) {
        setExifSummary(null)
        return
      }
      const seq = ++exifSummarySeq
      void library.getExportExifSummary(assetId).then((summary) => {
        if (seq === exifSummarySeq && untrack(open)) {
          setExifSummary(summary)
        }
      })
    },
  )

  const missingSkippedCount = createMemo(() => {
    const t = target()
    if (!t) {
      return 0
    }
    if (t.kind === 'collection' && scopeMode() === 'collection' && library.selectedCollectionId() !== t.collectionId) {
      return 0
    }
    return Math.max(0, candidateAssets().length - onlineCandidateAssets().length)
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

  const templateError = createMemo(() => validateExportTemplate(filenameTemplate(), locale()))

  const logoReady = createMemo(() => watermark().mode !== 'logo' || logoMeta() !== null)

  const canSubmit = createMemo(
    () =>
      open() &&
      !submitting() &&
      library.wailsConnected() &&
      destinationDir().trim().length > 0 &&
      totalOnlineToExport() > 0 &&
      scalePercent() >= 10 &&
      scalePercent() <= 100 &&
      templateError() === null &&
      logoReady(),
  )

  const dialogTitle = createMemo(() => {
    const t = target()
    const col = targetCollection()
    if (t?.kind === 'collection' && scopeMode() === 'collection' && col) {
      return m().export.dialogTitleCollection(middleTruncate(col.title, 28))
    }
    return m().export.dialogTitleCount(totalOnlineToExport())
  })

  const ctaLabel = createMemo(() => {
    if (submitting()) {
      return m().export.ctaStarting
    }
    const count = totalOnlineToExport()
    if (count <= 0) {
      return m().export.ctaExport
    }
    return m().export.ctaCount(count)
  })

  const exifFingerprint = createMemo(() => {
    const s = exifSummary()
    if (!s) {
      return ''
    }
    return `${s.camera}|${s.lens}|${s.settings}|${s.date}|${s.title}`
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

  const handlePickLogo = async () => {
    if (pickingLogo()) {
      return
    }
    setPickingLogo(true)
    try {
      const dto = await library.pickWatermarkLogo()
      if (dto) {
        setLogoMeta(dto)
        setLogoError(null)
        setWatermark((prev) => ({
          ...prev,
          mode: 'logo',
          logoPath: dto.path,
        }))
      }
    } finally {
      setPickingLogo(false)
    }
  }

  const handleClearLogo = () => {
    logoInspectSeq++
    setLogoMeta(null)
    setLogoError(null)
    setWatermark((prev) => ({ ...prev, logoPath: '' }))
  }

  const handleWatermarkChange = (next: WatermarkOptions) => {
    const prev = watermark()
    let updated = next
    const identity = settings?.watermarkIdentity()
    if (next.mode === 'text' && prev.mode !== 'text' && !next.text.trim() && identity?.text) {
      updated = {
        ...next,
        text: identity.text,
        font: identity.font || next.font,
      }
    } else if (next.mode === 'logo' && prev.mode !== 'logo' && !next.logoPath && identity?.logoPath) {
      const idPath = identity.logoPath
      updated = {
        ...next,
        logoPath: idPath,
      }
      if (library.wailsConnected()) {
        const seq = ++logoInspectSeq
        void library.inspectWatermarkLogo(idPath).then((dto) => {
          if (seq !== logoInspectSeq || !untrack(open)) {
            return
          }
          if (dto) {
            setLogoMeta(dto)
            setLogoError(null)
          } else {
            setLogoMeta(null)
            setLogoError(m().export.defaultLogoLoadError)
          }
        })
      }
    }

    if (updated.mode !== 'logo') {
      setLogoError(null)
    } else if (!logoMeta() && !updated.logoPath) {
      setLogoError(m().export.chooseLogoRequired)
    }
    setWatermark(updated)
  }

  const handleApplyPreset = (presetId: string) => {
    const preset = settings?.exportPresets().find((p) => p.id === presetId)
    if (!preset) {
      return
    }
    setSelectedPresetId(preset.id)
    const avail = availableFormats()
    const rawFmt = preset.format.toLowerCase() as ExportFormatId
    const resolvedFmt = avail.includes(rawFmt) ? rawFmt : (avail[0] ?? 'jpeg')
    setFormat(resolvedFmt)
    if (resolvedFmt !== 'png' && preset.quality >= 1 && preset.quality <= 100) {
      setQualityByFormat((prev) => ({ ...prev, [resolvedFmt]: preset.quality }))
    }
    if (preset.scalePercent >= 10 && preset.scalePercent <= 100) {
      setScalePercent(preset.scalePercent)
    }
    setFilenameTemplate(preset.filenameTemplate ?? '')
    const pol = preset.collisionPolicy as ExportCollisionPolicy
    if (pol === 'ask' || pol === 'suffix' || pol === 'skip' || pol === 'overwrite') {
      setCollisionPolicy(pol)
    }
    const wmMode = (preset.watermark.mode || 'none') as WatermarkMode
    const nextWm: WatermarkOptions = {
      mode: wmMode,
      text: preset.watermark.text ?? '',
      font: preset.watermark.font || 'sans',
      color: (preset.watermark.color || 'white') as WatermarkColor,
      shadow: Boolean(preset.watermark.shadow),
      logoPath: preset.watermark.logoPath ?? '',
      sizePercent: preset.watermark.sizePercent || (wmMode === 'logo' ? 8 : 3.5),
      anchor: (preset.watermark.anchor || 'bottom-right') as WatermarkAnchor,
      marginPercent: preset.watermark.marginPercent ?? 4,
      opacity: preset.watermark.opacity || (wmMode === 'logo' ? 80 : 75),
    }
    setWatermark(nextWm)
    if (nextWm.mode === 'logo' && nextWm.logoPath && library.wailsConnected()) {
      const seq = ++logoInspectSeq
      void library.inspectWatermarkLogo(nextWm.logoPath).then((dto) => {
        if (seq !== logoInspectSeq || !untrack(open)) {
          return
        }
        if (dto) {
          setLogoMeta(dto)
          setLogoError(null)
        } else {
          setLogoMeta(null)
          setLogoError(m().export.presetLogoLoadError)
        }
      })
    } else if (nextWm.mode !== 'logo') {
      setLogoMeta(null)
      setLogoError(null)
    }

    const defFields = defaultFrameFields()
    const pf = preset.frame.fields
    const nextFrame: FrameOptions = {
      template: (preset.frame.template || 'none') as FrameTemplate,
      tone: (preset.frame.tone || 'paper') as FrameTone,
      fields: pf
        ? {
            camera: Boolean(pf.camera),
            lens: Boolean(pf.lens),
            settings: Boolean(pf.settings),
            date: Boolean(pf.date),
            title: Boolean(pf.title),
          }
        : defFields,
    }
    setFrame(nextFrame)
  }

  const handleSavePreset = async (name: string): Promise<boolean> => {
    if (!settings) {
      return false
    }
    const saved = await settings.saveExportPreset({
      id: '',
      name,
      format: format(),
      quality: activeQuality(),
      scalePercent: Math.min(100, Math.max(10, Math.round(scalePercent()))),
      filenameTemplate: filenameTemplate().trim(),
      collisionPolicy: collisionPolicy(),
      watermark: watermark(),
      frame: frame(),
    })
    if (saved) {
      setSelectedPresetId(saved.id)
      return true
    }
    return false
  }

  const executeExport = async (resolvedPolicy: ConcreteCollisionPolicy) => {
    const t = target()
    if (!t) {
      return
    }

    const curFormat = format()
    const curQuality = activeQuality()
    const curScale = Math.min(100, Math.max(10, Math.round(scalePercent())))
    const curTemplate = filenameTemplate().trim()
    const savedPolicy = collisionPolicy()
    const curDest = destinationDir().trim()
    const curWatermark = watermark()
    const curFrame = frame()

    const prevPrefs = readExportPreferences(library.activeLibraryUUID(), library.supportedExportFormats())
    const isCollectionTemplate = t.kind === 'collection' && scopeMode() === 'collection'
    writeExportPreferences(library.activeLibraryUUID(), {
      format: curFormat,
      qualityByFormat: qualityByFormat(),
      scalePercent: curScale,
      filenameTemplate: isCollectionTemplate ? prevPrefs.filenameTemplate : curTemplate,
      collectionFilenameTemplate: isCollectionTemplate
        ? curTemplate || '{seq}_{name}'
        : prevPrefs.collectionFilenameTemplate,
      collisionPolicy: savedPolicy,
      destinationDir: curDest,
      watermark: curWatermark,
      frame: curFrame,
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
        scalePercent: curScale,
        filenameTemplate: curTemplate,
        collisionPolicy: resolvedPolicy,
        destinationDir: curDest,
        watermark: curWatermark,
        frame: curFrame,
      })
      if (progress) {
        setConflictState(null)
        workspace.closeExportDialog()
      }
    } finally {
      setSubmitting(false)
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
    const policy = collisionPolicy()
    if (policy !== 'ask') {
      await executeExport(policy)
      return
    }

    const isCollectionFull = t.kind === 'collection' && scopeMode() === 'collection'
    const assetIds = isCollectionFull ? [] : onlinePreviewAssets().map((a) => a.id)
    const collectionId = t.kind === 'collection' ? t.collectionId : 0

    setSubmitting(true)
    try {
      const check = await library.checkExportConflicts({
        assetIds,
        collectionId,
        format: format(),
        filenameTemplate: filenameTemplate().trim(),
        destinationDir: destinationDir().trim(),
      })
      if (!check) {
        return
      }
      if (check.conflictCount === 0) {
        await executeExport('suffix')
        return
      }
      setConflictState(check)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open()}
      onOpenChange={(isOpen) => {
        if (!isOpen) {
          setConflictState(null)
          workspace.closeExportDialog()
        }
      }}
      title={dialogTitle()}
      contentClass={dialogContentClass}
      headerClass={dialogHeaderClass}
      hotkeyScope="export-dialog"
    >
      <ExportDialogHotkeys
        canSubmit={canSubmit() && conflictState() === null}
        onSubmit={() => {
          void handleSubmit()
        }}
      />
      <div class={splitBodyClass}>
        <ExportPreviewPane
          libraryUuid={library.activeLibraryUUID()}
          assets={onlinePreviewAssets()}
          activeIndex={previewIndex()}
          onChangeIndex={setPreviewIndex}
          thumbEpoch={library.thumbEpoch()}
          thumbhashes={library.thumbhashById}
          format={format()}
          scalePercent={scalePercent()}
          filenameTemplate={filenameTemplate()}
          collectionTitle={targetCollection()?.title}
          collectionPreview={collectionPreview()}
          missingSkippedCount={missingSkippedCount()}
          watermark={watermark()}
          logoId={logoMeta()?.logoId}
          frame={frame()}
          compareOriginal={compareOriginal()}
          onToggleCompare={() => setCompareOriginal((v) => !v)}
          exifFingerprint={exifFingerprint()}
        />

        <ExportSettingsPane
          activeTab={activeTab()}
          onTabChange={setActiveTab}
          availableFormats={availableFormats()}
          format={format()}
          onFormatChange={setFormat}
          quality={activeQuality()}
          onQualityChange={(q) => {
            const f = format()
            if (f !== 'png') {
              setQualityByFormat((prev) => ({ ...prev, [f]: q }))
            }
          }}
          scalePercent={scalePercent()}
          onScalePercentChange={setScalePercent}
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
          watermark={watermark()}
          onWatermarkChange={handleWatermarkChange}
          systemFonts={systemFonts()}
          logoMeta={logoMeta()}
          logoError={logoError()}
          pickingLogo={pickingLogo()}
          onPickLogo={() => void handlePickLogo()}
          onClearLogo={handleClearLogo}
          frame={frame()}
          onFrameChange={setFrame}
          exifSummary={exifSummary()}
          hasPreviewPhoto={currentPreviewAsset() !== null}
          presets={settings?.exportPresets()}
          selectedPresetId={selectedPresetId()}
          onApplyPreset={settings ? handleApplyPreset : undefined}
          onSavePreset={settings && library.wailsConnected() ? handleSavePreset : undefined}
          canSavePreset={Boolean(settings && library.wailsConnected() && templateError() === null)}
        />
      </div>

      <footer class={footerClass}>
        <div class={destinationClusterClass}>
          <button
            type="button"
            class={destinationBtnClass}
            aria-label={m().export.chooseDestAria}
            title={destinationDir() || m().export.chooseDestPlaceholder}
            disabled={pickingDir() || !library.wailsConnected()}
            onClick={() => void handlePickDestination()}
          >
            <Folder size={14} class={css({ flexShrink: 0, color: 'fg.secondary' })} />
            <span class={destinationPathClass} data-empty={destinationDir() ? 'false' : 'true'}>
              {pickingDir()
                ? m().common.choosing
                : destinationDir()
                  ? middleTruncate(destinationDir(), 44)
                  : m().export.chooseDestPlaceholder}
            </span>
          </button>
        </div>

        <div class={footerActionsClass}>
          <Button variant="secondary" size="sm" onClick={() => workspace.closeExportDialog()}>
            {m().common.cancel}
          </Button>
          <Button variant="primary" size="sm" disabled={!canSubmit()} onClick={() => void handleSubmit()}>
            {ctaLabel()}
          </Button>
        </div>
      </footer>

      <AlertDialog
        open={conflictState() !== null}
        title={m().export.conflictTitle(conflictState()?.conflictCount ?? 0)}
        description={m().export.conflictDesc}
        cancelLabel={m().common.cancel}
        cancelDisabled={submitting()}
        hotkeyScope="export-conflict-dialog"
        onOpenChange={(isOpen) => {
          if (!isOpen && !submitting()) {
            setConflictState(null)
          }
        }}
        action={
          <>
            <Button variant="secondary" size="md" disabled={submitting()} onClick={() => void executeExport('skip')}>
              {m().export.policySkip}
            </Button>
            <Button variant="danger" size="md" disabled={submitting()} onClick={() => void executeExport('overwrite')}>
              {m().export.policyOverwrite}
            </Button>
            <Button variant="primary" size="md" disabled={submitting()} onClick={() => void executeExport('suffix')}>
              {m().export.policySuffix}
            </Button>
          </>
        }
      >
        <Show when={(conflictState()?.sampleNames?.length ?? 0) > 0}>
          <div class={conflictListClass}>
            <For each={conflictState()?.sampleNames ?? []}>
              {(name) => (
                <span class={conflictItemClass} title={name}>
                  {name}
                </span>
              )}
            </For>
            <Show when={(conflictState()?.conflictCount ?? 0) > (conflictState()?.sampleNames?.length ?? 0)}>
              <span class={css({ textStyle: 'meta', color: 'fg.muted' })}>
                {m().export.conflictMore(
                  (conflictState()?.conflictCount ?? 0) - (conflictState()?.sampleNames?.length ?? 0),
                )}
              </span>
            </Show>
          </div>
        </Show>
      </AlertDialog>
    </Dialog>
  )
}
