import {
  Ban,
  BookOpen,
  CheckSquare,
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
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Sun,
  Tag,
  Terminal,
  Trash2,
  X,
} from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Show, untrack } from 'solid-js'
import type { JSX } from '@solidjs/web'
import { css } from 'styled-system/css'
import type { CommandCategory } from '@/lib/commandRegistry'
import { scoreCommandItem, splitHighlightSegments, type MatchRange } from '@/lib/commandSearch'
import { middleTruncate } from '@/lib/text'
import { useLibraryStore, useWorkspaceStore } from '@/stores'
import { Badge, CommandDialog } from '@/ui'
import { useCommands } from './CommandContext'

interface PaletteItem {
  key: string
  section: 'Navigation' | 'Commands' | 'Libraries'
  categoryLabel: string
  title: string
  subtitle?: string
  keywords?: readonly string[]
  shortcut?: string
  badgeText?: string
  badgeTone?: 'neutral' | 'warn' | 'accent'
  tone?: 'default' | 'danger'
  active?: boolean
  transfersFocus?: boolean
  icon: () => JSX.Element
  run: () => void
  titleRanges: MatchRange[]
  score: number
}

const FOCUS_TRANSFER_COMMANDS = new Set([
  'filter.focusSearch',
  'tags.editSelection',
  'collection.addToPicker',
  'collection.create',
  'collection.editActive',
  'collection.deleteActive',
  'tag.create',
  'library.newLibrary',
  'missing.purge',
])

const CATEGORY_LABELS: Record<CommandCategory, string> = {
  view: 'View',
  selection: 'Selection',
  filter: 'Filter',
  triage: 'Triage',
  tags: 'Tags',
  collection: 'Collection',
  missing: 'Missing',
  folder: 'Folder',
  tag: 'Tag',
  library: 'Library',
}

const inputBarClass = css({
  h: 'cmdkInputH',
  px: '4',
  borderBottom: 'hairline',
  display: 'flex',
  alignItems: 'center',
  gap: '2.5',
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
  flexShrink: 1,
})

const rowRightClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
  flexShrink: 0,
})

const kbdClass = css({
  textStyle: 'mono',
  fontSize: 'badge',
  color: 'fg.muted',
  bg: 'bg.fill',
  border: 'hairline',
  borderRadius: 'badge',
  px: '1.5',
  py: '0.5',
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

const emptyStateClass = css({
  py: '6',
  px: '4',
  textAlign: 'center',
  textStyle: 'meta',
  color: 'fg.muted',
})

function commandIcon(id: string, isDarkMode: boolean): JSX.Element {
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
    case 'tags.editSelection':
    case 'tag.create':
      return <Tag size={14} />
    case 'collection.create':
    case 'collection.addToPicker':
    case 'collection.toggleActiveTarget':
      return <Layers size={14} />
    case 'collection.quickAdd':
      return <Plus size={14} />
    case 'collection.setCover':
      return <Images size={14} />
    case 'collection.removeSelected':
    case 'collection.deleteActive':
    case 'missing.purge':
      return <Trash2 size={14} />
    case 'collection.editActive':
      return <Pencil size={14} />
    case 'collection.resetActiveCover':
      return <RotateCcw size={14} />
    case 'missing.relocate':
      return <FolderSearch size={14} />
    case 'library.addFolder':
      return <FolderPlus size={14} />
    case 'library.rescanAll':
      return <RefreshCw size={14} />
    case 'library.newLibrary':
    case 'library.openLibrary':
      return <BookOpen size={14} />
    default:
      if (id.startsWith('triage.rate.')) {
        return <Star size={14} />
      }
      return <Terminal size={14} />
  }
}

export function CommandPalette() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const commands = useCommands()

  let inputEl: HTMLInputElement | undefined
  let listEl: HTMLDivElement | undefined
  const rowRefs = new Map<string, HTMLButtonElement>()

  const [query, setQuery] = createSignal('')
  const [highlightIndex, setHighlightIndex] = createSignal(0)
  const [pointerMoved, setPointerMoved] = createSignal(false)

  let skipNextCloseAutoFocus = false

  createEffect(
    () => workspace.commandPaletteOpen(),
    (isOpen) => {
      if (!isOpen) {
        setQuery('')
        setHighlightIndex(0)
        setPointerMoved(false)
        return
      }
      setPointerMoved(false)
      setHighlightIndex(0)
      const raf = window.requestAnimationFrame(() => {
        inputEl?.focus()
      })
      return () => window.cancelAnimationFrame(raf)
    },
  )

  const allItems = createMemo<PaletteItem[]>(() => {
    if (!workspace.commandPaletteOpen()) {
      return []
    }

    const items: PaletteItem[] = []
    const isLightbox = workspace.lightboxOpen()

    const navigateAndReveal = (fn: () => void) => {
      if (isLightbox) {
        workspace.closeLightbox()
      }
      fn()
      workspace.closeDrawer()
    }

    // Navigation: All Photos & Missing
    items.push({
      key: 'nav:all',
      section: 'Navigation',
      categoryLabel: 'Catalog',
      title: 'All Photos',
      subtitle: `${library.totalOnline()} photos`,
      keywords: ['all', 'photos', 'catalog', 'library', 'home'],
      active:
        library.selectedRootId() === 0 &&
        library.selectedTagId() === 0 &&
        library.selectedCollectionId() === 0 &&
        library.filter().status !== 'missing',
      icon: () => <Images size={14} />,
      run: () => navigateAndReveal(() => library.selectRoot(0)),
      titleRanges: [],
      score: 1,
    })

    if (library.totalMissing() > 0) {
      items.push({
        key: 'nav:missing',
        section: 'Navigation',
        categoryLabel: 'Catalog',
        title: 'Missing Photos',
        badgeText: String(library.totalMissing()),
        badgeTone: 'warn',
        keywords: ['missing', 'offline', 'relocate'],
        active:
          library.selectedRootId() === 0 &&
          library.selectedTagId() === 0 &&
          library.selectedCollectionId() === 0 &&
          library.filter().status === 'missing',
        icon: () => <FolderX size={14} />,
        run: () =>
          navigateAndReveal(() => {
            library.selectMissing()
            workspace.setFilterBarOpen(true)
          }),
        titleRanges: [],
        score: 1,
      })
    }

    // Collections
    const targetColId = library.targetCollectionId()
    for (const col of library.collections()) {
      const isTarget = col.id === targetColId
      items.push({
        key: `nav:col:${col.id}`,
        section: 'Navigation',
        categoryLabel: 'Collection',
        title: col.title,
        subtitle: `${col.itemCount} ${col.itemCount === 1 ? 'photo' : 'photos'}`,
        keywords: ['collection', 'curate', col.description].filter(Boolean),
        badgeText: isTarget ? 'B' : undefined,
        badgeTone: isTarget ? 'accent' : undefined,
        active: library.selectedCollectionId() === col.id,
        icon: () => <Layers size={14} />,
        run: () => navigateAndReveal(() => library.selectCollection(col.id)),
        titleRanges: [],
        score: 1,
      })
    }

    // Folders
    for (const root of library.activeRoots()) {
      items.push({
        key: `nav:root:${root.id}`,
        section: 'Navigation',
        categoryLabel: 'Folder',
        title: root.label || middleTruncate(root.absPath, 28),
        subtitle: middleTruncate(root.absPath, 36),
        keywords: ['folder', 'root', root.absPath],
        badgeText: root.status === 'offline' ? 'Offline' : String(root.onlineCount),
        badgeTone: 'neutral',
        active: library.selectedRootId() === root.id,
        icon: () => (root.status === 'offline' ? <HardDrive size={14} /> : <Folder size={14} />),
        run: () => navigateAndReveal(() => library.selectRoot(root.id)),
        titleRanges: [],
        score: 1,
      })
    }

    // Tags
    for (const tag of library.tags()) {
      items.push({
        key: `nav:tag:${tag.id}`,
        section: 'Navigation',
        categoryLabel: 'Tag',
        title: tag.name,
        subtitle: `${tag.assetCount} ${tag.assetCount === 1 ? 'photo' : 'photos'}`,
        keywords: ['tag', 'label'],
        active: library.selectedTagId() === tag.id,
        icon: () => <Tag size={14} />,
        run: () => navigateAndReveal(() => library.selectTag(tag.id)),
        titleRanges: [],
        score: 1,
      })
    }

    // Registry Commands
    const isDark = workspace.mode() === 'dark'
    for (const cmd of commands.list()) {
      if (cmd.palette === false) {
        continue
      }
      if (isLightbox && cmd.shortcut?.scope === 'browse') {
        continue
      }
      if (!commands.isVisible(cmd.id) || !commands.isEnabled(cmd.id)) {
        continue
      }
      const title = commands.getTitle(cmd.id)
      const transfersFocus =
        FOCUS_TRANSFER_COMMANDS.has(cmd.id) || (cmd.id === 'collection.quickAdd' && library.targetCollectionId() === 0)
      items.push({
        key: `cmd:${cmd.id}`,
        section: 'Commands',
        categoryLabel: CATEGORY_LABELS[cmd.category],
        title,
        keywords: cmd.keywords,
        shortcut: cmd.shortcut?.display,
        tone: cmd.tone,
        active: commands.isActive(cmd.id),
        transfersFocus,
        icon: () => commandIcon(cmd.id, isDark),
        run: () => {
          commands.execute(cmd.id)
        },
        titleRanges: [],
        score: 1,
      })
    }

    // Inactive Libraries
    for (const lib of library.registeredLibraries()) {
      if (lib.active) {
        continue
      }
      items.push({
        key: `lib:${lib.uuid}`,
        section: 'Libraries',
        categoryLabel: 'Library',
        title: `Switch to “${lib.name}”`,
        subtitle: middleTruncate(lib.dir, 36),
        keywords: ['library', 'switch', 'catalog', lib.name],
        icon: () => <BookOpen size={14} />,
        run: () => library.switchLibrary(lib.dir),
        titleRanges: [],
        score: 1,
      })
    }

    return items
  })

  const filteredItems = createMemo<PaletteItem[]>(() => {
    const q = query().trim()
    const base = allItems()
    if (!q) {
      return base
    }
    const matched: PaletteItem[] = []
    for (const item of base) {
      const hit = scoreCommandItem(q, {
        title: item.title,
        subtitle: item.subtitle,
        keywords: item.keywords,
        categoryLabel: item.categoryLabel,
      })
      if (!hit) {
        continue
      }
      matched.push({
        ...item,
        titleRanges: hit.titleRanges,
        score: hit.score,
      })
    }
    matched.sort((a, b) => b.score - a.score)
    return matched
  })

  const showSectionHeaders = createMemo(() => query().trim().length === 0)

  createEffect(
    () => filteredItems().length,
    (count) => {
      if (count <= 0) {
        setHighlightIndex(0)
      } else {
        setHighlightIndex((idx) => (idx >= count ? 0 : idx))
      }
    },
  )

  const scrollHighlightedIntoView = (idx: number) => {
    const item = filteredItems()[idx]
    if (!item || !listEl) {
      return
    }
    const el = rowRefs.get(item.key)
    el?.scrollIntoView({ block: 'nearest' })
  }

  const executeItem = (item: PaletteItem) => {
    if (item.transfersFocus) {
      skipNextCloseAutoFocus = true
    }
    workspace.setCommandPaletteOpen(false)
    item.run()
  }

  const handleInputKeyDown = (e: KeyboardEvent & { currentTarget: HTMLInputElement }) => {
    if (e.isComposing || e.keyCode === 229) {
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyK') {
      e.preventDefault()
      e.stopPropagation()
      workspace.setCommandPaletteOpen(false)
      return
    }
    const list = filteredItems()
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
      const item = list[highlightIndex()]
      if (item) {
        executeItem(item)
      }
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      workspace.setCommandPaletteOpen(false)
    }
  }

  return (
    <CommandDialog
      open={workspace.commandPaletteOpen()}
      ariaLabel="Command Palette"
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
        if (e.isComposing || e.keyCode === 229) {
          e.preventDefault()
        }
      }}
    >
      <div
        onPointerMove={() => {
          if (!pointerMoved()) {
            setPointerMoved(true)
          }
        }}
      >
        <div class={inputBarClass}>
          <Search size={15} class={css({ color: 'fg.muted', flexShrink: 0 })} aria-hidden="true" />
          <input
            ref={(el) => {
              inputEl = el
            }}
            type="text"
            value={query()}
            placeholder="Type a command or jump to collection, folder, tag…"
            aria-label="Command palette search"
            onInput={(e) => {
              setQuery(e.currentTarget.value)
              setHighlightIndex(0)
            }}
            onKeyDown={handleInputKeyDown}
            class={inputFieldClass}
          />
          <kbd class={kbdClass} aria-hidden="true">
            Esc
          </kbd>
        </div>

        <div
          ref={(el) => {
            listEl = el
          }}
          role="listbox"
          aria-label="Command results"
          class={listWrapClass}
        >
          <Show
            when={filteredItems().length > 0}
            fallback={<p class={emptyStateClass}>No matching commands or views.</p>}
          >
            <For each={filteredItems()} keyed={(item) => item.key}>
              {(item, idx) => {
                const showHeader = createMemo(() => {
                  if (!showSectionHeaders()) {
                    return false
                  }
                  const curIdx = idx()
                  if (curIdx === 0) {
                    return true
                  }
                  const prev = filteredItems()[curIdx - 1]
                  return prev ? prev.section !== item().section : false
                })
                const highlighted = () => highlightIndex() === idx()
                const segments = createMemo(() => splitHighlightSegments(item().title, item().titleRanges))

                return (
                  <>
                    <Show when={showHeader()}>
                      <div class={sectionLabelClass}>{item().section}</div>
                    </Show>
                    <button
                      ref={(el) => {
                        const key = untrack(item).key
                        rowRefs.set(key, el)
                        return () => {
                          if (rowRefs.get(key) === el) {
                            rowRefs.delete(key)
                          }
                        }
                      }}
                      type="button"
                      role="option"
                      aria-selected={highlighted() ? 'true' : 'false'}
                      data-highlighted={highlighted() ? 'true' : 'false'}
                      data-tone={item().tone ?? 'default'}
                      class={rowBtnClass}
                      onPointerEnter={() => {
                        if (pointerMoved()) {
                          setHighlightIndex(idx())
                        }
                      }}
                      onClick={() => executeItem(item())}
                    >
                      <span class={rowLeftClass}>
                        <span class={iconBoxClass}>{item().icon()}</span>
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
                          <Show when={item().subtitle}>{(sub) => <span class={rowSubtitleClass}>{sub()}</span>}</Show>
                        </span>
                      </span>

                      <span class={rowRightClass}>
                        <Show when={item().badgeText}>
                          {(text) => <Badge tone={item().badgeTone ?? 'neutral'}>{text()}</Badge>}
                        </Show>
                        <Show when={item().active}>
                          <Badge tone="neutral">Active</Badge>
                        </Show>
                        <Show when={item().shortcut}>{(sc) => <kbd class={kbdClass}>{sc()}</kbd>}</Show>
                      </span>
                    </button>
                  </>
                )
              }}
            </For>
          </Show>
        </div>

        <div class={footerClass}>
          <span>↑↓ Navigate · ↵ Run · Esc Close</span>
          <Show when={library.targetCollection()}>
            {(target) => (
              <span class={css({ display: 'inline-flex', alignItems: 'center', gap: '1.5', minW: '0' })}>
                <Badge tone="accent">B</Badge>
                <span class={css({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' })}>
                  {target().title}
                </span>
              </span>
            )}
          </Show>
        </div>
      </div>
    </CommandDialog>
  )
}
