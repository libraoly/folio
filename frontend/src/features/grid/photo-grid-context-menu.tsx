import {
  Ban,
  CheckSquare,
  Copy,
  Eye,
  Flag,
  FlagOff,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Image,
  Layers,
  Maximize2,
  Plus,
  RefreshCw,
  Share,
  Star,
  Tag,
  Trash2,
  X,
} from '@lucide/solid'
import { Show } from 'solid-js'
import { css } from 'styled-system/css'
import { CommandMenuItem, useCommands } from '@/features/commands'
import { useMessages } from '@/stores'
import { MenuSeparator, StarRating } from '@/ui'

export type GridContextTarget = 'tile' | 'canvas'

export interface GridRatingSummary {
  value: number
  mixed: boolean
}

export interface PhotoGridContextMenuProps {
  target: GridContextTarget
  ratingSummary: GridRatingSummary
}

const inlineRatingRowClass = css({
  h: 'row',
  px: '2',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '2',
  textStyle: 'control',
  color: 'fg.default',
  userSelect: 'none',
})

const inlineRatingLabelClass = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '2',
})

export function PhotoGridContextMenu(props: PhotoGridContextMenuProps) {
  const commands = useCommands()
  const m = useMessages()
  let ratingRowEl: HTMLDivElement | undefined

  const closeMenu = () => {
    if (!ratingRowEl) {
      return
    }
    ratingRowEl.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }),
    )
    ratingRowEl.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', bubbles: true }))
  }

  return (
    <Show
      when={props.target === 'tile'}
      fallback={
        <>
          <CommandMenuItem id="selection.selectAll" icon={<CheckSquare size={14} />} />
          <CommandMenuItem id="selection.clear" icon={<X size={14} />} />
          <MenuSeparator />
          <CommandMenuItem id="view.toggleBadges" icon={<Eye size={14} />} />
          <CommandMenuItem id="library.rescanAll" icon={<RefreshCw size={14} />} showShortcut={false} />
          <CommandMenuItem id="library.addFolder" icon={<FolderPlus size={14} />} showShortcut={false} />
        </>
      }
    >
      <CommandMenuItem id="asset.openLightbox" icon={<Maximize2 size={14} />} />
      <CommandMenuItem id="asset.revealInFinder" icon={<FolderOpen size={14} />} />
      <CommandMenuItem id="asset.copyPath" icon={<Copy size={14} />} />
      <MenuSeparator />
      <CommandMenuItem id="triage.pick" icon={<Flag size={14} />} />
      <CommandMenuItem id="triage.reject" icon={<Ban size={14} />} />
      <CommandMenuItem id="triage.unflag" icon={<FlagOff size={14} />} />
      <div
        ref={(el) => {
          ratingRowEl = el
        }}
        class={inlineRatingRowClass}
      >
        <span class={inlineRatingLabelClass}>
          <Star size={14} />
          <span>{m().common.rating}</span>
        </span>
        <StarRating
          size="sm"
          value={props.ratingSummary.value}
          mixed={props.ratingSummary.mixed}
          disabled={!commands.isEnabled('triage.rate.1')}
          label={m().common.rating}
          onChange={(nextRating) => {
            commands.execute(`triage.rate.${nextRating}`, undefined, 'menu')
            closeMenu()
          }}
        />
      </div>
      <MenuSeparator />
      <CommandMenuItem id="tags.editSelection" icon={<Tag size={14} />} />
      <CommandMenuItem id="collection.quickAdd" icon={<Plus size={14} />} />
      <CommandMenuItem id="collection.addToPicker" icon={<Layers size={14} />} showShortcut={false} />
      <CommandMenuItem id="export.open" icon={<Share size={14} />} />
      <Show when={commands.isVisible('collection.setCover') || commands.isVisible('collection.removeSelected')}>
        <MenuSeparator />
        <CommandMenuItem id="collection.setCover" icon={<Image size={14} />} showShortcut={false} />
        <CommandMenuItem id="collection.removeSelected" icon={<Trash2 size={14} />} />
      </Show>
      <Show when={commands.isVisible('missing.relocate') || commands.isVisible('missing.purge')}>
        <MenuSeparator />
        <CommandMenuItem id="missing.relocate" icon={<FolderSearch size={14} />} showShortcut={false} />
        <CommandMenuItem id="missing.purge" icon={<Trash2 size={14} />} showShortcut={false} />
      </Show>
    </Show>
  )
}
