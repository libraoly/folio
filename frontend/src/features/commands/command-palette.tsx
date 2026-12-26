import {
  Ban,
  BookOpen,
  Check,
  CheckSquare,
  ChevronRight,
  CircleX,
  Eye,
  Flag,
  FlagOff,
  Folder,
  FolderPlus,
  FolderSearch,
  FolderX,
  HardDrive,
  Images,
  Layers,
  Maximize2,
  Moon,
  PanelLeft,
  PanelRight,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Share,
  SlidersHorizontal,
  Star,
  StarOff,
  Sun,
  Tag,
  Target,
  Terminal,
  Trash2,
  X,
} from '@lucide/solid'
import { createHotkey, useAppHotkeys, useHotkeysContext } from '@tanstack/solid-hotkeys'
import { createEffect, createMemo, createSignal, For, onCleanup, onSettled, Show, untrack } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { css } from 'styled-system/css'
import {
  rankPaletteItems,
  type ParsedPaletteQuery,
  type QuickRatingMatch,
  type RankedPaletteResult,
} from '@/lib/command-ranking'
import { scoreCommandItem, splitHighlightSegments, type MatchRange } from '@/lib/command-search'
import {
  readCommandUsageSnapshot,
  recordPaletteUsage,
  togglePinnedCommandKey,
  type CommandUsageSnapshot,
} from '@/lib/command-usage'
import { useAppLocale, useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import { Badge, CommandDialog, Kbd } from '@/ui'
import { folioAppHotkeys, isFolioHotkeyId, type FolioHotkeyId } from './app-hotkeys'
import { useCommands } from './command-context'
import { resolveActiveLibraryUuid } from './folio-commands'
import { ShortcutKbd } from './shortcut-kbd'
import {
  buildEntityActionItems,
  buildRatingSubViewItems,
  buildRootCandidates,
  buildValidLibraryKeys,
  buildZeroResultFallbacks,
  formatPhotoTargetLabel,
  resolvePaletteContext,
  type PaletteContext,
  type PaletteIconKind,
  type PaletteRootCandidate,
  type PaletteView,
  type SecondaryPaletteAction,
} from './palette-model'

interface PaletteSession {
  libraryUuid: string
  validLibraryKeys: Set<string>
  context: PaletteContext
  usage: CommandUsageSnapshot
  candidates: PaletteRootCandidate[]
  openedAt: number
}

interface DisplayRow {
  key: string
  section: string
  title: string
  countLabel?: string
  countTone?: 'muted' | 'warn'
  subtitle?: string
  tooltip?: string
  titleRanges: MatchRange[]
  hotkeyId?: FolioHotkeyId
  shortcut?: string
  badgeText?: string
  badgeTone?: 'neutral' | 'warn' | 'accent'
  badgeIcon?: 'target'
  accessoryLabel?: string
  tone?: 'default' | 'danger'
  active?: boolean
  pinned?: boolean
  pinnable?: boolean
  transfersFocus?: boolean
  skipUsageRecord?: boolean
  usageKey?: string
  iconKind: PaletteIconKind
  quickRating?: QuickRatingMatch
  secondaryAction?: SecondaryPaletteAction
  canOpenEntityActions?: boolean
  hasAfterTruncationNote?: boolean
  onRun: () => void
  onSecondaryRun?: () => void
  onOpenEntityActions?: () => void
}

const inputBarClass = css({
  h: 'cmdkInputH',
  px: '4',
  borderBottom: 'hairline',
  display: 'flex',
  alignItems: 'center',
  gap: '2.5',
})

const breadcrumbChipClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  maxW: 'searchInput',
  px: '2',
  py: '0.5',
  borderRadius: 'control',
  bg: 'bg.raised',
  color: 'fg.default',
  textStyle: 'meta',
  flexShrink: 0,
  userSelect: 'none',
})

const breadcrumbTextClass = css({
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const inputFieldClass = css({
  flex: '1',
  minW: '0',
  bg: 'transparent',
  border: 'none',
  outline: 'none',
  color: 'fg.default',
  textStyle: 'body',
  _placeholder: {
    color: 'fg.muted',
  },
})

const listWrapClass = css({
  maxH: 'cmdkMaxH',
  overflowY: 'auto',
  p: '1.5',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.5',
})

const sectionLabelClass = css({
  px: '2.5',
  pt: '1.5',
  pb: '1',
  textStyle: 'badge',
  letterSpacing: 'kicker',
  textTransform: 'uppercase',
  color: 'fg.muted',
  userSelect: 'none',
})

const truncationNoteClass = css({
  px: '2.5',
  py: '1',
  textStyle: 'meta',
  color: 'fg.muted',
  userSelect: 'none',
})

const rowBtnClass = css({
  minH: 'cmdkRow',
  px: '2.5',
  py: '1.5',
  borderRadius: 'control',
  border: 'none',
  bg: 'transparent',
  color: 'fg.default',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  cursor: 'pointer',
  textAlign: 'left',
  userSelect: 'none',
  "&[data-highlighted='true']": {
    bg: 'accent.soft',
  },
  "&[data-tone='danger']": {
    color: 'status.reject',
  },
})

const rowLeftClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2.5',
  minW: '0',
  flex: '1',
})

const iconBoxClass = css({
  w: 'icon',
  h: 'icon',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: 'fg.secondary',
  flexShrink: 0,
  "[data-tone='danger'] &": {
    color: 'status.reject',
  },
  "[data-highlighted='true'] &": {
    color: 'fg.default',
  },
})

const rowTitleWrapClass = css({
  display: 'flex',
  alignItems: 'baseline',
  gap: '2',
  minW: '0',
  flex: '1',
})

const rowTitleClass = css({
  textStyle: 'control',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const rowSubtitleClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
  flexShrink: 1,
})

const rowMetaWrapClass = css({
  display: 'inline-flex',
  alignItems: 'baseline',
  gap: '1.5',
  minW: '0',
  flexShrink: 1,
})

const rowCountClass = css({
  textStyle: 'meta',
  fontVariantNumeric: 'tabular-nums',
  color: 'fg.muted',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  "&[data-tone='warn']": {
    color: 'status.warn',
  },
})

const rowMetaSepClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
  flexShrink: 0,
})

const activeStatusClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  textStyle: 'meta',
  color: 'fg.secondary',
  whiteSpace: 'nowrap',
  flexShrink: 0,
})

const rowRightClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  flexShrink: 0,
})

const accessoryLabelClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
  flexShrink: 0,
})

const footerClass = css({
  h: 'cmdkFooterH',
  px: '4',
  borderTop: 'hairline',
  bg: 'bg.surface',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  textStyle: 'meta',
  color: 'fg.muted',
  userSelect: 'none',
})

const footerLeftClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  minW: '0',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
})

const footerRightClass = css({
  flexShrink: 0,
  whiteSpace: 'nowrap',
})

const emptyStateClass = css({
  py: '6',
  px: '4',
  textAlign: 'center',
  textStyle: 'meta',
  color: 'fg.muted',
})

function renderCommandIcon(id: string, isDarkMode: boolean): JSX.Element {
  switch (id) {
    case 'view.toggleSidebar':
      return <PanelLeft size={14} />
    case 'view.densityDecrease':
    case 'view.densityIncrease':
    case 'asset.openLightbox':
      return <Maximize2 size={14} />
    case 'view.toggleBadges':
      return <Eye size={14} />
    case 'view.toggleInspector':
      return <PanelRight size={14} />
    case 'view.toggleTheme':
      return isDarkMode ? <Sun size={14} /> : <Moon size={14} />
    case 'settings.open':
      return <Settings size={14} />
    case 'palette.resetRanking':
      return <RotateCcw size={14} />
    case 'filter.focusSearch':
      return <Search size={14} />
    case 'filter.toggleBar':
      return <SlidersHorizontal size={14} />
    case 'filter.clearAll':
    case 'selection.clear':
      return <X size={14} />
    case 'selection.selectAll':
      return <CheckSquare size={14} />
    case 'triage.pick':
      return <Flag size={14} />
    case 'triage.reject':
      return <Ban size={14} />
    case 'triage.unflag':
      return <FlagOff size={14} />
    case 'triage.setRating':
      return <Star size={14} />
    case 'tags.editSelection':
    case 'tag.create':
      return <Tag size={14} />
    case 'tag.rename':
      return <Pencil size={14} />
    case 'tag.delete':
      return <Trash2 size={14} />
    case 'collection.create':
    case 'collection.addToPicker':
      return <Layers size={14} />
    case 'collection.toggleActiveTarget':
    case 'collection.toggleTarget':
      return <Target size={14} />
    case 'collection.quickAdd':
      return <Plus size={14} />
    case 'collection.setCover':
      return <Images size={14} />
    case 'collection.removeSelected':
    case 'collection.deleteActive':
    case 'collection.delete':
    case 'missing.purge':
    case 'library.purgeCache':
    case 'folder.remove':
      return <Trash2 size={14} />
    case 'collection.editActive':
    case 'collection.edit':
      return <Pencil size={14} />
    case 'collection.export':
    case 'export.open':
      return <Share size={14} />
    case 'export.cancel':
      return <CircleX size={14} />
    case 'collection.resetActiveCover':
    case 'collection.resetCover':
      return <RotateCcw size={14} />
    case 'missing.relocate':
    case 'folder.relocate':
      return <FolderSearch size={14} />
    case 'folder.rescan':
    case 'library.rescanAll':
      return <RefreshCw size={14} />
    case 'folder.prewarm':
      return <Images size={14} />
    case 'library.addFolder':
      return <FolderPlus size={14} />
    case 'library.newLibrary':
    case 'library.openLibrary':
      return <BookOpen size={14} />
    default:
      return <Terminal size={14} />
  }
}

function renderPaletteIcon(iconKind: PaletteIconKind, isDarkMode: boolean): JSX.Element {
  switch (iconKind.kind) {
    case 'nav-all':
      return <Images size={14} />
    case 'nav-missing':
      return <FolderX size={14} />
    case 'nav-collection':
      return <Layers size={14} />
    case 'nav-folder':
      return iconKind.offline ? <HardDrive size={14} /> : <Folder size={14} />
    case 'nav-tag':
      return <Tag size={14} />
    case 'library':
      return <BookOpen size={14} />
    case 'fallback-collection':
    case 'fallback-tag':
      return <Plus size={14} />
    case 'rate-clear':
      return <StarOff size={14} />
    case 'command':
      return renderCommandIcon(iconKind.id, isDarkMode)
  }
}

function CommandPaletteToggleHotkey(props: {
  open: boolean
  queryEmpty: boolean
  onClose: () => void
  onOpenShortcuts: () => void
}) {
  const ctx = useHotkeysContext()
  const appHotkeys = ctx?.appHotkeysStore ? useAppHotkeys() : null

  createHotkey(
    () => (appHotkeys ? appHotkeys()['command.palette'] : folioAppHotkeys['command.palette']),
    () => {
      props.onClose()
    },
    () => ({
      scope: 'command-palette',
      enabled: props.open,
    }),
  )

  createHotkey(
    () => (appHotkeys ? appHotkeys()['help.shortcuts'] : folioAppHotkeys['help.shortcuts']),
    () => {
      props.onOpenShortcuts()
    },
    () => ({
      scope: 'command-palette',
      enabled: props.open,
      ignoreInputs: props.queryEmpty ? false : 'auto',
    }),
  )

  return null
}

export function CommandPalette() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const locale = useAppLocale()
  const m = useMessages()
  const commands = useCommands()

  let inputEl: HTMLInputElement | undefined
  let listEl: HTMLDivElement | undefined
  const rowRefs = new Map<string, HTMLButtonElement>()

  const [session, setSession] = createSignal<PaletteSession | null>(null)
  const [pinnedKeys, setPinnedKeys] = createSignal<string[]>([])
  const [viewStack, setViewStack] = createSignal<PaletteView[]>([{ kind: 'root' }])
  const [query, setQuery] = createSignal('')
  const [highlightIndex, setHighlightIndex] = createSignal(0)
  const [pointerMoved, setPointerMoved] = createSignal(false)
  const [pinFeedback, setPinFeedback] = createSignal<string | null>(null)

  let skipNextCloseAutoFocus = false
  let popFocusRaf: number | null = null

  const cancelPopFocusRaf = () => {
    if (popFocusRaf !== null) {
      window.cancelAnimationFrame(popFocusRaf)
      popFocusRaf = null
    }
  }

  onSettled(() => cancelPopFocusRaf)
  onCleanup(() => rowRefs.clear())

  createEffect(
    () => workspace.commandPaletteOpen(),
    (isOpen) => {
      if (!isOpen) {
        cancelPopFocusRaf()
        rowRefs.clear()
        setSession(null)
        setViewStack([{ kind: 'root' }])
        setQuery('')
        setHighlightIndex(0)
        setPointerMoved(false)
        setPinFeedback(null)
        return
      }

      const initialQuery = untrack(() => workspace.consumeCommandPaletteInitialQuery())
      const snap = untrack(() => {
        const now = Date.now()
        const loc = workspace.locale?.() ?? locale()
        const libraryUuid = resolveActiveLibraryUuid(library)
        const validLibraryKeys = buildValidLibraryKeys(library)
        const context = resolvePaletteContext(library, workspace)
        const usage = readCommandUsageSnapshot(libraryUuid, { validLibraryKeys })
        const candidates = buildRootCandidates({ library, workspace, commands, context, locale: loc })
        return {
          libraryUuid,
          validLibraryKeys,
          context,
          usage,
          candidates,
          openedAt: now,
        }
      })

      setSession(snap)
      setPinnedKeys(snap.usage.pinnedKeys)
      setViewStack([{ kind: 'root' }])
      setQuery(initialQuery)
      setHighlightIndex(0)
      setPointerMoved(false)
      setPinFeedback(null)

      const raf = window.requestAnimationFrame(() => {
        if (inputEl) {
          inputEl.focus()
          if (initialQuery.length > 0) {
            inputEl.setSelectionRange(initialQuery.length, initialQuery.length)
          }
        }
      })
      return () => window.cancelAnimationFrame(raf)
    },
  )

  const activeView = createMemo<PaletteView>(() => {
    const stack = viewStack()
    return stack[stack.length - 1] ?? { kind: 'root' }
  })

  const rootRankResult = createMemo<RankedPaletteResult<PaletteRootCandidate> | null>(() => {
    const snap = session()
    const view = activeView()
    if (!snap || view.kind !== 'root') {
      return null
    }
    return rankPaletteItems({
      candidates: snap.candidates,
      context: snap.context,
      usage: snap.usage,
      pinnedKeys: pinnedKeys(),
      rawQuery: query(),
      now: snap.openedAt,
      locale: locale(),
    })
  })

  const activeParsedQuery = createMemo<ParsedPaletteQuery | null>(() => rootRankResult()?.parsedQuery ?? null)

  const pushRateView = (ctx: PaletteContext, savedRootQuery: string) => {
    setViewStack((prev) => [
      ...prev,
      {
        kind: 'rate',
        targetIds: ctx.targetIds,
        targetLabel: formatPhotoTargetLabel(ctx, locale()),
        currentRating: ctx.commonRating,
        savedRootQuery,
      },
    ])
    setQuery('')
    setHighlightIndex(0)
    setPinFeedback(null)
    inputEl?.focus()
  }

  const pushEntityActionsView = (candidate: PaletteRootCandidate, savedRootQuery: string) => {
    const entity = candidate.entityMeta
    if (!entity) {
      return
    }
    setViewStack((prev) => [
      ...prev,
      {
        kind: 'entity-actions',
        entity,
        savedRootQuery,
      },
    ])
    setQuery('')
    setHighlightIndex(0)
    setPinFeedback(null)
    inputEl?.focus()
  }

  const popView = () => {
    const stack = viewStack()
    if (stack.length <= 1) {
      return
    }
    const popped = stack[stack.length - 1]
    setViewStack(stack.slice(0, -1))
    const restoredQuery = popped.kind === 'root' ? '' : popped.savedRootQuery
    setQuery(restoredQuery)
    setHighlightIndex(0)
    setPinFeedback(null)
    cancelPopFocusRaf()
    popFocusRaf = window.requestAnimationFrame(() => {
      popFocusRaf = null
      if (inputEl) {
        inputEl.focus()
        const len = restoredQuery.length
        inputEl.setSelectionRange(len, len)
      }
    })
  }

  const recordUsageForRun = (key: string | undefined, queryUsed: string) => {
    const snap = session()
    if (!snap || !key) {
      return
    }
    const isPhotoContext = snap.context.mode === 'lightbox' || snap.context.mode === 'photo-selection'
    recordPaletteUsage(snap.libraryUuid, key, {
      source: 'palette',
      query: queryUsed,
      isPhotoContext,
      validLibraryKeys: snap.validLibraryKeys,
    })
  }

  const displayRows = createMemo<DisplayRow[]>(() => {
    const snap = session()
    if (!snap) {
      return []
    }
    const view = activeView()

    if (view.kind === 'rate') {
      const q = query().trim()
      const ratingItems = buildRatingSubViewItems(view.currentRating, locale())
      const rows: DisplayRow[] = []
      for (const item of ratingItems) {
        if (q) {
          const hit = scoreCommandItem(q, {
            title: item.title,
            keywords: item.keywords,
          })
          if (!hit) {
            continue
          }
          rows.push({
            key: item.key,
            section: m().palette.sections.setRating,
            title: item.title,
            titleRanges: hit.titleRanges,
            shortcut: item.shortcut,
            active: item.active,
            iconKind: item.rating === 0 ? { kind: 'rate-clear' } : { kind: 'command', id: 'triage.setRating' },
            onRun: () => {
              library.applyRating(view.targetIds, item.rating)
              recordUsageForRun('cmd:triage.setRating', view.savedRootQuery)
            },
          })
        } else {
          rows.push({
            key: item.key,
            section: m().palette.sections.setRating,
            title: item.title,
            titleRanges: [],
            shortcut: item.shortcut,
            active: item.active,
            iconKind: item.rating === 0 ? { kind: 'rate-clear' } : { kind: 'command', id: 'triage.setRating' },
            onRun: () => {
              library.applyRating(view.targetIds, item.rating)
              recordUsageForRun('cmd:triage.setRating', view.savedRootQuery)
            },
          })
        }
      }
      return rows
    }

    if (view.kind === 'entity-actions') {
      const q = query().trim()
      const actionItems = buildEntityActionItems({
        entity: view.entity,
        context: snap.context,
        library,
        workspace,
        commands,
        locale: locale(),
      })
      const rows: DisplayRow[] = []
      for (const item of actionItems) {
        const hit = q
          ? scoreCommandItem(q, {
              title: item.title,
              subtitle: item.subtitle,
            })
          : { score: 1, titleRanges: [] }
        if (!hit) {
          continue
        }
        rows.push({
          key: item.key,
          section: view.entity.title,
          title: item.title,
          subtitle: item.subtitle,
          titleRanges: hit.titleRanges,
          shortcut: item.shortcut,
          tone: item.tone,
          active: item.active,
          transfersFocus: item.transfersFocus,
          skipUsageRecord: item.skipUsageRecord,
          usageKey: item.skipUsageRecord ? undefined : view.entity.key,
          iconKind: item.iconKind,
          onRun: item.run,
        })
      }
      return rows
    }

    const ranked = rootRankResult()
    if (!ranked) {
      return []
    }

    if (ranked.items.length === 0 && ranked.parsedQuery.term.length > 0) {
      const fallbacks = buildZeroResultFallbacks({
        parsedQuery: ranked.parsedQuery,
        context: snap.context,
        library,
        locale: locale(),
      })
      return fallbacks.map((fb) => ({
        key: fb.key,
        section: m().palette.sections.create,
        title: fb.title,
        titleRanges: [],
        accessoryLabel: fb.accessoryLabel,
        iconKind: fb.iconKind,
        skipUsageRecord: true,
        onRun: fb.run,
      }))
    }

    const isSearchMode = !ranked.showSectionHeaders
    const lastNavIdx = ranked.items.reduce((acc, r, i) => (r.sectionKind === 'navigation' ? i : acc), -1)

    return ranked.items.map((entry, idx) => {
      const item = entry.item
      const isSetRating = item.commandId === 'triage.setRating'
      const quickRating = entry.quickRating
      const title =
        isSetRating && quickRating ? `${item.title.replace(/…$/, '')} → ${quickRating.previewSuffix}` : item.title
      const skipUsageRecord = item.commandId === 'palette.resetRanking'
      const secondaryAction = item.secondaryAction

      const cmdDef = item.commandId ? commands.get(item.commandId) : undefined
      const rawHotkeyId = item.hotkeyId ?? cmdDef?.hotkeyId
      const hotkeyId = rawHotkeyId && isFolioHotkeyId(rawHotkeyId) ? rawHotkeyId : undefined

      return {
        key: item.key,
        section: entry.section,
        title,
        countLabel: item.countLabel,
        countTone: item.countTone,
        subtitle: item.subtitle,
        tooltip: item.tooltip,
        titleRanges: entry.titleRanges,
        hotkeyId,
        shortcut: item.shortcutHint ?? cmdDef?.shortcutHint,
        badgeText: item.badgeText,
        badgeTone: item.badgeTone,
        badgeIcon: item.badgeIcon,
        accessoryLabel: isSearchMode ? item.accessoryLabel : undefined,
        tone: item.tone,
        active: item.active,
        pinned: entry.pinned,
        pinnable: item.pinnable,
        transfersFocus: item.transfersFocus,
        skipUsageRecord,
        usageKey: skipUsageRecord ? undefined : item.key,
        iconKind: item.iconKind,
        quickRating,
        secondaryAction,
        canOpenEntityActions: Boolean(item.entityMeta),
        hasAfterTruncationNote: idx === lastNavIdx && ranked.truncatedNavigationCount > 0,
        onRun: () => {
          if (isSetRating) {
            if (quickRating) {
              library.applyRating(snap.context.targetIds, quickRating.rating)
              recordUsageForRun('cmd:triage.setRating', query())
              workspace.setCommandPaletteOpen(false)
              return
            }
            pushRateView(snap.context, query())
            return
          }
          if (!skipUsageRecord) {
            recordUsageForRun(item.key, query())
          }
          if (item.transfersFocus) {
            skipNextCloseAutoFocus = true
          }
          workspace.setCommandPaletteOpen(false)
          item.run()
        },
        onSecondaryRun: secondaryAction
          ? () => {
              recordUsageForRun(item.key, query())
              if (secondaryAction.transfersFocus) {
                skipNextCloseAutoFocus = true
              }
              workspace.setCommandPaletteOpen(false)
              secondaryAction.run()
            }
          : undefined,
        onOpenEntityActions: item.entityMeta
          ? () => {
              pushEntityActionsView(item, query())
            }
          : undefined,
      }
    })
  })

  const showSectionHeaders = createMemo(() => {
    const view = activeView()
    if (view.kind !== 'root') {
      return false
    }
    return rootRankResult()?.showSectionHeaders ?? true
  })

  const truncatedNavigationCount = createMemo(() => {
    if (activeView().kind !== 'root') {
      return 0
    }
    return rootRankResult()?.truncatedNavigationCount ?? 0
  })

  createEffect(
    () => displayRows().length,
    (count) => {
      if (count <= 0) {
        setHighlightIndex(0)
      } else {
        setHighlightIndex((idx) => (idx >= count ? 0 : idx))
      }
    },
  )

  const scrollHighlightedIntoView = (idx: number) => {
    const row = displayRows()[idx]
    if (!row || !listEl) {
      return
    }
    const el = rowRefs.get(row.key)
    el?.scrollIntoView({ block: 'nearest' })
  }

  const executeRow = (row: DisplayRow) => {
    const view = activeView()
    if (view.kind === 'root') {
      row.onRun()
      return
    }
    if (row.transfersFocus) {
      skipNextCloseAutoFocus = true
    }
    if (!row.skipUsageRecord && row.usageKey) {
      recordUsageForRun(row.usageKey, view.savedRootQuery)
    }
    workspace.setCommandPaletteOpen(false)
    row.onRun()
  }

  const handleTogglePin = (row: DisplayRow | undefined) => {
    const snap = session()
    if (!snap || activeView().kind !== 'root' || !row || !row.pinnable) {
      return
    }
    const res = togglePinnedCommandKey(snap.libraryUuid, row.key, {
      validLibraryKeys: snap.validLibraryKeys,
    })
    setPinnedKeys(res.pinnedKeys)
    const pf = m().palette.pinFeedback
    if (res.status === 'pinned') {
      setPinFeedback(pf.pinned(res.pinnedKeys.length))
    } else if (res.status === 'unpinned') {
      setPinFeedback(pf.unpinned)
    } else {
      setPinFeedback(pf.limitReached)
    }
  }

  const parseDigitKey = (e: KeyboardEvent): number | null => {
    if (/^[0-5]$/.test(e.key)) {
      return Number(e.key)
    }
    if (/^Digit[0-5]$/.test(e.code)) {
      return Number(e.code.slice(5))
    }
    return null
  }

  const handleInputKeyDown = (e: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    if (e.isComposing || e.keyCode === 229) {
      return
    }

    const view = activeView()

    if (view.kind === 'rate' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const trimmed = query().trim()
      if (trimmed === '' || /^[0-5]$/.test(trimmed)) {
        const digit = parseDigitKey(e)
        if (digit !== null) {
          e.preventDefault()
          library.applyRating(view.targetIds, digit)
          recordUsageForRun('cmd:triage.setRating', view.savedRootQuery)
          workspace.setCommandPaletteOpen(false)
          return
        }
      }
    }

    const list = displayRows()
    const currentRow = list[highlightIndex()]

    if (view.kind === 'root' && (e.metaKey || e.ctrlKey) && e.shiftKey && e.code === 'KeyP') {
      e.preventDefault()
      handleTogglePin(currentRow)
      return
    }

    if (view.kind === 'root' && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      if (currentRow?.onSecondaryRun) {
        e.preventDefault()
        currentRow.onSecondaryRun()
      }
      return
    }

    if (view.kind === 'root' && e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      e.preventDefault()
      if (currentRow?.onOpenEntityActions) {
        currentRow.onOpenEntityActions()
      }
      return
    }

    if (e.key === 'Backspace' && view.kind !== 'root' && query() === '') {
      e.preventDefault()
      popView()
      return
    }

    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
      e.preventDefault()
      if (list.length > 0) {
        const nextIdx = (highlightIndex() + 1) % list.length
        setHighlightIndex(nextIdx)
        scrollHighlightedIntoView(nextIdx)
      }
      return
    }
    if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
      e.preventDefault()
      if (list.length > 0) {
        const nextIdx = (highlightIndex() - 1 + list.length) % list.length
        setHighlightIndex(nextIdx)
        scrollHighlightedIntoView(nextIdx)
      }
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (currentRow) {
        executeRow(currentRow)
      }
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (viewStack().length > 1) {
        popView()
      } else {
        workspace.setCommandPaletteOpen(false)
      }
    }
  }

  const inputPlaceholder = createMemo(() => {
    const ph = m().palette.placeholders
    const view = activeView()
    if (view.kind === 'rate') {
      return ph.rate
    }
    if (view.kind === 'entity-actions') {
      return ph.entityActions(view.entity.title)
    }
    return ph.root
  })

  const emptyMessage = createMemo(() => {
    const em = m().palette.empty
    const view = activeView()
    if (view.kind === 'rate') {
      return em.rate
    }
    if (view.kind === 'entity-actions') {
      return em.entityActions
    }
    const parsed = activeParsedQuery()
    if (parsed?.prefixChar === '@') {
      return em.collections
    }
    if (parsed?.prefixChar === '#') {
      return em.tags
    }
    if (parsed?.prefixChar === '/') {
      return em.folders
    }
    return em.root
  })

  const highlightedRow = createMemo(() => displayRows()[highlightIndex()])

  const footerRightText = createMemo(() => {
    const fh = m().palette.footerHints
    const isMac = workspace.isMac?.() ?? true
    const view = activeView()
    if (view.kind === 'rate') {
      return fh.rate
    }
    if (view.kind === 'entity-actions') {
      return fh.entityActions
    }
    const row = highlightedRow()
    if (!row) {
      return fh.closeOnly
    }
    if (row.secondaryAction && row.canOpenEntityActions) {
      return fh.entityWithSecondary(isMac, row.secondaryAction.label)
    }
    if (row.canOpenEntityActions) {
      return fh.entityOpenOnly
    }
    if (row.key === 'cmd:triage.setRating' && !row.quickRating) {
      return fh.chooseRating
    }
    if (row.pinnable) {
      return fh.pinnable(isMac, Boolean(row.pinned))
    }
    return fh.defaultRun
  })

  return (
    <CommandDialog
      open={workspace.commandPaletteOpen()}
      ariaLabel={m().palette.ariaLabel}
      onOpenChange={(open) => workspace.setCommandPaletteOpen(open)}
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        inputEl?.focus()
      }}
      onCloseAutoFocus={(e) => {
        if (skipNextCloseAutoFocus) {
          e.preventDefault()
          skipNextCloseAutoFocus = false
        }
      }}
      onEscapeKeyDown={(e) => {
        if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) {
          e.preventDefault()
          return
        }
        if (viewStack().length > 1) {
          e.preventDefault()
          popView()
        }
      }}
    >
      <CommandPaletteToggleHotkey
        open={workspace.commandPaletteOpen()}
        queryEmpty={query().length === 0}
        onClose={() => workspace.setCommandPaletteOpen(false)}
        onOpenShortcuts={() => {
          skipNextCloseAutoFocus = true
          workspace.setCommandPaletteOpen(false)
          workspace.setShortcutsHelpOpen(true)
        }}
      />
      <div
        onPointerMove={() => {
          if (!pointerMoved()) {
            setPointerMoved(true)
          }
        }}
      >
        <div class={inputBarClass}>
          <Show
            when={activeView().kind !== 'root'}
            fallback={<Search size={15} class={css({ color: 'fg.muted', flexShrink: 0 })} aria-hidden="true" />}
          >
            {(() => {
              const view = activeView()
              if (view.kind === 'rate') {
                return (
                  <span class={breadcrumbChipClass} data-palette-breadcrumb="rate">
                    <Star size={12} class={css({ flexShrink: 0 })} />
                    <span class={breadcrumbTextClass}>
                      {m().palette.sections.setRating} · {view.targetLabel}
                    </span>
                  </span>
                )
              }
              if (view.kind === 'entity-actions') {
                const kindLabel =
                  view.entity.kind === 'collection'
                    ? m().views.collection
                    : view.entity.kind === 'folder'
                      ? m().views.folder
                      : m().views.tag
                return (
                  <span class={breadcrumbChipClass} data-palette-breadcrumb="entity-actions">
                    <span class={breadcrumbTextClass}>
                      {kindLabel} · {view.entity.title}
                    </span>
                    <ChevronRight size={12} class={css({ flexShrink: 0, color: 'fg.muted' })} />
                  </span>
                )
              }
              return null
            })()}
          </Show>

          <input
            ref={(el) => {
              inputEl = el
            }}
            type="text"
            value={query()}
            placeholder={inputPlaceholder()}
            aria-label={m().palette.searchAria}
            onInput={(e) => {
              setQuery(e.currentTarget.value)
              setHighlightIndex(0)
              setPinFeedback(null)
            }}
            onKeyDown={handleInputKeyDown}
            class={inputFieldClass}
          />
          <Kbd label="Esc" size="md" />
        </div>

        <div
          ref={(el) => {
            listEl = el
          }}
          role="listbox"
          aria-label={m().palette.resultsAria}
          class={listWrapClass}
        >
          <Show when={displayRows().length > 0} fallback={<p class={emptyStateClass}>{emptyMessage()}</p>}>
            <For each={displayRows()} keyed={(row) => row.key}>
              {(row, idx) => {
                const showHeader = createMemo(() => {
                  if (!showSectionHeaders()) {
                    return false
                  }
                  const curIdx = idx()
                  if (curIdx === 0) {
                    return true
                  }
                  const prev = displayRows()[curIdx - 1]
                  return prev ? prev.section !== row().section : false
                })
                const highlighted = () => highlightIndex() === idx()
                const segments = createMemo(() => splitHighlightSegments(row().title, row().titleRanges))
                const isDarkMode = () => workspace.mode() === 'dark'
                const rowKey = untrack(row).key
                let rowEl: HTMLButtonElement | undefined
                onCleanup(() => {
                  if (rowEl && rowRefs.get(rowKey) === rowEl) {
                    rowRefs.delete(rowKey)
                  }
                  rowEl = undefined
                })

                return (
                  <>
                    <Show when={showHeader()}>
                      <div class={sectionLabelClass}>{row().section}</div>
                    </Show>
                    <button
                      ref={(el) => {
                        rowEl = el
                        rowRefs.set(rowKey, el)
                      }}
                      type="button"
                      role="option"
                      title={row().tooltip}
                      aria-selected={highlighted() ? 'true' : 'false'}
                      data-highlighted={highlighted() ? 'true' : 'false'}
                      data-tone={row().tone ?? 'default'}
                      class={rowBtnClass}
                      onPointerEnter={() => {
                        if (pointerMoved()) {
                          setHighlightIndex(idx())
                        }
                      }}
                      onClick={() => executeRow(row())}
                    >
                      <span class={rowLeftClass}>
                        <span class={iconBoxClass}>{renderPaletteIcon(row().iconKind, isDarkMode())}</span>
                        <span class={rowTitleWrapClass}>
                          <span class={rowTitleClass}>
                            <For each={segments()}>
                              {(seg) => (
                                <Show when={seg.hit} fallback={seg.text}>
                                  <span class={css({ color: 'accent.default', fontWeight: 'semibold' })}>
                                    {seg.text}
                                  </span>
                                </Show>
                              )}
                            </For>
                          </span>
                          <Show when={row().countLabel || row().subtitle}>
                            <span class={rowMetaWrapClass}>
                              <Show when={row().countLabel}>
                                {(count) => (
                                  <span class={rowCountClass} data-tone={row().countTone ?? 'muted'}>
                                    {count()}
                                  </span>
                                )}
                              </Show>
                              <Show when={row().countLabel && row().subtitle}>
                                <span aria-hidden="true" class={rowMetaSepClass}>
                                  ·
                                </span>
                              </Show>
                              <Show when={row().subtitle}>
                                {(sub) => <span class={rowSubtitleClass}>{sub()}</span>}
                              </Show>
                            </span>
                          </Show>
                        </span>
                      </span>

                      <span class={rowRightClass}>
                        <Show when={row().pinned}>
                          <Pin
                            size={11}
                            class={css({ color: 'fg.muted', flexShrink: 0 })}
                            aria-label={m().palette.badges.pinnedAria}
                          />
                        </Show>
                        <Show when={row().accessoryLabel}>
                          {(label) => <span class={accessoryLabelClass}>{label()}</span>}
                        </Show>
                        <Show when={row().badgeText}>
                          {(text) => (
                            <Badge tone={row().badgeTone ?? 'neutral'} pad="md">
                              <Show when={row().badgeIcon === 'target'}>
                                <Target size={11} aria-hidden="true" />
                              </Show>
                              <span>{text()}</span>
                            </Badge>
                          )}
                        </Show>
                        <Show when={row().active}>
                          <span class={activeStatusClass} data-palette-active="true">
                            <Check size={12} aria-hidden="true" />
                            <span>{m().palette.badges.activeStatus}</span>
                          </span>
                        </Show>
                        <Show
                          when={row().hotkeyId}
                          fallback={<Show when={row().shortcut}>{(sc) => <Kbd label={sc()} size="md" />}</Show>}
                        >
                          {(id) => <ShortcutKbd id={id()} size="md" />}
                        </Show>
                      </span>
                    </button>
                    <Show when={row().hasAfterTruncationNote && truncatedNavigationCount() > 0}>
                      <div class={truncationNoteClass}>{m().palette.truncationNote(truncatedNavigationCount())}</div>
                    </Show>
                  </>
                )
              }}
            </For>
          </Show>
        </div>

        <div class={footerClass}>
          <span class={footerLeftClass}>
            <Show
              when={pinFeedback()}
              fallback={
                <Show
                  when={(() => {
                    const view = activeView()
                    if (view.kind === 'rate') {
                      return `${m().palette.sections.setRating} · ${view.targetLabel}`
                    }
                    if (view.kind === 'entity-actions') {
                      return view.entity.title
                    }
                    return null
                  })()}
                  fallback={
                    <Show
                      when={(() => {
                        const ctx = session()?.context
                        if (!ctx || (ctx.mode !== 'lightbox' && ctx.mode !== 'photo-selection')) {
                          return null
                        }
                        return m().palette.targetSummary(formatPhotoTargetLabel(ctx, locale()))
                      })()}
                      fallback={
                        <Show when={library.targetCollection()} fallback={<span>{m().palette.prefixLegend}</span>}>
                          {(target) => (
                            <span class={css({ display: 'inline-flex', alignItems: 'center', gap: '1.5', minW: '0' })}>
                              <Target size={12} class={css({ color: 'accent.default', flexShrink: 0 })} />
                              <span class={css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>
                                {m().palette.quickAddFooter(target().title)}
                              </span>
                              <ShortcutKbd id="collection.quickAdd" size="sm" />
                            </span>
                          )}
                        </Show>
                      }
                    >
                      {(targetSummary) => <span>{targetSummary()}</span>}
                    </Show>
                  }
                >
                  {(subLabel) => <span>{subLabel()}</span>}
                </Show>
              }
            >
              {(msg) => <span>{msg()}</span>}
            </Show>
          </span>

          <span class={footerRightClass}>{footerRightText()}</span>
        </div>
      </div>
    </CommandDialog>
  )
}
