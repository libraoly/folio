import { I18nProvider as KobalteI18nProvider } from '@kobalte/core/i18n'
import type { JSX } from '@solidjs/web'

export interface I18nProviderProps {
  locale?: string
  children: JSX.Element
}

export function I18nProvider(props: I18nProviderProps) {
  return <KobalteI18nProvider locale={props.locale}>{props.children}</KobalteI18nProvider>
}
