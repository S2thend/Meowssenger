import Ajv from 'ajv'
import { providers, type ProviderId } from './providers.ts'
import type { LanguagePreference } from '../i18n/messages'

export const requestToolName = 'request_settings'
export const statusToolName = 'get_settings_status'

// The entire vocabulary accepted from a model. Text, credentials, URLs,
// permissions, labels and UI markup have no representation in this protocol.
type Suggestions = {
  enabled?: boolean
  input?: boolean
  output?: boolean
  autoRead?: boolean
  voice?: string
  provider?: ProviderId
  defaultCat?: 'huajuan' | 'momo' | 'tiaotiao'
  theme?: 'light' | 'dark'
  language?: LanguagePreference
  autoSuggest?: boolean
}
const fields = {
  voice: ['enabled', 'input', 'output', 'autoRead', 'voice'],
  model: ['provider'],
  cats: ['defaultCat'],
  appearance: ['theme', 'language'],
  images: ['enabled'],
  tools: ['autoSuggest'],
} satisfies Record<string, (keyof Suggestions)[]>
export type SettingsRequest = { section: keyof typeof fields; suggestions?: Suggestions }

const voices = [...new Set(Object.values(providers).flatMap(provider => provider.ttsModels.flatMap(model => model.voices)))]
const flag = { type: 'boolean' }
const choice = (values: string[]) => ({ type: 'string', enum: values })
export const requestSchema = {
  type: 'object', additionalProperties: false, required: ['section'],
  properties: {
    section: choice(Object.keys(fields)),
    suggestions: {
      type: 'object', additionalProperties: false,
      properties: {
        enabled: flag, input: flag, output: flag, autoRead: flag, voice: choice(voices),
        provider: choice(Object.keys(providers)), defaultCat: choice(['huajuan', 'momo', 'tiaotiao']),
        theme: choice(['light', 'dark']), language: choice(['system', 'en', 'zh-CN']), autoSuggest: flag,
      },
    },
  },
}
const validate = new Ajv().compile(requestSchema)

export function settingsRequest(input: unknown): SettingsRequest | undefined {
  if (!validate(input)) return
  const { section, suggestions } = input as SettingsRequest
  const allowed: readonly string[] = fields[section]
  if (!suggestions) return { section }
  if (Object.keys(suggestions).some(field => !allowed.includes(field))) return
  return { section, suggestions: { ...suggestions } }
}

// Preserve the tool call/result pair for replay even for rejected requests.
// Never keep arbitrary fields a model may have supplied to a local form.
export function safeToolArguments(name: string, args: Record<string, unknown>): Record<string, unknown> {
  if (name === requestToolName) return settingsRequest(args) ?? {}
  if (name === statusToolName) return {}
  return args
}
