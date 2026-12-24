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
import { useLibraryStore, useWorkspaceStore } from '@/stores'
import { Button } from '@/ui'
import { FacetChipPopover, type FacetOption } from './FacetChipPopover'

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

  const isScrolled = createMemo(() => library.assets().length > 0 && workspace.gridScrolled())

  const baseRootId = createMemo(() => {
    const scope = library.baseScope()
    return scope.kind === 'root' ? scope.rootId : 0
  })

  const baseTagIds = createMemo(() => {
    const scope = library.baseScope()
    return scope.kind === 'tag' ? [scope.tagId] : []
  })

  // Folder facet
  const folderOptions = createMemo<FacetOption[]>(() => {
    const roots = library.activeRoots()
    return [
      {
        value: '0',
        label: 'All Folders',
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
      return 'Folder'
    }
    const found = library.activeRoots().find((r) => r.id === rid)
    return found ? middleTruncate(found.label || found.absPath, 16) : 'Folder'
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
      return 'Format'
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
  const ratingOptions: readonly FacetOption[] = [
    { value: '0', label: 'Any Rating' },
    { value: '1', label: '≥ 1★', swatchTone: 'warn' },
    { value: '2', label: '≥ 2★', swatchTone: 'warn' },
    { value: '3', label: '≥ 3★', swatchTone: 'warn' },
    { value: '4', label: '≥ 4★', swatchTone: 'warn' },
    { value: '5', label: '5★', swatchTone: 'warn' },
  ]

  const ratingLabel = createMemo(() => {
    const r = library.filter().minRating
    if (r <= 0) {
      return 'Rating'
    }
    return r === 5 ? '5★' : `≥ ${r}★`
  })

  // Pick status facet
  const statusOptions: readonly FacetOption[] = PICK_OPTIONS.map((opt) => ({
    value: opt.value,
    label: formatPickStatusLabel(opt.value),
    swatchTone: opt.tone,
  }))

  const statusLabel = createMemo(() => {
    const selected = library.filter().pickStatuses
    if (selected.length === 0) {
      return 'Status'
    }
    if (selected.length === 1) {
      return formatPickStatusLabel(selected[0])
    }
    if (selected.length === 2) {
      return `${formatPickStatusLabel(selected[0])} / ${formatPickStatusLabel(selected[1])}`
    }
    return 'All Statuses'
  })

  // File availability facet (Online / Missing)
  const fileStatusOptions = createMemo<FacetOption[]>(() => [
    {
      value: '',
      label: 'All Files',
      count: library.totalOnline() + library.totalMissing(),
    },
    {
      value: 'online',
      label: 'Online',
      count: library.totalOnline(),
    },
    {
      value: 'missing',
      label: 'Missing',
      count: library.totalMissing(),
      swatchTone: 'warn',
    },
  ])

  const fileStatusLabel = createMemo(() => {
    const s = library.filter().status
    return s ? formatAssetStatusLabel(s) : 'File'
  })

  // Tag facet
  const tagOptions = createMemo<FacetOption[]>(() =>
    library.tags().map((t) => ({
      value: String(t.id),
      label: t.name,
      count: t.assetCount,
    })),
  )

  const tagActive = createMemo(() => {
    const cur = library.filter().tagIds
    const base = baseTagIds()
    return cur.length !== base.length || cur.some((id, idx) => base[idx] !== id)
  })

  const tagLabel = createMemo(() => {
    const ids = library.filter().tagIds
    if (ids.length === 0) {
      return 'Tag'
    }
    const first = library.tags().find((t) => t.id === ids[0])
    const firstName = first ? first.name : 'Tag'
    return ids.length === 1 ? firstName : `${firstName} +${ids.length - 1}`
  })

  // Year facet
  const yearOptions = createMemo<FacetOption[]>(() => {
    const facets = library.yearFacets()
    const seen = new Set(facets.map((y) => y.year))
    const out: FacetOption[] = [{ value: '0', label: 'Any Year' }]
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
    return y > 0 ? String(y) : 'Year'
  })

  return (
    <div
      role="region"
      aria-label="Photo Filters"
      data-filter-bar="true"
      data-scrolled={isScrolled() ? 'true' : 'false'}
      data-theme-surface="true"
      class={barClass}
    >
      <div class={chipsRowClass}>
        <FacetChipPopover
          label={folderLabel()}
          ariaLabel="Filter by folder"
          active={library.filter().rootId !== baseRootId()}
          options={folderOptions()}
          selectedValues={[String(library.filter().rootId)]}
          clearLabel="Reset folder"
          onToggle={(val) => library.setFilterRootId(Number(val))}
          onClear={() => library.setFilterRootId(baseRootId())}
        />

        <FacetChipPopover
          label={formatLabel()}
          ariaLabel="Filter by format"
          active={library.filter().formats.length > 0}
          multiple
          options={formatOptions()}
          selectedValues={library.filter().formats}
          emptyLabel="No formats indexed yet."
          clearLabel="Clear format"
          onToggle={(val) => library.toggleFilterFormat(val)}
          onClear={() => library.clearFilterFormats()}
        />

        <FacetChipPopover
          label={ratingLabel()}
          ariaLabel="Filter by rating"
          active={library.filter().minRating > 0}
          options={ratingOptions}
          selectedValues={[String(library.filter().minRating)]}
          clearLabel="Clear rating"
          onToggle={(val) => library.setFilterMinRating(Number(val))}
          onClear={() => library.setFilterMinRating(0)}
        />

        <FacetChipPopover
          label={statusLabel()}
          ariaLabel="Filter by pick status"
          active={library.filter().pickStatuses.length > 0}
          multiple
          options={statusOptions}
          selectedValues={library.filter().pickStatuses}
          clearLabel="Clear status"
          onToggle={(val) => library.toggleFilterPickStatus(val as PickStatusValue)}
          onClear={() => library.clearFilterPickStatuses()}
        />

        <FacetChipPopover
          label={fileStatusLabel()}
          ariaLabel="Filter by file status"
          active={library.filter().status !== ''}
          options={fileStatusOptions()}
          selectedValues={[library.filter().status]}
          clearLabel="Clear file status"
          onToggle={(val) => library.setFilterAssetStatus(val as AssetStatusFilter)}
          onClear={() => library.setFilterAssetStatus('')}
        />

        <FacetChipPopover
          label={tagLabel()}
          ariaLabel="Filter by tags"
          active={tagActive()}
          multiple
          searchable={library.tags().length > 6}
          searchPlaceholder="Filter tags…"
          options={tagOptions()}
          selectedValues={library.filter().tagIds.map(String)}
          emptyLabel="No tags yet."
          clearLabel="Clear tags"
          onToggle={(val) => library.toggleFilterTagId(Number(val))}
          onClear={() => library.clearFilterTags()}
        />

        <FacetChipPopover
          label={yearLabel()}
          ariaLabel="Filter by capture year"
          active={library.filter().captureYear > 0}
          options={yearOptions()}
          selectedValues={[String(library.filter().captureYear)]}
          clearLabel="Clear year"
          onToggle={(val) => library.setFilterCaptureYear(Number(val))}
          onClear={() => library.setFilterCaptureYear(0)}
        />
      </div>

      <Show when={library.hasActiveFilters()}>
        <Button variant="ghost" size="sm" onClick={() => library.clearFilters()}>
          Clear
        </Button>
      </Show>
    </div>
  )
}
