import { configKeys, configurationSnapshot, type Configuration } from './localUsers.ts'
import { passwordKey, seal, unseal } from './accountDB.ts'
import { validateAsr, validateMcp, validateModelPreferences, type AsrSettings, type McpSettings, type ModelSettings } from './settings.ts'
import { plugins } from '../plugins/index.ts'
import { decodeAttachmentData } from './attachments.ts'
import { validatePrompts } from './systemPrompts.ts'

// Only encrypted settings travel through the clipboard. The independent code
// stays on screen and is never saved in user preferences or the transfer.
const prefix = 'Meowssenger-Settings-v1.'
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const iterations = 600000
const invalid = 'Invalid or unsupported settings transfer.'
const wrongCode = 'Check the transfer code and the copied settings.'
export const maxTransferLength = 2 * 1024 * 1024
const assertValid: (condition: unknown) => asserts condition = condition => {
  if (!condition) throw new Error(invalid)
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function parse(text: string) {
  return JSON.parse(text, (key, value: unknown) => {
    assertValid(!['__proto__', 'constructor', 'prototype'].includes(key))
    return value
  })
}
function base64(bytes: Uint8Array) {
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(raw)
}

function validateTools(raw: string, endpoints: Set<string>) {
  const parsed = parse(raw)
  const settings = parsed?.version === 2 ? parsed.plugins : parsed
  assertValid(object(settings))
  for (const [name, config] of Object.entries(settings)) {
    const plugin = plugins.find(item => item.id === name)
    assertValid(plugin && object(config) && typeof config.enabled === 'boolean')
    for (const [key, value] of Object.entries(config)) {
      if (key === 'enabled') continue
      assertValid(plugin.fields.some(field => field.name === key) && typeof value === 'string')
      if (key === 'motisUrl' && value) {
        const url = new URL(value)
        assertValid(!url.username && !url.password && !url.search && !url.hash && (url.protocol === 'https:' ||
          (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))))
        endpoints.add(url.origin)
      }
    }
  }
  return { history: !object(settings.history) || settings.history.enabled !== false,
    location: object(settings.location) && settings.location.enabled === true }
}

function validateModel(raw: string, endpoints: Set<string>) {
  const input: ModelSettings = parse(raw)
  const speech = input.speech
  if (speech !== undefined) {
    const modes = ['off', 'shared', 'separate']
    assertValid(modes.includes(speech.input) && modes.includes(speech.output) &&
      typeof speech.autoRead === 'boolean' && ['stella', 'tide'].includes(speech.voice) &&
      [speech.asr.model, speech.asr.apiKey, speech.asr.endpoint, speech.tts.apiKey, speech.tts.endpoint].every(v => typeof v === 'string') &&
      [speech.sharedVoice, speech.sharedAsrModel, speech.sharedTtsModel].every(v => v === undefined || typeof v === 'string') &&
      [speech.acousticInterrupt, speech.reviewInterrupt].every(v => v === undefined || typeof v === 'boolean'))
  }
  const model = validateModelPreferences(input)
  if (model.baseUrl) endpoints.add(new URL(model.baseUrl).origin)
  if (model.speech?.input === 'separate') endpoints.add(new URL(model.speech.asr.endpoint).origin)
  if (model.speech?.output === 'separate') endpoints.add(new URL(model.speech.tts.endpoint).origin)
  return JSON.stringify(model)
}

// Validate before writing and only show origins, never tokens, headers or URL queries.
function inspectConfiguration(input: unknown) {
  try {
    assertValid(object(input) && Object.keys(input).length === configKeys.length)
    for (const key of configKeys) assertValid(input[key] === null || typeof input[key] === 'string')
    const values = { ...input } as Configuration
    const language = values['meow-language']
    const theme = values['meow-theme']
    assertValid(language === null || ['system', 'en', 'zh-CN'].includes(language))
    assertValid(theme === null || ['light', 'dark'].includes(theme))
    const endpoints = new Set<string>()
    const port = values['meow-model-port']
    assertValid(port === null || port === '' || (/^\d{1,5}$/.test(port) && Number(port) <= 65535))
    const prompts = values['meow-settings-v1-prompts']
    if (prompts !== null) values['meow-settings-v1-prompts'] = JSON.stringify(validatePrompts(parse(prompts)))
    const model = values['meow-settings-v1-model']
    if (model !== null) values['meow-settings-v1-model'] = validateModel(model, endpoints)
    else if (port || values['meow-model-id']) endpoints.add('http://localhost:' + (port || '9070'))
    const asr = values['meow-settings-v1-asr']
    if (asr !== null) {
      const normalized = validateAsr(parse(asr) as AsrSettings)
      if (normalized.endpoint) endpoints.add(new URL(normalized.endpoint).origin)
      values['meow-settings-v1-asr'] = JSON.stringify(normalized)
    }
    const tools = values['meow-settings-v1-tools']
    const access = tools === null ? { history: true, location: false } : validateTools(tools, endpoints)
    const mcp = values['meow-settings-v1-mcp']
    const servers = mcp === null ? [] : Object.values(validateMcp(parse(mcp) as McpSettings).mcpServers)
    const remote = servers.filter(server => server.type !== 'clock')
    for (const server of remote) endpoints.add(new URL(server.url!).origin)
    return { values, endpoints: [...endpoints], enabledServers: remote.filter(server => server.enabled !== false).length, ...access }
  } catch { throw new Error(invalid) }
}

export async function exportSettings() {
  const { values, signal } = await configurationSnapshot()
  const validated = inspectConfiguration(values)
  const bytes = new TextEncoder().encode(JSON.stringify(validated.values))
  const code = Array.from(crypto.getRandomValues(new Uint8Array(12)), n => alphabet[n % alphabet.length]).join('')
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await passwordKey(code, salt, iterations)
  try {
    signal.throwIfAborted()
    const { nonce, ciphertext } = seal(key, prefix, bytes)
    const packed = new Uint8Array(salt.length + nonce.length + ciphertext.length)
    packed.set(salt)
    packed.set(nonce, 16)
    packed.set(ciphertext, 28)
    const text = prefix + base64(packed)
    if (text.length > maxTransferLength) throw new Error('Settings are too large for clipboard transfer.')
    return { text, code: code.match(/.{4}/g)!.join('-') }
  } finally { key.fill(0); bytes.fill(0) }
}

export function readTransferText(text: string) {
  const trimmed = text.trim()
  assertValid(trimmed.startsWith(prefix) && trimmed.length <= maxTransferLength && trimmed.length > prefix.length + 60)
  return trimmed
}
export async function previewSettings(text: string, transferCode: string) {
  const { values: previous, signal, replace } = await configurationSnapshot()
  const encoded = readTransferText(text).slice(prefix.length)
  const code = transferCode.toUpperCase().replace(/[\s-]/g, '')
  if (code.length !== 12 || [...code].some(c => !alphabet.includes(c))) throw new Error(wrongCode)
  let packed: Uint8Array<ArrayBuffer>
  try { packed = decodeAttachmentData(encoded) } catch { throw new Error(invalid) }
  assertValid(packed.length > 44 && base64(packed) === encoded)
  const key = await passwordKey(code, packed.slice(0, 16), iterations)
  let input: unknown
  try {
    const data = unseal(key, prefix, { nonce: packed.subarray(16, 28), ciphertext: packed.subarray(28) })
    try { input = parse(new TextDecoder().decode(data)) } finally { data.fill(0) }
  } catch { throw new Error(wrongCode) }
  finally { key.fill(0) }
  signal.throwIfAborted()
  // Older v1 transfers predate system prompts. Keep the recipient's prompts in that case.
  if (object(input) && !Object.hasOwn(input, 'meow-settings-v1-prompts')) {
    input['meow-settings-v1-prompts'] = previous['meow-settings-v1-prompts']
  }
  const { values, ...summary } = inspectConfiguration(input)
  const changed = configKeys.some(name => previous[name] !== values[name])
  return { ...summary, changed, apply: () => replace(values) }
}
