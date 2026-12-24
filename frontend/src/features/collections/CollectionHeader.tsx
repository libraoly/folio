import { Ellipsis, Layers, Pencil, RotateCcw, Trash2 } from '@lucide/solid'
import { createMemo, createSignal, Show } from 'solid-js'
import { css } from 'styled-system/css'
import { CommandMenuItem, useCommands } from '@/features/commands'
import { buildThumbUrl } from '@/features/grid/thumbCache'
import { decodeThumbHashDataURL } from '@/features/grid/thumbhash'
import { useLibraryStore, type CollectionDTO } from '@/stores'
import { Badge, Button, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuSeparator } from '@/ui'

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
  const [menuOpen, setMenuOpen] = createSignal(false)

  const isTarget = createMemo(() => library.targetCollectionId() === props.collection.id)
  const coverUrl = createMemo(() => buildThumbUrl(props.collection.coverThumbUrl, library.thumbEpoch()))
  const placeholderUrl = createMemo(() => decodeThumbHashDataURL(props.collection.coverThumbhash))

  return (
    <section aria-label="Collection overview" data-collection-header="true" class={headerCardClass}>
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
            <Show when={isTarget()}>
              <Badge tone="accent" pad="md" title="Active quick-add target (B)">
                B Target
              </Badge>
            </Show>
          </div>

          <Show when={props.collection.description}>
            <p class={descTextClass} title={props.collection.description}>
              {props.collection.description}
            </p>
          </Show>

          <div class={metaRowClass}>
            <span>
              <Show
                when={props.hasActiveFilters}
                fallback={`${props.collection.itemCount} ${props.collection.itemCount === 1 ? 'photo' : 'photos'}`}
              >
                {props.filteredCount} / {props.collection.itemCount} photos
              </Show>
            </span>

            <Show when={props.collection.itemCount > 1}>
              <span aria-hidden="true">·</span>
              <Show
                when={!props.hasActiveFilters}
                fallback={
                  <span>
                    Reordering paused while filtering ·{' '}
                    <button type="button" class={filterClearLinkClass} onClick={() => library.clearFilters()}>
                      Clear filters
                    </button>
                  </span>
                }
              >
                <span>Drag or ⌥←/⌥→ to reorder</span>
              </Show>
            </Show>
          </div>
        </div>
      </div>

      <div class={actionsClusterClass}>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={isTarget() ? 'true' : 'false'}
          data-active={isTarget() ? 'true' : 'false'}
          title={isTarget() ? 'Clear B quick-add target' : 'Set as B quick-add target'}
          onClick={() => library.setTargetCollection(isTarget() ? 0 : props.collection.id)}
        >
          <span class={css({ fontFamily: 'mono' })}>B</span>
          <span>{isTarget() ? 'Target' : 'Set Target'}</span>
        </Button>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => commands.execute('collection.edit', props.collection, 'menu')}
        >
          <Pencil size={12} />
          <span>Edit</span>
        </Button>

        <DropdownMenu open={menuOpen()} onOpenChange={setMenuOpen}>
          <DropdownMenuTrigger as={Button} variant="ghost" size="iconSm" aria-label="Collection actions">
            <Ellipsis size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <CommandMenuItem
              id="collection.toggleTarget"
              payload={props.collection}
              icon={<Layers size={14} />}
              showShortcut={false}
            />
            <CommandMenuItem
              id="collection.edit"
              payload={props.collection}
              icon={<Pencil size={14} />}
              showShortcut={false}
            />
            <CommandMenuItem
              id="collection.resetCover"
              payload={props.collection}
              icon={<RotateCcw size={14} />}
              showShortcut={false}
            />
            <MenuSeparator />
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
