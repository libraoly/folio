import { useLocale } from '@kobalte/core/i18n'
import { createMemo } from 'solid-js'
import { getMessages, resolveLocale } from '@/lib/i18n'

export function useUiMessages() {
  const { locale } = useLocale()
  return createMemo(() => getMessages(resolveLocale('system', locale())))
}
