import { createSignal } from 'solid-js'
import { css } from 'styled-system/css'
import { ShortcutReferenceList } from '@/features/commands'
import { useMessages } from '@/stores'

export function KeyboardSettingsSection() {
  const m = useMessages()
  const [query, setQuery] = createSignal('')

  return (
    <div class={css({ display: 'flex', flexDirection: 'column', gap: '3' })}>
      <p class={css({ textStyle: 'meta', color: 'fg.secondary' })}>
        {m().settings.keyboard.introBefore}
        <span class={css({ textStyle: 'mono', color: 'fg.default' })}>?</span>
        {m().settings.keyboard.introAfter}
      </p>
      <ShortcutReferenceList layout="single" query={query()} onQueryChange={setQuery} />
    </div>
  )
}
