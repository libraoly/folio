import { defineAppHotkeys } from '@tanstack/solid-hotkeys'

export const SHORTCUT_GROUP_ORDER = [
  'General',
  'View & Layout',
  'Search & Filter',
  'Selection & Grid',
  'Curation & Triage',
  'Lightbox',
] as const

export type ShortcutGroupName = (typeof SHORTCUT_GROUP_ORDER)[number]

export const folioAppHotkeys = defineAppHotkeys({
  'command.palette': {
    hotkey: 'Mod+K',
    scope: 'global',
    options: { requireReset: true },
    meta: {
      name: 'Command Palette',
      description: 'Search commands, collections, folders, and tags',
      group: 'General',
    },
  },
  'help.shortcuts': {
    hotkey: { default: '?', alternates: ['Mod+/', 'Shift+[Slash]'] },
    scope: 'global',
    options: { requireReset: true },
    meta: {
      name: 'Keyboard Shortcuts',
      description: 'Open or close the keyboard shortcuts reference',
      group: 'General',
    },
  },
  'settings.open': {
    hotkey: 'Mod+,',
    scope: 'global',
    options: { requireReset: true },
    meta: {
      name: 'Settings',
      description: 'Open application and library settings',
      group: 'General',
    },
  },
  'edit.undo': {
    hotkey: 'Mod+Z',
    scope: 'global',
    options: { requireReset: true, ignoreInputs: true },
    meta: {
      name: 'Undo Batch Action',
      description: 'Undo the most recent batch curation change',
      group: 'General',
    },
  },

  'view.toggleSidebar': {
    hotkey: 'Mod+\\',
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Toggle Sidebar',
      description: 'Show or collapse the navigation sidebar',
      group: 'View & Layout',
    },
  },
  'view.toggleInspector': {
    hotkey: 'I',
    scope: 'photo',
    options: { requireReset: true },
    meta: {
      name: 'Toggle Inspector',
      description: 'Show or hide metadata and EXIF details',
      group: 'View & Layout',
    },
  },
  'view.compare': {
    hotkey: 'C',
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Compare Selected Photos',
      description: 'Compare 2–4 selected photos side by side or with curtain wipe',
      group: 'View & Layout',
    },
  },
  'view.toggleBadges': {
    hotkey: 'J',
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Toggle Format Badges',
      description: 'Show or hide corner badges on grid tiles',
      group: 'View & Layout',
    },
  },
  'view.densityDecrease': {
    hotkey: '[',
    scope: 'browse',
    meta: {
      name: 'Smaller Grid Thumbnails',
      description: 'Decrease grid thumbnail size',
      group: 'View & Layout',
    },
  },
  'view.densityIncrease': {
    hotkey: ']',
    scope: 'browse',
    meta: {
      name: 'Larger Grid Thumbnails',
      description: 'Increase grid thumbnail size',
      group: 'View & Layout',
    },
  },

  'filter.focusSearch': {
    hotkey: { default: 'Mod+F', alternates: ['/'] },
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Search Photos',
      description: 'Focus the photo search input',
      group: 'Search & Filter',
    },
  },
  'filter.toggleBar': {
    hotkey: 'F',
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Toggle Filter Bar',
      description: 'Show or hide multi-facet filters',
      group: 'Search & Filter',
    },
  },
  'filter.clearAll': {
    hotkey: 'Mod+Shift+Backspace',
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Clear Search & Filters',
      description: 'Reset active search query and facets',
      group: 'Search & Filter',
    },
  },

  'selection.selectAll': {
    hotkey: 'Mod+A',
    scope: 'browse',
    options: { requireReset: true, ignoreInputs: true },
    meta: {
      name: 'Select All Photos',
      description: 'Select all photos in the current view',
      group: 'Selection & Grid',
    },
  },
  'selection.clear': {
    hotkey: 'Escape',
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Clear Selection / Close Panel',
      description: 'Close compact panels or clear photo selection',
      group: 'Selection & Grid',
    },
  },
  'asset.openLightbox': {
    hotkey: { default: 'Space', alternates: ['Enter'] },
    scope: 'browse',
    options: {
      requireReset: true,
      ignoreInputs: false,
      preventDefault: false,
      stopPropagation: false,
    },
    meta: {
      name: 'Open in Lightbox',
      description: 'Inspect the selected photo at 2560px sRGB',
      group: 'Selection & Grid',
    },
  },
  'asset.revealInFinder': {
    hotkey: 'Mod+Shift+R',
    scope: 'photo',
    options: { requireReset: true },
    meta: {
      name: 'Reveal Original File',
      description: 'Reveal the original photo file in Finder or File Explorer',
      group: 'Selection & Grid',
    },
  },
  'asset.copyPath': {
    hotkey: 'Mod+Alt+C',
    scope: 'photo',
    options: { requireReset: true },
    meta: {
      name: 'Copy File Path',
      description: 'Copy the absolute on-disk path of the photo',
      group: 'Selection & Grid',
    },
  },
  'grid.moveLeft': {
    hotkey: 'ArrowLeft',
    scope: 'browse',
    meta: { name: 'Move Left', group: 'Selection & Grid' },
  },
  'grid.moveRight': {
    hotkey: 'ArrowRight',
    scope: 'browse',
    meta: { name: 'Move Right', group: 'Selection & Grid' },
  },
  'grid.moveUp': {
    hotkey: 'ArrowUp',
    scope: 'browse',
    meta: { name: 'Move Up', group: 'Selection & Grid' },
  },
  'grid.moveDown': {
    hotkey: 'ArrowDown',
    scope: 'browse',
    meta: { name: 'Move Down', group: 'Selection & Grid' },
  },
  'grid.extendLeft': {
    hotkey: 'Shift+ArrowLeft',
    scope: 'browse',
    meta: { name: 'Extend Selection Left', group: 'Selection & Grid' },
  },
  'grid.extendRight': {
    hotkey: 'Shift+ArrowRight',
    scope: 'browse',
    meta: { name: 'Extend Selection Right', group: 'Selection & Grid' },
  },
  'grid.extendUp': {
    hotkey: 'Shift+ArrowUp',
    scope: 'browse',
    meta: { name: 'Extend Selection Up', group: 'Selection & Grid' },
  },
  'grid.extendDown': {
    hotkey: 'Shift+ArrowDown',
    scope: 'browse',
    meta: { name: 'Extend Selection Down', group: 'Selection & Grid' },
  },
  'grid.home': {
    hotkey: 'Home',
    scope: 'browse',
    meta: { name: 'Jump to First Photo', group: 'Selection & Grid' },
  },
  'grid.end': {
    hotkey: 'End',
    scope: 'browse',
    meta: { name: 'Jump to Last Photo', group: 'Selection & Grid' },
  },
  'grid.pageUp': {
    hotkey: 'PageUp',
    scope: 'browse',
    meta: { name: 'Page Up in Grid', group: 'Selection & Grid' },
  },
  'grid.pageDown': {
    hotkey: 'PageDown',
    scope: 'browse',
    meta: { name: 'Page Down in Grid', group: 'Selection & Grid' },
  },
  'grid.extendHome': {
    hotkey: 'Shift+Home',
    scope: 'browse',
    meta: { name: 'Extend Selection to First Photo', group: 'Selection & Grid' },
  },
  'grid.extendEnd': {
    hotkey: 'Shift+End',
    scope: 'browse',
    meta: { name: 'Extend Selection to Last Photo', group: 'Selection & Grid' },
  },
  'grid.extendPageUp': {
    hotkey: 'Shift+PageUp',
    scope: 'browse',
    meta: { name: 'Extend Selection Page Up', group: 'Selection & Grid' },
  },
  'grid.extendPageDown': {
    hotkey: 'Shift+PageDown',
    scope: 'browse',
    meta: { name: 'Extend Selection Page Down', group: 'Selection & Grid' },
  },
  'collection.nudgeLeft': {
    hotkey: 'Alt+ArrowLeft',
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Move Earlier in Collection',
      description: 'Nudge selected photo earlier in manual order',
      group: 'Selection & Grid',
    },
  },
  'collection.nudgeRight': {
    hotkey: 'Alt+ArrowRight',
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Move Later in Collection',
      description: 'Nudge selected photo later in manual order',
      group: 'Selection & Grid',
    },
  },

  'triage.pick': {
    hotkey: 'P',
    scope: 'photo',
    options: { requireReset: true },
    meta: {
      name: 'Pick',
      description: 'Mark selected photos as Pick',
      group: 'Curation & Triage',
    },
  },
  'triage.reject': {
    hotkey: 'X',
    scope: 'photo',
    options: { requireReset: true },
    meta: {
      name: 'Reject',
      description: 'Mark selected photos as Reject',
      group: 'Curation & Triage',
    },
  },
  'triage.unflag': {
    hotkey: 'U',
    scope: 'photo',
    options: { requireReset: true },
    meta: {
      name: 'Unflag',
      description: 'Clear Pick / Reject flag',
      group: 'Curation & Triage',
    },
  },
  'triage.rate.0': {
    hotkey: '0',
    scope: 'photo',
    options: { requireReset: true },
    meta: { name: 'Clear Rating', group: 'Curation & Triage' },
  },
  'triage.rate.1': {
    hotkey: '1',
    scope: 'photo',
    options: { requireReset: true },
    meta: { name: 'Rate 1 Star', group: 'Curation & Triage' },
  },
  'triage.rate.2': {
    hotkey: '2',
    scope: 'photo',
    options: { requireReset: true },
    meta: { name: 'Rate 2 Stars', group: 'Curation & Triage' },
  },
  'triage.rate.3': {
    hotkey: '3',
    scope: 'photo',
    options: { requireReset: true },
    meta: { name: 'Rate 3 Stars', group: 'Curation & Triage' },
  },
  'triage.rate.4': {
    hotkey: '4',
    scope: 'photo',
    options: { requireReset: true },
    meta: { name: 'Rate 4 Stars', group: 'Curation & Triage' },
  },
  'triage.rate.5': {
    hotkey: '5',
    scope: 'photo',
    options: { requireReset: true },
    meta: { name: 'Rate 5 Stars', group: 'Curation & Triage' },
  },
  'tags.editSelection': {
    hotkey: 'T',
    scope: 'photo',
    options: { requireReset: true },
    meta: {
      name: 'Edit Tags',
      description: 'Add or remove flat tags on selection',
      group: 'Curation & Triage',
    },
  },
  'collection.quickAdd': {
    hotkey: 'B',
    scope: 'photo',
    options: { requireReset: true },
    meta: {
      name: 'Quick Add to Collection',
      description: 'Add selection to the active target collection',
      group: 'Curation & Triage',
    },
  },
  'collection.removeSelected': {
    hotkey: { default: 'Backspace', alternates: ['Delete'] },
    scope: 'browse',
    options: { requireReset: true },
    meta: {
      name: 'Remove from Collection',
      description: 'Remove selected photos from the current collection',
      group: 'Curation & Triage',
    },
  },
  'export.open': {
    hotkey: 'Mod+Shift+E',
    scope: 'photo',
    options: { requireReset: true },
    meta: {
      name: 'Export Photos',
      description: 'Export selected photos, collection, or current view',
      group: 'Curation & Triage',
    },
  },

  'lightbox.prev': {
    hotkey: 'ArrowLeft',
    scope: 'lightbox',
    meta: { name: 'Previous Photo', group: 'Lightbox' },
  },
  'lightbox.next': {
    hotkey: 'ArrowRight',
    scope: 'lightbox',
    meta: { name: 'Next Photo', group: 'Lightbox' },
  },
  'lightbox.close': {
    hotkey: 'Space',
    scope: 'lightbox',
    options: { requireReset: true },
    meta: {
      name: 'Close Lightbox',
      description: 'Return to the photo grid',
      group: 'Lightbox',
    },
  },
  'lightbox.escape': {
    hotkey: 'Escape',
    scope: 'lightbox',
    options: { requireReset: true },
    meta: {
      name: 'Exit Zoom / Close Lightbox',
      description: 'Close compact inspector, reset zoom to Fit, or close Lightbox',
      group: 'Lightbox',
    },
  },
  'lightbox.toggleChrome': {
    hotkey: 'Tab',
    scope: 'lightbox',
    options: { requireReset: true },
    meta: {
      name: 'Toggle Chrome',
      description: 'Show or hide Lightbox top bar and filmstrip',
      group: 'Lightbox',
    },
  },
  'lightbox.toggleZoom': {
    hotkey: 'Z',
    scope: 'lightbox',
    options: { requireReset: true },
    meta: {
      name: 'Zoom Fit / 100%',
      description: 'Toggle between Fit and 1:1 pixel zoom',
      group: 'Lightbox',
    },
  },
  'lightbox.zoomIn': {
    hotkey: { default: '=', alternates: ['+', 'Mod+=', '[NumpadAdd]', 'Mod+[NumpadAdd]'] },
    scope: 'lightbox',
    meta: { name: 'Zoom In', group: 'Lightbox' },
  },
  'lightbox.zoomOut': {
    hotkey: { default: '-', alternates: ['Mod+-', '[NumpadSubtract]', 'Mod+[NumpadSubtract]'] },
    scope: 'lightbox',
    meta: { name: 'Zoom Out', group: 'Lightbox' },
  },
  'lightbox.zoomReset': {
    hotkey: { default: 'Mod+0', alternates: ['Mod+[Numpad0]'] },
    scope: 'lightbox',
    options: { requireReset: true },
    meta: { name: 'Reset Zoom to Fit', group: 'Lightbox' },
  },
})

export type FolioHotkeyId = keyof typeof folioAppHotkeys

export function isFolioHotkeyId(id: string): id is FolioHotkeyId {
  return Object.prototype.hasOwnProperty.call(folioAppHotkeys, id)
}

declare module '@tanstack/solid-hotkeys' {
  interface Register {
    appHotkeys: typeof folioAppHotkeys
  }
}
