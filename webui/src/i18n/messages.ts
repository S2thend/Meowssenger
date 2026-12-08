import { zhCN } from './zh-CN.ts'

export type Locale = 'en' | 'zh-CN'
export type LanguagePreference = 'system' | Locale
export type MessageKey = keyof typeof zhCN

export function resolveLocale(preference: LanguagePreference, languages: readonly string[]): Locale {
  if (preference !== 'system') return preference
  for (const language of languages) {
    if (/^zh(?:-|$)/i.test(language)) return 'zh-CN'
    if (/^en(?:-|$)/i.test(language)) return 'en'
  }
  return 'en'
}

export function translate(locale: Locale, key: MessageKey, values?: Record<string, string | number>): string {
  const template = locale === 'zh-CN' ? zhCN[key] : key
  return values ? template.replace(/\{(\w+)\}/g, (token, name) => String(values[name] ?? token)) : template
}

// Transport and validation errors also serve non-UI callers. Match only the
// application's own message formats and preserve details returned by providers.
const diagnosticKeys = [
  'The model exceeded {limit} tool rounds for this reply.',
  'The browser could not reach {origin}. Check the endpoint, HTTPS and its CORS settings.',
  'The browser could not reach {origin}. Check the endpoint and its CORS settings.',
  'Enter a valid {field}', '{field} must be an HTTP(S) URL without embedded credentials or a fragment',
  'This HTTPS page needs an HTTPS {field}', '{name} server URL',
  '{name}: a browser needs a Streamable HTTP or SSE endpoint. Local commands and stdio are unsupported.',
  '{name}: enabled must be true or false', '{name}: headers must be a JSON object of strings',
  'Unsupported MCP version {version}', 'Could not upload PDF "{name}" to the configured Files API: {detail}',
] as const satisfies readonly MessageKey[]

const diagnostics = diagnosticKeys.map(key => {
  const pattern = key.split(/(\{\w+\})/).map(part => part.startsWith('{')
    ? '(?<' + part.slice(1, -1) + '>.+)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')
  return { key, pattern: new RegExp('^' + pattern + '$', 's') }
})

export function feedback(locale: Locale, message: string): string {
  if (locale === 'en') return message
  if (Object.hasOwn(zhCN, message)) return translate(locale, message as MessageKey)
  for (const { key, pattern } of diagnostics) {
    const values = pattern.exec(message)?.groups
    if (values) {
      if (values.field) values.field = feedback(locale, values.field)
      if (values.detail) values.detail = feedback(locale, values.detail)
      return translate(locale, key, values)
    }
  }
  return message
}
