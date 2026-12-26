import { createMemo, Show } from 'solid-js'
import { css } from 'styled-system/css'
import {
  formatAssetStatusLabel,
  formatFormatLabel,
  formatPickStatusLabel,
  type AssetStatusFilter,
  type PickStatusValue,
} from '@/lib/filter'
import { middleTruncate } from '@/lib/text'
import { useAppLocale, useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import { Button } from '@/ui'
import { FacetChipPopover, type FacetOption } from './facet-chip-popover'

const barClass = css({
  w: 'full',
  h: 'filterbar',
  px: '3',
  bg: 'bg.chrome',
  backdropFilter: 'auto',
  backdropBlur: 'chrome',
  backdropSaturate: '140%',
  borderTop: 'hairline',
  borderBottomWidth: 'hairline',
  borderBottomStyle: 'solid',
  borderBottomColor: 'transparent',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  pointerEvents: 'auto',
  userSelect: 'none',
  opacity: 1,
  transitionProperty: 'opacity, border-color, background-color',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  "&[data-scrolled='true']": {
    borderBottomColor: 'border.hairline',
  },
  _reducedTransparency: {
    bg: 'bg.surface',
    backdropBlur: 'none',
  },
  _starting: {
    opacity: 0,
  },
  _motionReduce: {
    transitionDuration: 'instant',
  },
})

const chipsRowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  minW: '0',
  flex: '1',
  overflowX: 'auto',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': {
    display: 'none',
  },
})

const PICK_OPTIONS: ReadonlyArray<{ value: PickStatusValue; tone: 'pick' | 'muted' | 'reject' }> = [
  { value: 'pick', tone: 'pick' },
  { value: 'none', tone: 'muted' },
  { value: 'reject', tone: 'reject' },
]

export function FilterBar() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const locale = useAppLocale()
  const m = useMessages()

  const isScrolled = createMemo(() => library.assets().length > 0 && workspace.gridScrolled())

  // Folder facet
  const folderOptions = createMemo<FacetOption[]>(() => {
    const roots = library.activeRoots()
    return [
      {
        value: '0',
        label: m().filter.allFolders,
        count: library.totalOnline() + library.totalMissing(),
      },
      ...roots.map((r) => ({
        value: String(r.id),
        label: middleTruncate(r.label || r.absPath, 20),
        count: r.onlineCount + r.missingCount,
      })),
    ]
  })

  const folderLabel = createMemo(() => {
    const rid = library.filter().rootId
    if (rid <= 0) {
      return m().filter.folder
    }
    const found = library.activeRoots().find((r) => r.id === rid)
    return found ? middleTruncate(found.label || found.absPath, 16) : m().filter.folder
  })

  // Format facet
  const formatOptions = createMemo<FacetOption[]>(() => {
    const facets = library.formatFacets()
    const seen = new Set(facets.map((f) => f.format.toLowerCase()))
    const out: FacetOption[] = facets.map((f) => ({
      value: f.format.toLowerCase(),
      label: formatFormatLabel(f.format),
      count: f.count,
    }))
    for (const sel of library.filter().formats) {
      if (!seen.has(sel)) {
        out.push({ value: sel, label: formatFormatLabel(sel), count: 0 })
      }
    }
    return out
  })

  const formatLabel = createMemo(() => {
    const selected = library.filter().formats
    if (selected.length === 0) {
      return m().filter.format
    }
    if (selected.length === 1) {
      return formatFormatLabel(selected[0])
    }
    if (selected.length === 2) {
      return `${formatFormatLabel(selected[0])} / ${formatFormatLabel(selected[1])}`
    }
    return `${formatFormatLabel(selected[0])} +${selected.length - 1}`
  })

  // Rating facet
  const ratingOptions = createMemo<readonly FacetOption[]>(() => [
    { value: '0', label: m().filter.anyRating },
    { value: '1', label: '≥ 1★', swatchTone: 'warn' },
    { value: '2', label: '≥ 2★', swatchTone: 'warn' },
    { value: '3', label: '≥ 3★', swatchTone: 'warn' },
    { value: '4', label: '≥ 4★', swatchTone: 'warn' },
    { value: '5', label: '5★', swatchTone: 'warn' },
  ])

  const ratingLabel = createMemo(() => {
    const r = library.filter().minRating
    if (r <= 0) {
      return m().filter.rating
    }
    return r === 5 ? '5★' : `≥ ${r}★`
  })

  // Pick status facet
  const statusOptions = createMemo<readonly FacetOption[]>(() =>
    PICK_OPTIONS.map((opt) => ({
      value: opt.value,
      label: formatPickStatusLabel(opt.value, locale()),
      swatchTone: opt.tone,
    })),
  )

  const statusLabel = createMemo(() => {
    const selected = library.filter().pickStatuses
    const loc = locale()
    if (selected.length === 0) {
      return m().filter.status
    }
    if (selected.length === 1) {
      return formatPickStatusLabel(selected[0], loc)
    }
    if (selected.length === 2) {
      return `${formatPickStatusLabel(selected[0], loc)} / ${formatPickStatusLabel(selected[1], loc)}`
    }
    return m().filter.allStatuses
  })

  // File availability facet (Online / Missing)
  const fileStatusOptions = createMemo<FacetOption[]>(() => [
    {
      value: '',
      label: m().filter.allFiles,
      count: library.totalOnline() + library.totalMissing(),
    },
    {
      value: 'online',
      label: m().filter.online,
      count: library.totalOnline(),
    },
    {
      value: 'missing',
      label: m().filter.missing,
      count: library.totalMissing(),
      swatchTone: 'warn',
    },
  ])

  const fileStatusLabel = createMemo(() => {
    const s = library.filter().status
    return s ? formatAssetStatusLabel(s, locale()) : m().filter.file
  })

  // Tag facet
  const tagOptions = createMemo<FacetOption[]>(() =>
    library.tags().map((t) => ({
      value: String(t.id),
      label: t.name,
      count: t.assetCount,
    })),
  )

  const tagLabel = createMemo(() => {
    const ids = library.filter().tagIds
    if (ids.length === 0) {
      return m().filter.tag
    }
    const first = library.tags().find((t) => t.id === ids[0])
    const firstName = first ? first.name : m().filter.tag
    return ids.length === 1 ? firstName : `${firstName} +${ids.length - 1}`
  })

  // Year facet
  const yearOptions = createMemo<FacetOption[]>(() => {
    const facets = library.yearFacets()
    const seen = new Set(facets.map((y) => y.year))
    const out: FacetOption[] = [{ value: '0', label: m().filter.anyYear }]
    for (const y of facets) {
      out.push({ value: String(y.year), label: String(y.year), count: y.count })
    }
    const activeYear = library.filter().captureYear
    if (activeYear > 0 && !seen.has(activeYear)) {
      out.push({ value: String(activeYear), label: String(activeYear), count: 0 })
    }
    return out
  })

  const yearLabel = createMemo(() => {
    const y = library.filter().captureYear
    return y > 0 ? String(y) : m().filter.year
  })

  return (
    <div
      role="region"
      aria-label={m().filter.regionAria}
      data-filter-bar="true"
      data-scrolled={isScrolled() ? 'true' : 'false'}
      data-theme-surface="true"
      class={barClass}
    >
      <div class={chipsRowClass}>
        <Show when={library.baseScope().kind !== 'root'}>
          <FacetChipPopover
            label={folderLabel()}
            ariaLabel={m().filter.filterByFolder}
            active={library.filter().rootId > 0}
            options={folderOptions()}
            selectedValues={[String(library.filter().rootId)]}
            clearLabel={m().filter.resetFolder}
            onToggle={(val) => library.setFilterRootId(Number(val))}
            onClear={() => library.setFilterRootId(0)}
          />
        </Show>

        <FacetChipPopover
          label={formatLabel()}
          ariaLabel={m().filter.filterByFormat}
          active={library.filter().formats.length > 0}
          multiple
          options={formatOptions()}
          selectedValues={library.filter().formats}
          emptyLabel={m().filter.noFormats}
          clearLabel={m().filter.clearFormat}
          onToggle={(val) => library.toggleFilterFormat(val)}
          onClear={() => library.clearFilterFormats()}
        />

        <FacetChipPopover
          label={ratingLabel()}
          ariaLabel={m().filter.filterByRating}
          active={library.filter().minRating > 0}
          options={ratingOptions()}
          selectedValues={[String(library.filter().minRating)]}
          clearLabel={m().filter.clearRating}
          onToggle={(val) => library.setFilterMinRating(Number(val))}
          onClear={() => library.setFilterMinRating(0)}
        />

        <FacetChipPopover
          label={statusLabel()}
          ariaLabel={m().filter.filterByPickStatus}
          active={library.filter().pickStatuses.length > 0}
          multiple
          options={statusOptions()}
          selectedValues={library.filter().pickStatuses}
          clearLabel={m().filter.clearStatus}
          onToggle={(val) => library.toggleFilterPickStatus(val as PickStatusValue)}
          onClear={() => library.clearFilterPickStatuses()}
        />

        <FacetChipPopover
          label={fileStatusLabel()}
          ariaLabel={m().filter.filterByFileStatus}
          active={library.filter().status !== ''}
          options={fileStatusOptions()}
          selectedValues={[library.filter().status]}
          clearLabel={m().filter.clearFileStatus}
          onToggle={(val) => library.setFilterAssetStatus(val as AssetStatusFilter)}
          onClear={() => library.setFilterAssetStatus('')}
        />

        <Show when={library.baseScope().kind !== 'tag'}>
          <FacetChipPopover
            label={tagLabel()}
            ariaLabel={m().filter.filterByTags}
            active={library.filter().tagIds.length > 0}
            multiple
            searchable={library.tags().length > 6}
            searchPlaceholder={m().filter.searchTagsPlaceholder}
            options={tagOptions()}
            selectedValues={library.filter().tagIds.map(String)}
            emptyLabel={m().filter.noTags}
            clearLabel={m().filter.clearTags}
            onToggle={(val) => library.toggleFilterTagId(Number(val))}
            onClear={() => library.clearFilterTags()}
          />
        </Show>

        <FacetChipPopover
          label={yearLabel()}
          ariaLabel={m().filter.filterByYear}
          active={library.filter().captureYear > 0}
          options={yearOptions()}
          selectedValues={[String(library.filter().captureYear)]}
          clearLabel={m().filter.clearYear}
          onToggle={(val) => library.setFilterCaptureYear(Number(val))}
          onClear={() => library.setFilterCaptureYear(0)}
        />
      </div>

      <Show when={library.hasActiveFilters()}>
        <Button variant="ghost" size="sm" onClick={() => library.clearFilters()}>
          {m().common.clear}
        </Button>
      </Show>
    </div>
  )
}
