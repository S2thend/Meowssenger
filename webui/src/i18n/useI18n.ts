import { createContext, useContext } from 'react'
import { feedback, translate, type Locale, type LanguagePreference, type MessageKey } from './messages'

export const LanguageContext = createContext<{
  locale: Locale
  preference: LanguagePreference
  setPreference: (next: LanguagePreference) => void
} | null>(null)

export function useI18n() {
  const language = useContext(LanguageContext)
  if (!language) throw new Error('Missing language provider')
  return {
    ...language,
    t: (key: MessageKey, values?: Record<string, string | number>) => translate(language.locale, key, values),
    feedback: (message: string) => feedback(language.locale, message),
  }
}
