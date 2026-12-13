// Shared credentials may only be used with these built-in destinations.
// A custom endpoint never opts in by resembling a provider URL.
export const deepSeekBaseUrl = 'https://api.deepseek.com'
export const deepSeekModelId = 'deepseek-flash'
const openAI = 'https://api.openai.com/v1'
const openRouter = 'https://openrouter.ai/api/v1'
const openAIVoices = ['marin', 'cedar', 'alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer']
const gptImages = ['gpt-image-2.5-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']
export const imageRatios = ['auto', '1:1', '3:2', '2:3'] as const
export const imageQualities = ['auto', 'low', 'medium', 'high'] as const

export interface ImageSettings {
  enabled: boolean
  model: string
  ratio: typeof imageRatios[number]
  quality: typeof imageQualities[number]
}

type SpeechModel = {
  id: string
  transport: 'deepseek' | 'realtime' | 'speech'
  format: 'wav' | 'mp3' | 'pcm'
  voices: string[]
}
interface Preset {
  name: string
  baseUrl: string
  model: string
  asrEndpoint: string
  asrModels: string[]
  ttsModels: SpeechModel[]
  images?: { endpoint: string; models: string[] }
}

export const providers = {
  'deepseek-official': {
    name: 'DeepSeek', baseUrl: deepSeekBaseUrl, model: deepSeekModelId,
    asrEndpoint: deepSeekBaseUrl + '/v1/tools/asr', asrModels: [],
    ttsModels: [{ id: '', transport: 'deepseek', format: 'wav', voices: ['stella', 'tide'] }],
  },
  'openai-official': {
    name: 'OpenAI', baseUrl: openAI, model: 'gpt-5.4-mini',
    images: { endpoint: openAI + '/images/generations', models: gptImages },
    asrEndpoint: openAI + '/audio/transcriptions', asrModels: ['gpt-transcribe'],
    ttsModels: [
      { id: 'gpt-realtime-2.1-mini', transport: 'realtime', format: 'pcm', voices: [...openAIVoices, 'verse'] },
      { id: 'gpt-4o-mini-tts', transport: 'speech', format: 'wav', voices: [...openAIVoices, 'fable', 'nova', 'onyx'] },
    ],
  },
  openrouter: {
    name: 'OpenRouter', baseUrl: openRouter, model: 'openai/gpt-5.4-mini',
    images: { endpoint: openRouter + '/images', models: [
      'google/gemini-3.1-flash-image', ...gptImages.map(id => 'openai/' + id),
      'black-forest-labs/flux.2-klein-4b', 'bytedance-seed/seedream-4.5',
    ] },
    asrEndpoint: openRouter + '/audio/transcriptions',
    asrModels: ['openai/gpt-transcribe', 'openai/whisper-large-v3-turbo', 'elevenlabs/scribe-v2'],
    ttsModels: [
      { id: 'x-ai/grok-voice-tts-1.0', transport: 'speech', format: 'mp3', voices: ['eve', 'ara', 'rex', 'sal', 'leo'] },
      { id: 'google/gemini-2.5-flash-tts', transport: 'speech', format: 'wav', voices: ['Kore', 'Puck', 'Zephyr', 'Charon', 'Aoede', 'Fenrir'] },
    ],
  },
} satisfies Record<string, Preset>

export type ProviderId = keyof typeof providers

export function providerPreset(id?: string): Preset | undefined {
  return id && Object.hasOwn(providers, id) ? providers[id as ProviderId] : undefined
}

export function supportsImageQuality(model: string) {
  return gptImages.includes(model.replace(/^openai\//, ''))
}

export function imagePreferences(preset: Preset, saved?: ImageSettings): ImageSettings | undefined {
  if (!preset.images) return
  const valid = saved && preset.images.models.includes(saved.model)
  // Never silently bill a different model if a saved choice becomes unavailable.
  return {
    enabled: !!valid && saved.enabled === true,
    model: valid ? saved.model : preset.images.models[0],
    ratio: saved && imageRatios.includes(saved.ratio) ? saved.ratio : 'auto',
    quality: valid && supportsImageQuality(saved.model) && imageQualities.includes(saved.quality) ? saved.quality : 'auto',
  }
}

export function speechModel(provider: Preset, id?: string) {
  return provider.ttsModels.find(item => item.id === id) ?? provider.ttsModels[0]
}

export function transcriptionModel(provider: Preset, id?: string) {
  return id && provider.asrModels.includes(id) ? id : provider.asrModels[0] ?? ''
}

export function voiceFor(model: SpeechModel, voice?: string) {
  return voice && model.voices.includes(voice) ? voice : model.voices[0]
}
