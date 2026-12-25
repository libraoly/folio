import { createAppHotkeyList, createFormatForDisplay, createHotkey, useAppHotkeys } from '@tanstack/solid-hotkeys'
import { Search, X } from '@lucide/solid'
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { scoreCommandItem } from '@/lib/commandSearch'
import { useWorkspaceStore } from '@/stores'
import { Dialog, Kbd } from '@/ui'
import { folioAppHotkeys, SHORTCUT_GROUP_ORDER, type FolioHotkeyId, type ShortcutGroupName } from './appHotkeys'
import { ShortcutKbd } from './ShortcutKbd'

interface ShortcutEntry {
  id: string
  group: ShortcutGroupName
  title: string
  description?: string
  hotkeyId?: FolioHotkeyId
  label?: string
  parts?: string[]
  altParts?: string[]
  searchShortcut: string
}

interface ShortcutSection {
  group: ShortcutGroupName
  items: ShortcutEntry[]
}

const LEFT_DEFAULT_GROUPS = new Set<ShortcutGroupName>([
  'General',
  'View & Layout',
  'Search & Filter',
  'Selection & Grid',
])

const COLLAPSED_IDS = new Set<string>([
  'triage.rate.0',
  'triage.rate.1',
  'triage.rate.2',
  'triage.rate.3',
  'triage.rate.4',
  'triage.rate.5',
  'grid.moveLeft',
  'grid.moveRight',
  'grid.moveUp',
  'grid.moveDown',
  'grid.extendLeft',
  'grid.extendRight',
  'grid.extendUp',
  'grid.extendDown',
  'collection.nudgeLeft',
  'collection.nudgeRight',
  'lightbox.prev',
  'lightbox.next',
])

const dialogContentClass = css({
  maxW: 'shortcutsModalW',
  gap: '3',
})

const searchWrapClass = css({
  h: 'control',
  px: '2.5',
  bg: 'bg.surface',
  border: 'hairline',
  borderRadius: 'control',
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  _focusWithin: {
    borderColor: 'accent.default',
  },
})

const searchInputClass = css({
  flex: '1',
  minW: '0',
  bg: 'transparent',
  border: 'none',
  outline: 'none',
  color: 'fg.default',
  textStyle: 'meta',
  _placeholder: {
    color: 'fg.muted',
  },
})

const clearBtnClass = css({
  w: 'swatch',
  h: 'swatch',
  mr: '-1',
  borderRadius: 'control',
  border: 'none',
  bg: 'transparent',
  color: 'fg.muted',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  _hover: {
    color: 'fg.default',
    bg: 'bg.fill',
  },
})

const scrollAreaClass = css({
  maxH: 'shortcutsModalMaxH',
  overflowY: 'auto',
  pr: '1',
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '4',
  alignItems: 'start',
  _compactSidebar: {
    gridTemplateColumns: '1fr',
  },
})

const columnClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  minW: '0',
})

const sectionClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1.5',
})

const sectionTitleClass = css({
  textStyle: 'badge',
  letterSpacing: 'kicker',
  textTransform: 'uppercase',
  color: 'fg.muted',
  pb: '1',
  borderBottom: 'hairline',
})

const rowClass = css({
  minH: 'row',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '3',
  py: '0.5',
})

const rowLabelClass = css({
  textStyle: 'control',
  color: 'fg.default',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const keyComboGroupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1.5',
  flexShrink: 0,
})

const altSepClass = css({
  textStyle: 'meta',
  color: 'fg.muted',
  userSelect: 'none',
})

const emptyClass = css({
  gridColumn: '1 / -1',
  py: '6',
  textAlign: 'center',
  textStyle: 'meta',
  color: 'fg.muted',
})

interface ShortcutsDialogBodyProps {
  open: boolean
  query: string
  onQueryChange: (next: string) => void
  onInputRef: (el: HTMLInputElement) => void
  onClose: () => void
  onOpenCommandPalette: () => void
}

function ShortcutsDialogBody(props: ShortcutsDialogBodyProps) {
  let inputEl: HTMLInputElement | undefined
  const appHotkeys = useAppHotkeys()
  const list = createAppHotkeyList()
  const formatForDisplay = createFormatForDisplay()

  createHotkey(
    () => appHotkeys()['help.shortcuts'] ?? folioAppHotkeys['help.shortcuts'],
    () => {
      props.onClose()
    },
    () => ({
      scope: 'shortcuts-help',
      enabled: props.open,
      ignoreInputs: props.query.length > 0 ? 'auto' : false,
    }),
  )

  createHotkey(
    () => appHotkeys()['command.palette'] ?? folioAppHotkeys['command.palette'],
    () => {
      props.onOpenCommandPalette()
    },
    () => ({
      scope: 'shortcuts-help',
      enabled: props.open,
    }),
  )

  const sections = createMemo<ShortcutSection[]>(() => {
    const byGroup = new Map<ShortcutGroupName, ShortcutEntry[]>()
    for (const g of SHORTCUT_GROUP_ORDER) {
      byGroup.set(g, [])
    }

    const pushEntry = (entry: ShortcutEntry) => {
      const bucket = byGroup.get(entry.group)
      if (bucket) {
        bucket.push(entry)
      }
    }

    for (const item of list()) {
      const id = item.appHotkey.id
      if (COLLAPSED_IDS.has(id)) {
        continue
      }
      const meta = item.appHotkey.meta
      const group = (meta?.group as ShortcutGroupName | undefined) ?? 'General'
      const binding = item.appHotkey.hotkey
      const searchShortcut = binding ? formatForDisplay(binding) : ''

      let altParts: string[] | undefined
      let extraSearch = ''
      if (id === 'help.shortcuts') {
        const parts = formatForDisplay('Mod+/', { parts: true })
        altParts = typeof parts === 'string' ? [parts] : parts.flat()
        extraSearch = ` ${formatForDisplay('Mod+/')} /`
      } else if (id === 'filter.focusSearch') {
        altParts = ['/']
        extraSearch = ' /'
      }

      pushEntry({
        id,
        group,
        title: meta?.name ?? id,
        description: meta?.description,
        hotkeyId: id as FolioHotkeyId,
        altParts,
        searchShortcut: `${searchShortcut}${extraSearch}`,
      })
    }

    const shiftArrowParts = formatForDisplay('Shift+ArrowLeft', { parts: true })
    const shiftSymbol = shiftArrowParts.length > 1 ? shiftArrowParts[0] : 'Shift'
    const altArrowParts = formatForDisplay('Alt+ArrowLeft', { parts: true })
    const altSymbol = altArrowParts.length > 1 ? altArrowParts[0] : 'Alt'

    pushEntry({
      id: 'group:grid.move',
      group: 'Selection & Grid',
      title: 'Move Selection',
      description: 'Navigate photo tiles with arrow keys',
      parts: ['↑', '↓', '←', '→'],
      searchShortcut: 'arrow up down left right',
    })
    pushEntry({
      id: 'group:grid.extend',
      group: 'Selection & Grid',
      title: 'Extend Selection',
      description: 'Extend multi-photo range with Shift + arrows',
      parts: [shiftSymbol, '↑', '↓', '←', '→'],
      searchShortcut: `${shiftSymbol} shift arrow`,
    })
    pushEntry({
      id: 'group:collection.nudge',
      group: 'Selection & Grid',
      title: 'Reorder in Collection',
      description: 'Nudge selected photo earlier or later',
      parts: [altSymbol, '←', '→'],
      searchShortcut: `${altSymbol} alt option arrow`,
    })
    pushEntry({
      id: 'group:triage.rate',
      group: 'Curation & Triage',
      title: 'Rate 0–5 Stars',
      description: 'Assign 1–5 star rating or 0 to clear',
      label: '0–5',
      searchShortcut: '0 1 2 3 4 5 rate star',
    })
    pushEntry({
      id: 'group:lightbox.nav',
      group: 'Lightbox',
      title: 'Previous / Next Photo',
      description: 'Step through photos inside Lightbox',
      parts: ['←', '→'],
      searchShortcut: 'arrow left right',
    })

    const q = props.query.trim()
    const out: ShortcutSection[] = []
    for (const group of SHORTCUT_GROUP_ORDER) {
      const items = byGroup.get(group) ?? []
      const filtered = q
        ? items.filter((entry) =>
            Boolean(
              scoreCommandItem(q, {
                title: entry.title,
                subtitle: entry.description,
                keywords: [group, entry.searchShortcut],
              }),
            ),
          )
        : items
      if (filtered.length > 0) {
        out.push({ group, items: filtered })
      }
    }
    return out
  })

  const columns = createMemo<[ShortcutSection[], ShortcutSection[]]>(() => {
    const all = sections()
    if (all.length === 0) {
      return [[], []]
    }
    if (props.query.trim() === '') {
      const left: ShortcutSection[] = []
      const right: ShortcutSection[] = []
      for (const section of all) {
        if (LEFT_DEFAULT_GROUPS.has(section.group)) {
          left.push(section)
        } else {
          right.push(section)
        }
      }
      return [left, right]
    }

    const left: ShortcutSection[] = []
    const right: ShortcutSection[] = []
    let leftWeight = 0
    let rightWeight = 0
    for (const section of all) {
      const weight = section.items.length + 1
      if (leftWeight <= rightWeight) {
        left.push(section)
        leftWeight += weight
      } else {
        right.push(section)
        rightWeight += weight
      }
    }
    return [left, right]
  })

  const renderSection = (section: ShortcutSection) => (
    <section class={sectionClass}>
      <h3 class={sectionTitleClass}>{section.group}</h3>
      <For each={section.items}>
        {(item) => (
          <div class={rowClass} title={item.description}>
            <span class={rowLabelClass}>{item.title}</span>
            <span class={keyComboGroupClass}>
              <Show when={item.hotkeyId} fallback={<Kbd parts={item.parts} label={item.label} />}>
                {(id) => <ShortcutKbd id={id()} />}
              </Show>
              <Show when={item.altParts}>
                {(alt) => (
                  <>
                    <span class={altSepClass}>or</span>
                    <Kbd parts={alt()} />
                  </>
                )}
              </Show>
            </span>
          </div>
        )}
      </For>
    </section>
  )

  return (
    <>
      <div class={searchWrapClass}>
        <Search size={14} class={css({ color: 'fg.muted', flexShrink: 0 })} aria-hidden="true" />
        <input
          ref={(el) => {
            inputEl = el
            props.onInputRef(el)
          }}
          type="text"
          value={props.query}
          placeholder="Search shortcuts…"
          aria-label="Search keyboard shortcuts"
          onInput={(e) => props.onQueryChange(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.isComposing || e.keyCode === 229) {
              return
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              if (props.query.length > 0) {
                props.onQueryChange('')
              } else {
                props.onClose()
              }
            }
          }}
          class={searchInputClass}
        />
        <Show when={props.query.length > 0}>
          <button
            type="button"
            aria-label="Clear shortcut filter"
            class={clearBtnClass}
            onClick={() => {
              props.onQueryChange('')
              inputEl?.focus()
            }}
          >
            <X size={12} />
          </button>
        </Show>
      </div>

      <div class={scrollAreaClass}>
        <Show when={sections().length > 0} fallback={<p class={emptyClass}>No matching shortcuts.</p>}>
          <div class={columnClass}>
            <For each={columns()[0]}>{(section) => renderSection(section)}</For>
          </div>
          <Show when={columns()[1].length > 0}>
            <div class={columnClass}>
              <For each={columns()[1]}>{(section) => renderSection(section)}</For>
            </div>
          </Show>
        </Show>
      </div>
    </>
  )
}

export function ShortcutsDialog() {
  const workspace = useWorkspaceStore()
  const [query, setQuery] = createSignal('')
  let inputEl: HTMLInputElement | undefined

  createEffect(
    () => workspace.shortcutsHelpOpen(),
    (isOpen) => {
      if (!isOpen) {
        setQuery('')
      }
    },
  )

  return (
    <Dialog
      open={workspace.shortcutsHelpOpen()}
      onOpenChange={workspace.setShortcutsHelpOpen}
      title="Keyboard Shortcuts"
      hotkeyScope="shortcuts-help"
      contentClass={dialogContentClass}
      onOpenAutoFocus={(e) => {
        e.preventDefault()
        inputEl?.focus()
      }}
      onEscapeKeyDown={(e) => {
        if (e.isComposing || e.keyCode === 229) {
          e.preventDefault()
          return
        }
        if (query().length > 0) {
          e.preventDefault()
          setQuery('')
          inputEl?.focus()
        }
      }}
    >
      <ShortcutsDialogBody
        open={workspace.shortcutsHelpOpen()}
        query={query()}
        onQueryChange={setQuery}
        onInputRef={(el) => {
          inputEl = el
        }}
        onClose={() => workspace.setShortcutsHelpOpen(false)}
        onOpenCommandPalette={() => {
          workspace.setShortcutsHelpOpen(false)
          workspace.openCommandPalette()
        }}
      />
    </Dialog>
  )
}
