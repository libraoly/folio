import { createAppHotkeyList, createFormatForDisplay } from '@tanstack/solid-hotkeys'
import { Search, X } from '@lucide/solid'
import { createMemo, For, Show } from 'solid-js'
import { css, cx } from 'styled-system/css'
import { scoreCommandItem } from '@/lib/command-search'
import { enMessages } from '@/lib/i18n'
import { useMessages } from '@/stores'
import { Kbd } from '@/ui'
import { SHORTCUT_GROUP_ORDER, type FolioHotkeyId, type ShortcutGroupName } from './app-hotkeys'
import { ShortcutKbd } from './shortcut-kbd'

interface ShortcutEntry {
  id: string
  group: ShortcutGroupName
  title: string
  description?: string
  aliases: string[]
  hotkeyId?: FolioHotkeyId
  label?: string
  parts?: string[]
  altParts?: string[]
  searchShortcut: string
}

interface ShortcutSection {
  group: ShortcutGroupName
  label: string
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
  'grid.home',
  'grid.end',
  'grid.pageUp',
  'grid.pageDown',
  'grid.extendHome',
  'grid.extendEnd',
  'grid.extendPageUp',
  'grid.extendPageDown',
  'collection.nudgeLeft',
  'collection.nudgeRight',
  'lightbox.prev',
  'lightbox.next',
])

const rootClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  minW: '0',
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

const doubleGridClass = css({
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: '4',
  alignItems: 'start',
  _compactSidebar: {
    gridTemplateColumns: '1fr',
  },
})

const singleListClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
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
  textStyle: 'meta',
  fontWeight: 'medium',
  color: 'fg.muted',
  pb: '1',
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

export interface ShortcutReferenceListProps {
  query: string
  onQueryChange: (next: string) => void
  onInputRef?: (el: HTMLInputElement) => void
  onEscapeEmpty?: () => void
  layout?: 'single' | 'double'
  listClass?: string
}

export function ShortcutReferenceList(props: ShortcutReferenceListProps) {
  const m = useMessages()
  let inputEl: HTMLInputElement | undefined
  const list = createAppHotkeyList()
  const formatForDisplay = createFormatForDisplay()
  const layout = () => props.layout ?? 'double'

  const sections = createMemo<ShortcutSection[]>(() => {
    const sm = m().shortcuts
    const localizedEntries = sm.entries as Record<string, { name: string; description: string } | undefined>
    const enEntries = enMessages.shortcuts.entries as Record<string, { name: string; description: string } | undefined>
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

      const loc = localizedEntries[id]
      const en = enEntries[id]
      const fallbackTitle = meta?.name ?? id
      const fallbackDesc = meta?.description
      const title = loc?.name ?? fallbackTitle
      const description = loc?.description !== undefined ? loc.description || undefined : fallbackDesc

      pushEntry({
        id,
        group,
        title,
        description,
        aliases: [en?.name ?? fallbackTitle, en?.description ?? fallbackDesc ?? ''].filter(Boolean),
        hotkeyId: id as FolioHotkeyId,
        altParts,
        searchShortcut: `${searchShortcut}${extraSearch}`,
      })
    }

    const shiftArrowParts = formatForDisplay('Shift+ArrowLeft', { parts: true })
    const shiftSymbol = shiftArrowParts.length > 1 ? shiftArrowParts[0] : 'Shift'
    const altArrowParts = formatForDisplay('Alt+ArrowLeft', { parts: true })
    const altSymbol = altArrowParts.length > 1 ? altArrowParts[0] : 'Alt'

    const pushSynthetic = (
      id: string,
      group: ShortcutGroupName,
      extra: Pick<ShortcutEntry, 'parts' | 'label' | 'searchShortcut'>,
    ) => {
      const loc = localizedEntries[id]
      const en = enEntries[id]
      pushEntry({
        id,
        group,
        title: loc?.name ?? en?.name ?? id,
        description: loc?.description ?? en?.description,
        aliases: [en?.name ?? '', en?.description ?? ''].filter(Boolean),
        ...extra,
      })
    }

    pushSynthetic('group:grid.move', 'Selection & Grid', {
      parts: ['↑', '↓', '←', '→'],
      searchShortcut: 'arrow up down left right',
    })
    pushSynthetic('group:grid.extend', 'Selection & Grid', {
      parts: [shiftSymbol, '↑', '↓', '←', '→'],
      searchShortcut: `${shiftSymbol} shift arrow`,
    })
    pushSynthetic('group:grid.jump', 'Selection & Grid', {
      parts: ['Home', 'End', 'PgUp', 'PgDn'],
      searchShortcut: 'home end pageup pagedown',
    })
    pushSynthetic('group:collection.nudge', 'Selection & Grid', {
      parts: [altSymbol, '←', '→'],
      searchShortcut: `${altSymbol} alt option arrow`,
    })
    pushSynthetic('group:triage.rate', 'Curation & Triage', {
      label: '0–5',
      searchShortcut: '0 1 2 3 4 5 rate star',
    })
    pushSynthetic('group:lightbox.nav', 'Lightbox', {
      parts: ['←', '→'],
      searchShortcut: 'arrow left right',
    })
    pushSynthetic('group:optical.peek', 'Lightbox', {
      parts: ['L', 'Space'],
      searchShortcut: 'l loupe peek alt option space hold',
    })

    const q = props.query.trim()
    const out: ShortcutSection[] = []
    for (const group of SHORTCUT_GROUP_ORDER) {
      const items = byGroup.get(group) ?? []
      const label = sm.groups[group] ?? group
      const filtered = q
        ? items.filter((entry) =>
            Boolean(
              scoreCommandItem(q, {
                title: entry.title,
                subtitle: entry.description,
                keywords: [label, group, entry.searchShortcut, ...entry.aliases],
              }),
            ),
          )
        : items
      if (filtered.length > 0) {
        out.push({ group, label, items: filtered })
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
      <h3 class={sectionTitleClass}>{section.label}</h3>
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
                    <span class={altSepClass}>{m().common.kbdOr}</span>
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
    <div class={rootClass}>
      <div class={searchWrapClass}>
        <Search size={14} class={css({ color: 'fg.muted', flexShrink: 0 })} aria-hidden="true" />
        <input
          ref={(el) => {
            inputEl = el
            props.onInputRef?.(el)
          }}
          type="text"
          value={props.query}
          placeholder={m().shortcuts.searchPlaceholder}
          aria-label={m().shortcuts.searchAria}
          onInput={(e) => props.onQueryChange(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.isComposing || e.keyCode === 229) {
              return
            }
            if (e.key === 'Escape') {
              if (props.query.length > 0) {
                e.preventDefault()
                e.stopPropagation()
                props.onQueryChange('')
              } else if (props.onEscapeEmpty) {
                e.preventDefault()
                e.stopPropagation()
                props.onEscapeEmpty()
              }
            }
          }}
          class={searchInputClass}
        />
        <Show when={props.query.length > 0}>
          <button
            type="button"
            aria-label={m().shortcuts.clearFilterAria}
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

      <div class={cx(layout() === 'double' ? doubleGridClass : singleListClass, props.listClass)}>
        <Show when={sections().length > 0} fallback={<p class={emptyClass}>{m().shortcuts.empty}</p>}>
          <Show
            when={layout() === 'double'}
            fallback={<For each={sections()}>{(section) => renderSection(section)}</For>}
          >
            <div class={columnClass}>
              <For each={columns()[0]}>{(section) => renderSection(section)}</For>
            </div>
            <Show when={columns()[1].length > 0}>
              <div class={columnClass}>
                <For each={columns()[1]}>{(section) => renderSection(section)}</For>
              </div>
            </Show>
          </Show>
        </Show>
      </div>
    </div>
  )
}
