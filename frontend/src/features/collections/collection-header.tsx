import { Ellipsis, Layers, Pencil, RotateCcw, Share, Target, Trash2 } from '@lucide/solid'
import { createMemo, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { CommandMenuItem, ShortcutTooltip, useCommands } from '@/features/commands'
import { buildThumbUrl } from '@/lib/thumb-cache'
import { decodeThumbHashDataURL } from '@/lib/thumbhash'
import { detectIsMacDesktop } from '@/platform/runtime'
import { useLibraryStore, useMessages, type CollectionDTO } from '@/stores'
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuSeparator } from '@/ui'

export interface CollectionHeaderProps {
  collection: CollectionDTO
  filteredCount: number
  hasActiveFilters: boolean
}

const headerCardClass = css({
  minH: 'collectionHeaderH',
  py: '3',
  borderBottom: 'hairline',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '4',
  userSelect: 'none',
})

const leftClusterClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '3',
  minW: '0',
  flex: '1',
})

const coverBoxClass = css({
  position: 'relative',
  w: 'collectionCover',
  h: 'collectionCover',
  borderRadius: 'photo',
  bg: 'bg.raised',
  border: 'hairline',
  overflow: 'hidden',
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  color: 'fg.muted',
})

const coverImgClass = css({
  position: 'relative',
  w: 'full',
  h: 'full',
  objectFit: 'cover',
  display: 'block',
})

const textStackClass = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  minW: '0',
  flex: '1',
})

const titleRowClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  minW: '0',
})

const titleTextClass = css({
  textStyle: 'lightboxTitle',
  color: 'fg.default',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const descTextClass = css({
  textStyle: 'meta',
  color: 'fg.secondary',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
})

const metaRowClass = css({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '2',
  textStyle: 'mono',
  color: 'fg.muted',
})

const actionsClusterClass = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1.5',
  flexShrink: 0,
})

const quickAddBtnClass = css({
  gap: '1.5',
  "&[data-target='true']": {
    bg: 'accent.soft',
    borderColor: 'accent.default',
    color: 'accent.default',
    _hover: {
      bg: 'accent.soft',
      color: 'accent.default',
    },
  },
})

const filterClearLinkClass = css({
  border: 'none',
  bg: 'transparent',
  p: '0',
  color: 'accent.default',
  fontFamily: 'inherit',
  fontSize: 'inherit',
  cursor: 'pointer',
  textDecoration: 'underline',
})

export function CollectionHeader(props: CollectionHeaderProps) {
  const library = useLibraryStore()
  const commands = useCommands()
  const m = useMessages()
  const isMac = detectIsMacDesktop()
  const [menuOpen, setMenuOpen] = createSignal(false)

  const isTarget = createMemo(() => library.targetCollectionId() === props.collection.id)
  const coverUrl = createMemo(() => buildThumbUrl(props.collection.coverThumbUrl, library.thumbEpoch()))
  const placeholderUrl = createMemo(() => decodeThumbHashDataURL(props.collection.coverThumbhash))

  return (
    <section aria-label={m().collections.overviewAria} data-collection-header="true" class={headerCardClass}>
      <div class={leftClusterClass}>
        <div class={coverBoxClass}>
          <Show when={placeholderUrl()}>
            {(url) => (
              <img
                src={url()}
                alt=""
                aria-hidden="true"
                class={css({ position: 'absolute', inset: '0', w: 'full', h: 'full', objectFit: 'cover' })}
              />
            )}
          </Show>
          <Show when={coverUrl()} fallback={<Layers size={20} />}>
            {(url) => <img src={url()} alt="" class={coverImgClass} />}
          </Show>
        </div>

        <div class={textStackClass}>
          <div class={titleRowClass}>
            <h1 class={titleTextClass} title={props.collection.title}>
              {props.collection.title}
            </h1>
          </div>

          <Show when={props.collection.description}>
            <p class={descTextClass} title={props.collection.description}>
              {props.collection.description}
            </p>
          </Show>

          <div class={metaRowClass}>
            <span>
              <Show when={props.hasActiveFilters} fallback={m().common.photoCount(props.collection.itemCount)}>
                {m().collections.filteredCount(props.filteredCount, props.collection.itemCount)}
              </Show>
            </span>

            <Show when={props.collection.itemCount > 1}>
              <span aria-hidden="true">·</span>
              <Show
                when={!props.hasActiveFilters}
                fallback={
                  <span>
                    {m().collections.reorderingPaused} ·{' '}
                    <button type="button" class={filterClearLinkClass} onClick={() => library.clearFilters()}>
                      {m().views.clearFilters}
                    </button>
                  </span>
                }
              >
                <span>{m().collections.reorderHint(isMac)}</span>
              </Show>
            </Show>
          </div>
        </div>
      </div>

      <div class={actionsClusterClass}>
        <ShortcutTooltip
          label={isTarget() ? m().collections.quickAddActiveTip : m().collections.quickAddInactiveTip}
          hotkeyId="collection.quickAdd"
        >
          <Button
            variant="ghost"
            size="sm"
            class={quickAddBtnClass}
            aria-pressed={isTarget() ? 'true' : 'false'}
            data-target={isTarget() ? 'true' : 'false'}
            onClick={() => library.setTargetCollection(isTarget() ? 0 : props.collection.id)}
          >
            <Target size={13} />
            <span>{m().collections.quickAddBtn}</span>
          </Button>
        </ShortcutTooltip>

        <Button
          variant="secondary"
          size="sm"
          disabled={!commands.isEnabled('collection.export', props.collection)}
          onClick={() => commands.execute('collection.export', props.collection, 'menu')}
        >
          <Share size={12} />
          <span>{m().common.export}</span>
        </Button>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => commands.execute('collection.edit', props.collection, 'menu')}
        >
          <Pencil size={12} />
          <span>{m().common.edit}</span>
        </Button>

        <DropdownMenu open={menuOpen()} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger as={Button} variant="ghost" size="iconSm" aria-label={m().collections.actionsAria}>
            <Ellipsis size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <Show when={props.collection.coverAssetId}>
              <CommandMenuItem
                id="collection.resetCover"
                payload={props.collection}
                icon={<RotateCcw size={14} />}
                showShortcut={false}
              />
              <MenuSeparator />
            </Show>
            <CommandMenuItem
              id="collection.delete"
              payload={props.collection}
              icon={<Trash2 size={14} />}
              showShortcut={false}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </section>
  )
}
