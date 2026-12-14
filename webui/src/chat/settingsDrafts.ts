import { providerPreset, speechModel, voiceFor, type ProviderId } from './providers.ts'
import { selectProvider, type ModelSettings, type SpeechSettings } from './settings.ts'
import type { SettingsRequest } from './settingsRequests.ts'

export function canReuseKey(current: ModelSettings, provider: ProviderId) {
  return current.provider === provider && current.baseUrl === providerPreset(provider)?.baseUrl && !!current.apiKey
}

// Only built-in provider destinations are available to an assisted connection.
// Changing providers always requires a new key, even for a lookalike custom URL.
export function assistedConnection(current: ModelSettings, provider: ProviderId, id: string, key: string): ModelSettings {
  const preset = providerPreset(provider)
  if (!preset) throw new Error('Unsupported provider.')
  const same = canReuseKey(current, provider)
  const next = same ? current : selectProvider(current, provider)
  return { ...next, provider, api: 'openai-completions', baseUrl: preset.baseUrl, id: id.trim(),
    apiKey: key.trim() || (same ? current.apiKey : '') }
}

// A dedicated voice connection stays in the manual editor. This short form
// can only toggle the current preset's shared connection.
export function voiceDraft(current: SpeechSettings, provider: ProviderId, suggestion: SettingsRequest['suggestions'] = {}) {
  const preset = providerPreset(provider)
  if (!preset || current.input === 'separate' || current.output === 'separate') return
  const input = suggestion.input ?? suggestion.enabled ?? (current.input === 'shared')
  const output = suggestion.output ?? suggestion.enabled ??
    (suggestion.autoRead === true || !!suggestion.voice || current.output === 'shared')
  const reader = speechModel(preset, current.sharedTtsModel)
  const voice = suggestion.voice && reader.voices.includes(suggestion.voice) ? suggestion.voice
    : voiceFor(reader, reader.transport === 'deepseek' ? current.voice : current.sharedVoice)
  return {
    ...current, input: input ? 'shared' : 'off', output: output ? 'shared' : 'off',
    autoRead: output && (suggestion.autoRead ?? current.autoRead),
    ...(reader.transport === 'deepseek' ? { voice: voice as SpeechSettings['voice'] } : { sharedVoice: voice }),
  } satisfies SpeechSettings
}
