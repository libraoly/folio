import { Ellipsis, Frame, Layers, LayoutGrid, Pencil, RotateCcw, Share, Target, Trash2 } from '@lucide/solid'
import { createEffect, createMemo, createSignal, Show, untrack } from 'solid-js'
import { css } from 'styled-system/css'
import { CommandMenuItem, ShortcutTooltip, useCommands } from '@/features/commands'
import type { FrameTemplate } from '@/lib/export-template'
import { buildThumbUrl } from '@/lib/thumb-cache'
import { decodeThumbHashDataURL } from '@/lib/thumbhash'
import { detectIsMacDesktop } from '@/platform/runtime'
import { useLibraryStore, useMessages, useWorkspaceStore, type CollectionDTO } from '@/stores'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  MenuSeparator,
  Select,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  type SelectOption,
} from '@/ui'

export interface CollectionHeaderProps {
  collection: CollectionDTO
  filteredCount: number
  hasActiveFilters: boolean
}

const headerCardClass = css({
  minH: 'collectionHeaderH',
  py: '3',
  borderBottom: 'subtle',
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
  border: 'subtle',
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

const titleTextBtnClass = css({
  textStyle: 'lightboxTitle',
  color: 'fg.default',
  bg: 'transparent',
  border: 'none',
  p: '0',
  px: '1',
  mx: '-1',
  borderRadius: 'control',
  textAlign: 'left',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
  cursor: 'text',
  transitionProperty: 'background-color',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  _hover: {
    bg: 'bg.fill',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
})

const titleInlineInputClass = css({
  textStyle: 'lightboxTitle',
  color: 'fg.default',
  bg: 'bg.surface',
  border: 'accent',
  borderRadius: 'control',
  px: '1.5',
  py: '0',
  outline: 'none',
  w: 'full',
  maxW: 'modalSm',
})

const descTextBtnClass = css({
  textStyle: 'meta',
  color: 'fg.secondary',
  bg: 'transparent',
  border: 'none',
  p: '0',
  px: '1',
  mx: '-1',
  borderRadius: 'badge',
  textAlign: 'left',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minW: '0',
  cursor: 'text',
  transitionProperty: 'background-color',
  transitionDuration: 'press',
  transitionTimingFunction: 'out',
  "&[data-empty='true']": {
    color: 'fg.muted',
  },
  _hover: {
    bg: 'bg.fill',
  },
  _focusVisible: {
    outlineStyle: 'solid',
    outlineWidth: 'selection',
    outlineColor: 'accent.default',
  },
})

const descInlineInputClass = css({
  textStyle: 'meta',
  color: 'fg.default',
  bg: 'bg.surface',
  border: 'accent',
  borderRadius: 'control',
  px: '1.5',
  py: '0.5',
  outline: 'none',
  w: 'full',
  maxW: 'modalSm',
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

const viewModeGroupClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.5',
  p: '0.5',
  borderRadius: 'control',
  bg: 'bg.fill',
  border: 'subtle',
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
  const workspace = useWorkspaceStore()
  const commands = useCommands()
  const m = useMessages()
  const isMac = detectIsMacDesktop()
  const [menuOpen, setMenuOpen] = createSignal(false)
  const [editingTitle, setEditingTitle] = createSignal(false)
  const [titleDraft, setTitleDraft] = createSignal('')
  const [editingDesc, setEditingDesc] = createSignal(false)
  const [descDraft, setDescDraft] = createSignal('')

  createEffect(
    () => props.collection.id,
    () => {
      setEditingTitle(false)
      setEditingDesc(false)
    },
  )

  const commitTitle = async () => {
    setEditingTitle(false)
    const trimmed = titleDraft().trim()
    if (!trimmed || trimmed === props.collection.title) {
      return
    }
    await library.updateCollection(props.collection.id, trimmed, props.collection.description)
  }

  const commitDesc = async () => {
    setEditingDesc(false)
    const nextDesc = descDraft().trim()
    if (nextDesc === props.collection.description) {
      return
    }
    await library.updateCollection(props.collection.id, props.collection.title, nextDesc)
  }

  const frameOptions = createMemo<readonly SelectOption<FrameTemplate>[]>(() => [
    { value: 'none', label: m().export.frameOff },
    { value: 'classic', label: m().export.frameClassic },
    { value: 'gallery', label: m().export.frameGallery },
    { value: 'darkroom', label: m().export.frameDarkroom },
    { value: 'instant', label: m().export.frameInstant },
  ])

  const isTarget = createMemo(() => library.targetCollectionId() === props.collection.id)
  const isGalleryWall = createMemo(() => (workspace.collectionViewMode?.() ?? 'grid') === 'gallery')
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
            <Show
              when={!editingTitle()}
              fallback={
                <input
                  autofocus
                  type="text"
                  aria-label={m().collections.inlineEditTitleAria}
                  maxlength={120}
                  value={titleDraft()}
                  class={titleInlineInputClass}
                  onInput={(e) => setTitleDraft(e.currentTarget.value)}
                  onBlur={() => void commitTitle()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      e.currentTarget.blur()
                    } else if (e.key === 'Escape') {
                      e.stopPropagation()
                      setEditingTitle(false)
                    }
                  }}
                />
              }
            >
              <button
                type="button"
                class={titleTextBtnClass}
                aria-label={m().collections.inlineEditTitleAria}
                onClick={() => {
                  setTitleDraft(untrack(() => props.collection.title))
                  setEditingTitle(true)
                }}
              >
                {props.collection.title}
              </button>
            </Show>
          </div>

          <Show
            when={!editingDesc()}
            fallback={
              <input
                autofocus
                type="text"
                aria-label={m().collections.inlineEditDescAria}
                placeholder={m().collections.inlineAddDescPlaceholder}
                maxlength={400}
                value={descDraft()}
                class={descInlineInputClass}
                onInput={(e) => setDescDraft(e.currentTarget.value)}
                onBlur={() => void commitDesc()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    e.currentTarget.blur()
                  } else if (e.key === 'Escape') {
                    e.stopPropagation()
                    setEditingDesc(false)
                  }
                }}
              />
            }
          >
            <button
              type="button"
              class={descTextBtnClass}
              data-empty={!props.collection.description ? 'true' : 'false'}
              aria-label={m().collections.inlineEditDescAria}
              onClick={() => {
                setDescDraft(untrack(() => props.collection.description))
                setEditingDesc(true)
              }}
            >
              {props.collection.description || m().collections.inlineAddDescPlaceholder}
            </button>
          </Show>

          <div class={metaRowClass}>
            <span>
              <Show when={props.hasActiveFilters} fallback={m().common.photoCount(props.collection.itemCount)}>
                {m().collections.filteredCount(props.filteredCount, props.collection.itemCount)}
              </Show>
            </span>

            <Show when={props.collection.itemCount > 1 && !isGalleryWall()}>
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
        <Show when={isGalleryWall()}>
          <Select<FrameTemplate>
            aria-label={m().collections.frameStyleAria}
            size="sm"
            value={workspace.galleryFrameTemplate?.() ?? 'classic'}
            options={frameOptions()}
            onChange={(tpl) => workspace.setGalleryFrameTemplate?.(tpl)}
          />
        </Show>

        <div class={viewModeGroupClass} role="group" aria-label={m().collections.viewGallery}>
          <Tooltip>
            <TooltipTrigger
              as={Button}
              variant={!isGalleryWall() ? 'secondary' : 'ghost'}
              size="iconXs"
              aria-label={m().collections.viewGrid}
              aria-pressed={!isGalleryWall() ? 'true' : 'false'}
              onClick={() => workspace.setCollectionViewMode?.('grid')}
            >
              <LayoutGrid size={13} />
            </TooltipTrigger>
            <TooltipContent>{m().collections.viewGrid}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              as={Button}
              variant={isGalleryWall() ? 'secondary' : 'ghost'}
              size="iconXs"
              aria-label={m().collections.viewGallery}
              aria-pressed={isGalleryWall() ? 'true' : 'false'}
              onClick={() => workspace.setCollectionViewMode?.('gallery')}
            >
              <Frame size={13} />
            </TooltipTrigger>
            <TooltipContent>{m().collections.viewGallery}</TooltipContent>
          </Tooltip>
        </div>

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
