import { readPreference as stored, writePreference, type PreferenceGuard } from './localUsers.ts'
import { useEffect, useState } from 'react'

import { validatePluginSettings, withPluginDefaults } from '../plugins/index.ts'
import type { PluginSettings } from '../plugins/types'
import { isDeepSeekAsr } from './deepseek-asr.ts'
import { defaultPromptId, validatePrompts, type PromptSettings } from './systemPrompts.ts'

import { deepSeekBaseUrl, deepSeekModelId, imagePreferences, providerPreset, providers, speechModel, transcriptionModel, voiceFor, type ImageSettings, type ProviderId } from './providers.ts'

export const defaultMaxRoundsPerReply = 160

export function getMaxRoundsPerReply(value = defaultMaxRoundsPerReply) {
  if (!Number.isSafeInteger(value) || value < 1) throw new Error('Enter a positive whole number for the round limit.')
  return value
}

export interface ModelSettings {
  maxRoundsPerReply?: number
  provider?: ProviderId
  speech?: SpeechSettings
  imageGeneration?: ImageSettings
  api: 'openai-completions' | 'anthropic-messages'
  baseUrl: string
  id: string
  apiKey: string
}
export interface ServerConfig {
  type?: 'clock' | 'sse' | 'http' | 'streamable-http'
  url?: string
  headers?: Record<string, string>
  enabled?: boolean
}
export interface McpSettings { mcpServers: Record<string, ServerConfig> }
export interface AsrSettings { endpoint: string; model: string; apiKey: string }
type Sections = { tools: PluginSettings; model: ModelSettings; mcp: McpSettings; asr: AsrSettings; prompts: PromptSettings }
type Section = keyof Sections
const key = (section: Section) => 'meow-settings-v1-' + section

function initialModel(): ModelSettings {
  const oldId = stored('meow-model-id')
  const oldPort = stored('meow-model-port')
  if (!oldId && !oldPort) return { provider: 'deepseek-official', api: 'openai-completions', baseUrl: deepSeekBaseUrl, id: deepSeekModelId, apiKey: '' }
  return { api: 'openai-completions', id: oldId || (oldPort ? 'Qwen3-0.6B-ONNX' : ''), apiKey: '',
    baseUrl: oldPort || oldId ? 'http://localhost:' + (oldPort || '9070') + '/v1' : '' }
}
export function readModel(): ModelSettings {
  const raw = stored(key('model'))
  return raw ? JSON.parse(raw) : initialModel()
}
export function readPrompts(): PromptSettings {
  const raw = stored(key('prompts'))
  return raw ? validatePrompts(JSON.parse(raw)) : { activeId: defaultPromptId, entries: [] }
}
export function readMcp(): McpSettings {
  const raw = stored(key('mcp'))
  return raw ? JSON.parse(raw) : { mcpServers: { clock: { type: 'clock' } } }
}
export function readOtherTools(): PluginSettings {
  const raw = stored(key('tools'))
  if (!raw) return withPluginDefaults({})
  const saved = JSON.parse(raw)
  if (saved.version === 2) return withPluginDefaults(saved.plugins)
  // The old form saved every plugin, even untouched disabled defaults.
  // Only migrate empty map entries in those full records. Keep configured
  // providers and all explicit opt-outs saved under the new defaults.
  if (saved.autoSuggest && saved.location && saved.amap) {
    for (const id of ['amap', 'world']) {
      const config = saved[id]
      if (config?.enabled === false && config.apiKey === '' && !config.motisUrl) config.enabled = true
    }
  }
  return withPluginDefaults(saved)
}
export function readAsr(): AsrSettings {
  const raw = stored(key('asr'))
  return raw ? JSON.parse(raw) : { endpoint: '', model: 'whisper-1', apiKey: '' }
}
function webUrl(raw: string | undefined, label: string) {
  let url: URL
  try { url = new URL(raw || '') } catch { throw new Error('Enter a valid ' + label) }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error(label + ' must be an HTTP(S) URL without embedded credentials or a fragment')
  }
  if (location.protocol === 'https:' && url.protocol === 'http:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('This HTTPS page needs an HTTPS ' + label)
  }
  return url
}
export type SpeechMode = 'off' | 'shared' | 'separate'
export interface SpeechSettings {
  input: SpeechMode
  output: SpeechMode
  asr: AsrSettings
  tts: { endpoint: string; apiKey: string }
  voice: 'stella' | 'tide'
  sharedAsrModel?: string
  sharedTtsModel?: string
  sharedVoice?: string
  autoRead: boolean
  acousticInterrupt?: boolean
  reviewInterrupt?: boolean
}
export function speechPreferences(model: ModelSettings | undefined, legacy?: AsrSettings): SpeechSettings {
  return model?.speech ?? {
    input: legacy?.endpoint ? 'separate' : 'off', output: 'off',
    asr: legacy?.endpoint ? legacy : { endpoint: deepSeekBaseUrl + '/v1/tools/asr', apiKey: '', model: 'whisper-1' },
    tts: { endpoint: deepSeekBaseUrl + '/v1/tools/tts', apiKey: '' }, voice: 'stella', autoRead: false,
  }
}
export function selectProvider(value: ModelSettings, selection: ProviderId | ModelSettings['api']): ModelSettings {
  const preset = providerPreset(selection)
  const speech = value.speech && { ...value.speech }
  if (speech) {
    delete speech.sharedAsrModel
    delete speech.sharedTtsModel
    delete speech.sharedVoice
    if (!preset) {
      if (speech.input === 'shared') speech.input = 'off'
      if (speech.output === 'shared') speech.output = 'off'
    }
  }
  if (preset) {
    const sameEndpoint = value.baseUrl.replace(/\/+$/, '') === preset.baseUrl
    return { ...value, speech, imageGeneration: undefined, provider: selection as ProviderId, api: 'openai-completions', baseUrl: preset.baseUrl,
      id: (sameEndpoint && value.id) || preset.model, apiKey: sameEndpoint ? value.apiKey : '' }
  }
  const api = selection as ModelSettings['api']
  return { ...value, speech, imageGeneration: undefined, api, provider: undefined, id: '', apiKey: '',
    baseUrl: api === 'anthropic-messages' ? 'https://api.anthropic.com' : providers['openai-official'].baseUrl }
}

export function composerAsr(model: ModelSettings | undefined, legacy?: AsrSettings): AsrSettings | undefined {
  const speech = speechPreferences(model, legacy)
  if (speech.input === 'separate') return speech.asr
  const preset = providerPreset(model?.provider)
  if (speech.input === 'shared' && model?.apiKey && preset) {
    return { endpoint: preset.asrEndpoint, model: transcriptionModel(preset, speech.sharedAsrModel), apiKey: model.apiKey }
  }
}
export function replyTts(model?: ModelSettings) {
  const speech = model?.speech
  if (!speech || speech.output === 'off') return
  const preset = providerPreset(speech.output === 'shared' ? model.provider : 'deepseek-official')
  if (!preset) return
  const tts = speechModel(preset, speech.sharedTtsModel)
  const endpoint = tts.transport === 'deepseek' ? deepSeekBaseUrl + '/v1/tools/tts'
    : preset.baseUrl + (tts.transport === 'realtime' ? '/realtime/client_secrets' : '/audio/speech')
  const connection = speech.output === 'separate' ? speech.tts : speech.output === 'shared' && model.apiKey
    ? { endpoint, apiKey: model.apiKey } : undefined
  if (!connection) return
  return { ...connection, transport: tts.transport, format: tts.format, model: tts.id,
    voice: voiceFor(tts, tts.transport === 'deepseek' ? speech.voice : speech.sharedVoice), autoRead: speech.autoRead }
}
export function validateModel(input: ModelSettings, requireOfficialKey = true): ModelSettings {
  const maxRoundsPerReply = getMaxRoundsPerReply(input.maxRoundsPerReply)
  const preset = providerPreset(input.provider)
  if (preset) {
    const apiKey = input.apiKey.trim()
    const imageGeneration = input.imageGeneration && imagePreferences(preset, input.imageGeneration)
    if ((requireOfficialKey || imageGeneration?.enabled) && !apiKey) throw new Error('Enter your ' + preset.name + ' API key.')
    const id = input.id.trim()
    if (!id) throw new Error('Enter a model ID.')
    return { maxRoundsPerReply, provider: input.provider, api: 'openai-completions', baseUrl: preset.baseUrl, id, apiKey,
      ...(imageGeneration && { imageGeneration }) }
  }
  if (input.provider) throw new Error('Set the model ID and API base URL in Settings → Models and tools.')
  if (!['openai-completions','anthropic-messages'].includes(input.api) || !input.id?.trim() || !input.baseUrl?.trim()) {
    throw new Error('Set the model ID and API base URL in Settings → Models and tools.')
  }
  const url = webUrl(input.baseUrl, 'API base URL')
  if (url.search) throw new Error('Remove the query string from the API base URL')
  const suffix = input.api === 'anthropic-messages' ? '/v1/messages' : '/chat/completions'
  url.pathname = url.pathname.replace(/\/+$/, '')
  if (url.pathname.endsWith(suffix)) url.pathname = url.pathname.slice(0, -suffix.length)
  if (input.api === 'anthropic-messages' && url.hostname === 'api.anthropic.com' && url.pathname === '/v1') url.pathname = '/'
  return { maxRoundsPerReply, api: input.api, id: input.id.trim(), apiKey: input.apiKey.trim(), baseUrl: url.href.replace(/\/+$/, '') }
}
export function modelConfigured(model?: ModelSettings) {
  if (!model) return false
  try { validateModel(model); return true } catch { return false }
}

export function validateAsr(input: AsrSettings): AsrSettings {
  const endpoint = input.endpoint.trim()
  const model = input.model.trim() || 'whisper-1'
  if (!endpoint) return { endpoint: '', model, apiKey: '' }
  const url = webUrl(endpoint, 'transcription endpoint')
  if (url.hostname === 'api.deepseek.com' && isDeepSeekAsr(url.href)) {
    if (!input.apiKey.trim()) throw new Error('Enter your DeepSeek API key to enable voice input.')
    url.pathname = '/v1/tools/asr'
  } else if (url.pathname === '/') url.pathname = '/v1/audio/transcriptions'
  else if (url.pathname.replace(/\/$/, '').endsWith('/v1')) url.pathname = url.pathname.replace(/\/$/, '') + '/audio/transcriptions'
  return { endpoint: url.href, model, apiKey: input.apiKey.trim() }
}
export function validateModelPreferences(input: ModelSettings): ModelSettings {
  const speech = input.speech
  // Standalone voice settings can also be saved before choosing a chat model.
  const needsModelKey = !speech || speech.input === 'shared' || speech.output === 'shared'
  if (speech && needsModelKey && !providerPreset(input.provider)) throw new Error('Select a supported provider to share the model key.')
  const model = speech && !input.provider && !input.id && !input.baseUrl && !input.apiKey
    ? { maxRoundsPerReply: getMaxRoundsPerReply(input.maxRoundsPerReply), api: input.api, baseUrl: '', id: '', apiKey: '' } : validateModel(input, needsModelKey)
  if (!speech) return model
  let { asr, tts } = speech
  if (speech.input === 'separate') {
    if (!asr.endpoint.trim()) throw new Error('Enter a transcription endpoint.')
    asr = validateAsr(asr)
  }
  if (speech.output === 'separate') {
    const raw = tts.endpoint.trim()
    const websocket = /^wss?:\/\//i.test(raw)
    const url = webUrl(raw.replace(/^ws(s?):\/\//i, 'http$1://'), 'speech synthesis endpoint')
    if (websocket) url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    if (url.hostname === 'api.deepseek.com' && !tts.apiKey.trim()) throw new Error('Enter the DeepSeek TTS API key.')
    tts = { endpoint: url.href, apiKey: tts.apiKey.trim() }
  }
  return { ...model, speech: { ...speech, asr, tts } }
}
export function validateMcp(input: McpSettings): McpSettings {
  if (!input?.mcpServers || typeof input.mcpServers !== 'object' || Array.isArray(input.mcpServers)) {
    throw new Error('Enter a JSON object with a mcpServers property')
  }
  for (const [name, cfg] of Object.entries(input.mcpServers)) {
    if (!name.trim() || !cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error('Enter a named MCP server object')
    if ('command' in cfg || 'args' in cfg || 'env' in cfg || 'cwd' in cfg || !['clock','http','streamable-http','sse'].includes(cfg.type ?? 'http')) {
      throw new Error(name + ': a browser needs a Streamable HTTP or SSE endpoint. Local commands and stdio are unsupported.')
    }
    if (cfg.type !== 'clock') webUrl(cfg.url, name + ' server URL')
    if (cfg.enabled !== undefined && typeof cfg.enabled !== 'boolean') throw new Error(name + ': enabled must be true or false')
    if (cfg.headers !== undefined && (!cfg.headers || typeof cfg.headers !== 'object' || Array.isArray(cfg.headers) ||
        Object.values(cfg.headers).some(v => typeof v !== 'string'))) throw new Error(name + ': headers must be a JSON object of strings')
  }
  return input
}

function load<S extends Section>(section: S) {
  const readers = { model: readModel, asr: readAsr, mcp: readMcp, tools: readOtherTools, prompts: readPrompts }
  const value = readers[section]() as Sections[S]
  return { value, revision: stored(key(section)) }
}
export async function saveSetting<S extends Section>(section: S, input: Sections[S], expectedRevision: string | null, guard?: PreferenceGuard) {
  if (stored(key(section)) !== expectedRevision) throw new Error('Settings changed in another tab. Reload before saving.')
  const validators: { [K in Section]: (v: Sections[K]) => Sections[K] } = {
    model: validateModelPreferences, mcp: validateMcp, asr: validateAsr, tools: validatePluginSettings, prompts: validatePrompts,
  }
  const value = validators[section](input)
  const name = key(section)
  const serialized = JSON.stringify(section === 'tools' ? { version: 2, plugins: value } : value)
  const temporary = await writePreference(name, serialized, expectedRevision, guard)
  return { value, revision: serialized, temporary }
}

export function useSetting<S extends Section>(section: S) {
  const [revision, setRevision] = useState(0)
  function reload() { setRevision(i => i + 1) }
  useEffect(() => {
    const refresh = (event: StorageEvent) => { if (!event.key || event.key === key(section)) setRevision(i => i + 1) }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [section])
  let error = ''
  let record: ReturnType<typeof load<S>> | null = null
  try { record = load(section) } catch { error = 'Could not read settings from browser storage.' }
  async function save(input: Sections[S], expectedRevision: string | null) {
    const result = await saveSetting(section, input, expectedRevision)
    reload()
    return result
  }
  return { record, error, save, reload, revision }
}
export type Setting<S extends Section> = ReturnType<typeof useSetting<S>>
