import { createContext, createMemo, useContext, type Accessor } from 'solid-js'
import { getMessages, type AppLocale, type Messages } from '@/lib/i18n'

export const LocaleContext = createContext<Accessor<AppLocale>>(() => 'en')

export function useAppLocale(): Accessor<AppLocale> {
  return useContext(LocaleContext)
}

export function useMessages(): Accessor<Messages> {
  const locale = useAppLocale()
  return createMemo(() => getMessages(locale()))
}
