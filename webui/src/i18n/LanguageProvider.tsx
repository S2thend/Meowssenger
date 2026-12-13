import { readPreference as readStored, writePreference } from '../chat/localUsers'
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { LanguageContext } from './useI18n'
import { resolveLocale, translate, type LanguagePreference } from './messages'

const storageKey = 'meow-language'
function readPreference(): LanguagePreference {
  try {
    const saved = readStored(storageKey)
    if (saved === 'en' || saved === 'zh-CN') return saved
  } catch { /* Browser storage is optional. */ }
  return 'system'
}
const browserLanguages = () => navigator.languages?.length ? navigator.languages : [navigator.language]

export default function LanguageProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState(readPreference)
  const [languages, setLanguages] = useState(browserLanguages)
  const locale = resolveLocale(preference, languages)
  useLayoutEffect(() => {
    document.documentElement.lang = locale
    document.title = translate(locale, 'Meowssenger')
  }, [locale])
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setPreference(readPreference())
    }
    const onLanguage = () => setLanguages(browserLanguages())
    window.addEventListener('storage', sync)
    window.addEventListener('languagechange', onLanguage)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('languagechange', onLanguage)
    }
  }, [])
  function choose(next: LanguagePreference) {
    setPreference(next)
    void writePreference(storageKey, next).catch(() => {})
  }
  return <LanguageContext.Provider value={{ locale, preference, setPreference: choose }}>{children}</LanguageContext.Provider>
}
