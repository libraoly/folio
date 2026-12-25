import { createSignal } from 'solid-js'
import { css } from 'styled-system/css'
import { ShortcutReferenceList } from '@/features/commands'

export function KeyboardSettingsSection() {
  const [query, setQuery] = createSignal('')

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '3' })}>
      <p class={css({ textStyle: 'meta', color: 'fg.secondary' })}>
        Read-only shortcut reference. Press <span class={css({ textStyle: 'mono', color: 'fg.default' })}>?</span>{' '}
        anywhere to open the quick overlay.
      </p>
      <ShortcutReferenceList layout="single" query={query()} onQueryChange={setQuery} />
    </div>
  )
}
