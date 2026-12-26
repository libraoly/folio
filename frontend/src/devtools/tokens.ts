export interface TokenEntry {
  key: string
  cssVar: string
  group: 'surface' | 'text' | 'border' | 'accent' | 'status' | 'shadow' | 'motion' | 'zIndex'
  use: string
}

export const DESIGN_TOKENS: readonly TokenEntry[] = [
  {
    key: 'bg.canvas',
    cssVar: '--colors-bg-canvas',
    group: 'surface',
    use: 'App backdrop, photo grid, and lightbox stage',
  },
  {
    key: 'bg.sidebar',
    cssVar: '--colors-bg-sidebar',
    group: 'surface',
    use: 'Outer window shell, sidebar backdrop, and settings rail',
  },
  {
    key: 'bg.surface',
    cssVar: '--colors-bg-surface',
    group: 'surface',
    use: 'Inspector, export pane, and standard panels',
  },
  {
    key: 'bg.card',
    cssVar: '--colors-bg-card',
    group: 'surface',
    use: 'Grouped inset settings cards, inspector sections, and quiet stage containers',
  },
  {
    key: 'bg.chrome',
    cssVar: '--colors-bg-chrome',
    group: 'surface',
    use: 'Translucent scroll-under top bar surface (solid bg.surface under reduced transparency)',
  },
  {
    key: 'bg.raised',
    cssVar: '--colors-bg-raised',
    group: 'surface',
    use: 'Active nav rows, active ⌘K row, secondary buttons, segmented wells',
  },
  {
    key: 'bg.float',
    cssVar: '--colors-bg-float',
    group: 'surface',
    use: 'Popovers, ⌘K palette, auto-peek sidebar, batch bar, toasts, and modals',
  },
  {
    key: 'bg.fill',
    cssVar: '--colors-bg-fill',
    group: 'surface',
    use: 'Row hover fill, keycap badges, quiet pill surface',
  },
  {
    key: 'bg.scrim',
    cssVar: '--colors-bg-scrim',
    group: 'surface',
    use: 'Modal, quick peek, and ⌘K command palette backdrop scrim',
  },
  {
    key: 'bg.badge',
    cssVar: '--colors-bg-badge',
    group: 'surface',
    use: 'Semi-opaque corner badge background on photo tiles',
  },

  {
    key: 'fg.default',
    cssVar: '--colors-fg-default',
    group: 'text',
    use: 'Headings, body copy, EXIF values, active nav text',
  },
  {
    key: 'fg.secondary',
    cssVar: '--colors-fg-secondary',
    group: 'text',
    use: 'Secondary labels, inactive nav rows, helper copy',
  },
  {
    key: 'fg.muted',
    cssVar: '--colors-fg-muted',
    group: 'text',
    use: 'Field keys, counts, footers, cleared EXIF values',
  },
  {
    key: 'fg.onAccent',
    cssVar: '--colors-fg-on-accent',
    group: 'text',
    use: 'Text and icons on solid accent.default and status.reject buttons',
  },
  {
    key: 'fg.badge',
    cssVar: '--colors-fg-badge',
    group: 'text',
    use: 'High-contrast label text on bg.badge overlays',
  },

  {
    key: 'border.hairline',
    cssVar: '--colors-border-hairline',
    group: 'border',
    use: 'Control borders, focus boundaries, and high-contrast dividers',
  },
  {
    key: 'border.subtle',
    cssVar: '--colors-border-subtle',
    group: 'border',
    use: 'Inset card outlines, grouped list dividers, and quiet canvas edges',
  },
  {
    key: 'border.floatTop',
    cssVar: '--colors-border-float-top',
    group: 'border',
    use: 'Floating panel top highlight and popover outer border',
  },

  {
    key: 'accent.default',
    cssVar: '--colors-accent-default',
    group: 'accent',
    use: 'Active dialog commit CTA, selection ring, EXIF override marker',
  },
  {
    key: 'accent.soft',
    cssVar: '--colors-accent-soft',
    group: 'accent',
    use: 'Quick-add target toggle and EXIF override badge bg',
  },

  {
    key: 'status.pick',
    cssVar: '--colors-status-pick',
    group: 'status',
    use: 'Pick flag, success toast icon, completion indicator',
  },
  {
    key: 'status.pickSoft',
    cssVar: '--colors-status-pick-soft',
    group: 'status',
    use: 'Pick badge background',
  },
  {
    key: 'status.reject',
    cssVar: '--colors-status-reject',
    group: 'status',
    use: 'Reject flag, destructive actions, error toast icon',
  },
  {
    key: 'status.rejectSoft',
    cssVar: '--colors-status-reject-soft',
    group: 'status',
    use: 'Error indicator and destructive badge background',
  },
  {
    key: 'status.warn',
    cssVar: '--colors-status-warn',
    group: 'status',
    use: 'Star ratings, missing roots/assets, iCloud WAL notice, cleared field marker',
  },
  {
    key: 'status.warnSoft',
    cssVar: '--colors-status-warn-soft',
    group: 'status',
    use: 'Warning banners and cleared EXIF field badge background',
  },

  {
    key: 'shadows.subtle',
    cssVar: '--shadows-subtle',
    group: 'shadow',
    use: 'Light mode raised control shadow',
  },
  {
    key: 'shadows.float',
    cssVar: '--shadows-float',
    group: 'shadow',
    use: 'Popovers, modals, ⌘K palette, batch bar, toasts',
  },

  {
    key: 'durations.instant',
    cssVar: '--durations-instant',
    group: 'motion',
    use: 'Culling shortcuts, J badge toggle, ⌘K, list highlight',
  },
  {
    key: 'durations.press',
    cssVar: '--durations-press',
    group: 'motion',
    use: 'Button press feedback (scale(0.97)) and window focus fade',
  },
  {
    key: 'durations.exit',
    cssVar: '--durations-exit',
    group: 'motion',
    use: 'Overlay and popover exit transition',
  },
  {
    key: 'durations.popover',
    cssVar: '--durations-popover',
    group: 'motion',
    use: 'Origin-aware popover entrance and thumbnail fade-in',
  },
  {
    key: 'durations.panel',
    cssVar: '--durations-panel',
    group: 'motion',
    use: 'Drawer slide, modal fade-scale, toast entrance',
  },
  {
    key: 'durations.spin',
    cssVar: '--durations-spin',
    group: 'motion',
    use: 'Background scan indicator rotation cycle',
  },
  {
    key: 'easings.out',
    cssVar: '--easings-out',
    group: 'motion',
    use: 'Standard UI enter, exit, and tactile press curve',
  },
  {
    key: 'easings.inOut',
    cssVar: '--easings-in-out',
    group: 'motion',
    use: 'On-screen movement and layout transitions',
  },
  {
    key: 'easings.drawer',
    cssVar: '--easings-drawer',
    group: 'motion',
    use: 'Compact sidebar drawer slide curve',
  },
  {
    key: 'easings.linear',
    cssVar: '--easings-linear',
    group: 'motion',
    use: 'Continuous progress and spinner rotation',
  },
  {
    key: 'animations.spin',
    cssVar: '--animations-spin',
    group: 'motion',
    use: 'Continuous 800ms linear scan indicator rotation',
  },
]

export const TEXT_STYLE_NAMES = ['title', 'lightboxTitle', 'body', 'control', 'mono', 'meta', 'badge'] as const

export const LAYOUT_SIZES = [
  { key: 'sizes.topbar', use: 'Browse top bar height' },
  { key: 'sizes.topbarLightbox', use: 'Lightbox top bar height' },
  { key: 'sizes.filterbar', use: 'Collapsible filter bar height' },
  { key: 'sizes.sidebar', use: 'Fixed left sidebar width' },
  { key: 'sizes.inspector', use: 'Right inspector width in browse view' },
  { key: 'sizes.inspectorLightbox', use: 'Right inspector width in lightbox view' },
  { key: 'sizes.batchbar', use: 'Floating bottom batch action bar height' },
  { key: 'sizes.filmstrip', use: 'Lightbox bottom filmstrip height' },
  { key: 'sizes.row', use: 'Standard sidebar row and EXIF table row height' },
  { key: 'sizes.settingsModalW', use: 'Settings modal width' },
  { key: 'sizes.settingsModalH', use: 'Settings modal height' },
  { key: 'sizes.settingsNavW', use: 'Settings left section rail width' },
  { key: 'sizes.settingsControlW', use: 'Standard right-aligned settings control width' },
] as const
