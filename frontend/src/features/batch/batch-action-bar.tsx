import { Ban, Columns2, Flag, FolderSearch, Layers, Share, Tag, Trash2, X } from '@lucide/solid'
import { createMemo, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { CollectionPickerContent } from '@/features/collections'
import { ShortcutTooltip, useCommands, useHotkeyAria } from '@/features/commands'
import { TagPickerContent } from '@/features/tags'
import { useLibraryStore, useMessages, useWorkspaceStore } from '@/stores'
import { Button, Popover, PopoverContent, PopoverTrigger, StarRating } from '@/ui'

const barContainerClass = css({
  position: 'absolute',
  bottom: '3',
  left: '3',
  right: '3',
  display: 'flex',
  justifyContent: 'center',
  pointerEvents: 'none',
  zIndex: 'batch',
})

const barClass = css({
  pointerEvents: 'auto',
  h: 'batchbar',
  maxW: 'full',
  px: '2.5',
  bg: 'bg.float',
  border: 'floatTop',
  borderRadius: 'panel',
  boxShadow: 'float',
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  overflowX: 'auto',
  userSelect: 'none',
  opacity: 1,
  transitionProperty: 'opacity, transform',
  transitionDuration: 'popover',
  transitionTimingFunction: 'out',
  _starting: {
    opacity: 0,
    transform: 'translateY(8px) scale(0.97)',
  },
  _motionReduce: {
    transitionProperty: 'opacity',
    transitionDuration: 'instant',
    _starting: {
      opacity: 0,
      transform: 'none',
    },
  },
})

const countLabelClass = css({
  textStyle: 'mono',
  fontVariantNumeric: 'tabular-nums',
  color: 'fg.default',
  whiteSpace: 'nowrap',
  pl: '1',
})

const dividerClass = css({
  h: 'icon',
  borderLeft: 'hairline',
  flexShrink: 0,
})

const flagGroupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.5',
  p: '0.5',
  bg: 'bg.fill',
  borderRadius: 'control',
  border: 'hairline',
  flexShrink: 0,
})

const flagBtnClass = css({
  h: 'chip',
  px: '2',
  borderRadius: 'photo',
  border: 'none',
  bg: 'transparent',
  color: 'fg.secondary',
  textStyle: 'meta',
  fontWeight: 'medium',
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  transitionProperty: 'background-color, color, transform',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.raised',
    color: 'fg.default',
  },
  _active: {
    transform: 'scale(0.97)',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
    outlineOffset: '-0.5',
  },
  _motionReduce: {
    transitionProperty: 'background-color, color',
    _active: {
      transform: 'none',
    },
  },
  "&[data-tone='pick'][data-active='true']": {
    bg: 'bg.surface',
    color: 'status.pick',
    boxShadow: 'subtle',
  },
  "&[data-tone='reject'][data-active='true']": {
    bg: 'bg.surface',
    color: 'status.reject',
    boxShadow: 'subtle',
  },
})

export function BatchActionBar() {
  const library = useLibraryStore()
  const workspace = useWorkspaceStore()
  const commands = useCommands()
  const m = useMessages()
  const [tagsOpen, setTagsOpen] = createSignal(false)
  const [collectionsOpen, setCollectionsOpen] = createSignal(false)
  const clearAria = useHotkeyAria(() => 'selection.clear')
  const pickAria = useHotkeyAria(() => 'triage.pick')
  const rejectAria = useHotkeyAria(() => 'triage.reject')
  const unflagAria = useHotkeyAria(() => 'triage.unflag')
  const tagsAria = useHotkeyAria(() => 'tags.editSelection')
  const quickAddAria = useHotkeyAria(() => 'collection.quickAdd')
  const removeAria = useHotkeyAria(() => 'collection.removeSelected')
  const compareAria = useHotkeyAria(() => 'view.compare')
  const exportAria = useHotkeyAria(() => 'export.open')

  const selectedAssets = createMemo(() => {
    const ids = workspace.selectedAssetIds()
    if (ids.size <= 1) {
      return []
    }
    return library.assets().filter((a) => ids.has(a.id))
  })

  const selectedIds = createMemo(() => selectedAssets().map((a) => a.id))

  const ratingSummary = createMemo(() => {
    const items = selectedAssets()
    if (items.length === 0) {
      return { value: 0, mixed: false }
    }
    const first = items[0].rating
    for (let i = 1; i < items.length; i += 1) {
      if (items[i].rating !== first) {
        return { value: 0, mixed: true }
      }
    }
    return { value: first, mixed: false }
  })

  const pickSummary = createMemo<'pick' | 'reject' | 'none' | 'mixed'>(() => {
    const items = selectedAssets()
    if (items.length === 0) {
      return 'none'
    }
    const first = items[0].pickStatus
    for (let i = 1; i < items.length; i += 1) {
      if (items[i].pickStatus !== first) {
        return 'mixed'
      }
    }
    if (first === 'pick' || first === 'reject') {
      return first
    }
    return 'none'
  })

  const missingCount = createMemo(() => selectedAssets().filter((a) => a.status === 'missing').length)
  const onlineCount = createMemo(() => selectedAssets().filter((a) => a.status === 'online').length)
  const canCompare = createMemo(() => onlineCount() >= 2 && onlineCount() <= 4)

  return (
    <Show when={workspace.isMultiSelect() && !workspace.lightboxOpen() && selectedAssets().length > 1}>
      <div class={barContainerClass}>
        <div role="toolbar" aria-label={m().batch.toolbarAria} class={barClass}>
          <span class={countLabelClass}>{m().batch.selectedCount(selectedAssets().length)}</span>

          <ShortcutTooltip label={m().batch.clearSelection} hotkeyId="selection.clear">
            <Button
              variant="ghost"
              size="iconXs"
              aria-label={m().batch.clearSelection}
              aria-keyshortcuts={clearAria()}
              onClick={() => commands.execute('selection.clear', undefined, 'batchbar')}
            >
              <X size={13} />
            </Button>
          </ShortcutTooltip>

          <Show when={canCompare()}>
            <span aria-hidden="true" class={dividerClass} />
            <ShortcutTooltip label={m().batch.compareSelected} hotkeyId="view.compare">
              <Button
                variant="secondary"
                size="sm"
                aria-keyshortcuts={compareAria()}
                onClick={() => commands.execute('view.compare', undefined, 'batchbar')}
              >
                <Columns2 size={13} />
                <span>{m().batch.compare}</span>
              </Button>
            </ShortcutTooltip>
          </Show>

          <span aria-hidden="true" class={dividerClass} />

          <StarRating
            value={ratingSummary().value}
            mixed={ratingSummary().mixed}
            label={m().batch.batchRatingAria}
            onChange={(nextRating) => {
              commands.execute(`triage.rate.${nextRating}`, undefined, 'batchbar')
            }}
          />

          <div class={flagGroupClass} role="group" aria-label={m().batch.batchPickFlagAria}>
            <ShortcutTooltip label={m().batch.pickSelected} hotkeyId="triage.pick">
              <button
                type="button"
                class={flagBtnClass}
                data-tone="pick"
                data-active={pickSummary() === 'pick' ? 'true' : 'false'}
                aria-pressed={pickSummary() === 'pick' ? 'true' : 'false'}
                aria-keyshortcuts={pickAria()}
                onClick={() => commands.execute('triage.pick', undefined, 'batchbar')}
              >
                <Flag size={11} />
                {m().batch.pick}
              </button>
            </ShortcutTooltip>
            <ShortcutTooltip label={m().batch.rejectSelected} hotkeyId="triage.reject">
              <button
                type="button"
                class={flagBtnClass}
                data-tone="reject"
                data-active={pickSummary() === 'reject' ? 'true' : 'false'}
                aria-pressed={pickSummary() === 'reject' ? 'true' : 'false'}
                aria-keyshortcuts={rejectAria()}
                onClick={() => commands.execute('triage.reject', undefined, 'batchbar')}
              >
                <Ban size={11} />
                {m().batch.reject}
              </button>
            </ShortcutTooltip>
            <ShortcutTooltip label={m().batch.unflagSelected} hotkeyId="triage.unflag">
              <button
                type="button"
                class={flagBtnClass}
                data-tone="none"
                data-active="false"
                aria-keyshortcuts={unflagAria()}
                onClick={() => commands.execute('triage.unflag', undefined, 'batchbar')}
              >
                {m().batch.unflag}
              </button>
            </ShortcutTooltip>
          </div>

          <Show when={canCompare()}>
            <span aria-hidden="true" class={dividerClass} />
            <ShortcutTooltip label={m().batch.compareSelected} hotkeyId="view.compare">
              <Button
                variant="secondary"
                size="sm"
                aria-keyshortcuts={compareAria()}
                onClick={() => commands.execute('view.compare', undefined, 'batchbar')}
              >
                <Columns2 size={13} />
                <span>{m().batch.compare}</span>
              </Button>
            </ShortcutTooltip>
          </Show>

          <span aria-hidden="true" class={dividerClass} />

          <Popover open={tagsOpen()} onOpenChange={setTagsOpen} placement="top" gutter={10}>
            <ShortcutTooltip label={m().batch.editTags} hotkeyId="tags.editSelection">
              <PopoverTrigger as={Button} variant="secondary" size="sm" aria-keyshortcuts={tagsAria()}>
                <Tag size={13} />
                <span>{m().batch.tags}</span>
              </PopoverTrigger>
            </ShortcutTooltip>
            <PopoverContent>
              <TagPickerContent
                open={tagsOpen()}
                assetIds={selectedIds()}
                allTags={library.tags()}
                onLoadSelectionTags={(ids) => library.getSelectionTags(ids)}
                onApply={(addNames, removeTagIds) =>
                  library.batchUpdateAssetTags(selectedIds(), addNames, removeTagIds)
                }
                onClose={() => setTagsOpen(false)}
              />
            </PopoverContent>
          </Popover>

          <Popover open={collectionsOpen()} onOpenChange={setCollectionsOpen} placement="top" gutter={10}>
            <ShortcutTooltip label={m().batch.addToCollection} hotkeyId="collection.quickAdd">
              <PopoverTrigger as={Button} variant="secondary" size="sm" aria-keyshortcuts={quickAddAria()}>
                <Layers size={13} />
                <span>{m().batch.collection}</span>
              </PopoverTrigger>
            </ShortcutTooltip>
            <PopoverContent>
              <CollectionPickerContent
                open={collectionsOpen()}
                assetIds={selectedIds()}
                collections={library.collections()}
                targetCollectionId={library.targetCollectionId()}
                onLoadSelectionCollections={(ids) => library.getSelectionCollections(ids)}
                onAddAssets={(cid, ids) => library.addAssetsToCollection(cid, ids)}
                onRemoveAssets={(cid, ids) => library.removeAssetsFromCollection(cid, ids)}
                onCreateCollection={(title, ids, setAsTarget) =>
                  library.createCollection(title, '', { initialAssetIds: ids, setAsTarget })
                }
                onSetTargetCollection={(cid) => library.setTargetCollection(cid)}
                onClose={() => setCollectionsOpen(false)}
              />
            </PopoverContent>
          </Popover>

          <Show when={commands.isVisible('collection.removeSelected')}>
            <ShortcutTooltip label={m().batch.removeFromCollection} hotkeyId="collection.removeSelected">
              <Button
                variant="secondary"
                size="sm"
                disabled={!commands.isEnabled('collection.removeSelected')}
                aria-keyshortcuts={removeAria()}
                onClick={() => commands.execute('collection.removeSelected', undefined, 'batchbar')}
              >
                <Trash2 size={13} />
                <span>{m().common.remove}</span>
              </Button>
            </ShortcutTooltip>
          </Show>

          <Show when={missingCount() > 0}>
            <Show when={canCompare()}>
              <span aria-hidden="true" class={dividerClass} />
              <ShortcutTooltip label={m().batch.compareSelected} hotkeyId="view.compare">
                <Button
                  variant="secondary"
                  size="sm"
                  aria-keyshortcuts={compareAria()}
                  onClick={() => commands.execute('view.compare', undefined, 'batchbar')}
                >
                  <Columns2 size={13} />
                  <span>{m().batch.compare}</span>
                </Button>
              </ShortcutTooltip>
            </Show>

            <span aria-hidden="true" class={dividerClass} />
            <Button
              variant="secondary"
              size="sm"
              disabled={!commands.isEnabled('missing.relocate')}
              onClick={() => commands.execute('missing.relocate', undefined, 'batchbar')}
            >
              <FolderSearch size={13} />
              <span>{m().batch.relocateCount(missingCount())}</span>
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={!commands.isEnabled('missing.purge')}
              onClick={() => commands.execute('missing.purge', undefined, 'batchbar')}
            >
              <Trash2 size={13} />
              <span>{m().batch.purgeCount(missingCount())}</span>
            </Button>
          </Show>

          <Show when={canCompare()}>
            <span aria-hidden="true" class={dividerClass} />
            <ShortcutTooltip label={m().batch.compareSelected} hotkeyId="view.compare">
              <Button
                variant="secondary"
                size="sm"
                aria-keyshortcuts={compareAria()}
                onClick={() => commands.execute('view.compare', undefined, 'batchbar')}
              >
                <Columns2 size={13} />
                <span>{m().batch.compare}</span>
              </Button>
            </ShortcutTooltip>
          </Show>

          <span aria-hidden="true" class={dividerClass} />
          <ShortcutTooltip label={m().batch.exportSelected} hotkeyId="export.open">
            <Button
              variant="primary"
              size="sm"
              disabled={!commands.isEnabled('export.open')}
              aria-keyshortcuts={exportAria()}
              onClick={() => commands.execute('export.open', undefined, 'batchbar')}
            >
              <Share size={13} />
              <span>{m().common.export}</span>
            </Button>
          </ShortcutTooltip>
        </div>
      </div>
    </Show>
  )
}
