import type { PluginTool } from '../plugins/types'
import { providerPreset } from './providers.ts'
import { readAsr, readModel, readOtherTools, speechPreferences } from './settings.ts'
import { checkSettingsGrant, settingsGrant } from './settingsAccess.ts'
import { requestSchema, requestToolName, settingsRequest, statusToolName, type SettingsRequest } from './settingsRequests.ts'

// Only the exact object returned by this tool in this run can open a card.
// Plain chat text, MCP responses and deserialized history never have this identity.
const live = new WeakMap<object, SettingsRequest>()
export function takeSettingsRequest(details: object | undefined) {
  if (!details) return
  const request = live.get(details)
  live.delete(details)
  return request
}

function status() {
  const model = readModel()
  const preset = providerPreset(model.provider)
  const voice = speechPreferences(model, readAsr())
  return {
    canShareChatKey: !!(preset && model.apiKey),
    voiceInput: voice.input !== 'off', readAloud: voice.output !== 'off', autoRead: voice.output !== 'off' && voice.autoRead,
    imagesAvailable: !!preset?.images, imagesEnabled: model.imageGeneration?.enabled === true,
    autoSuggest: readOtherTools().autoSuggest.enabled === true,
  }
}

export function settingsTools(grant?: string): PluginTool[] {
  if (!grant || grant !== settingsGrant()) return []
  let offered = false
  return [{
    name: statusToolName,
    description: 'Only when the user asks about app settings, read basic capability and enabled/disabled flags. Never ask for credentials in chat.',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    async execute(_id, _args, signal) {
      signal.throwIfAborted()
      checkSettingsGrant(grant)
      let flags
      try { flags = status() } catch { throw new Error('Settings status unavailable.') }
      return { content: [{ type: 'text', text: JSON.stringify(flags) }], details: {} }
    },
  }, {
    name: requestToolName,
    description: 'Only when the user asks to change app settings, offer one local confirmation form. No changes are made by the tool. Never request secrets in chat. Use only relevant optional suggestions: voice (enabled for calls, input, output, autoRead, voice), model (provider), cats (defaultCat or user-entered shared instructions), appearance (theme, language), images (enabled), tools (autoSuggest). Custom endpoints and permissions require manual settings.',
    parameters: requestSchema,
    async execute(_id, args, signal) {
      signal.throwIfAborted()
      checkSettingsGrant(grant)
      const request = settingsRequest(args)
      if (!request) throw new Error('Unsupported settings request. Use one section and only its allowed options.')
      if (offered) throw new Error('One settings form per reply. Wait for the user.')
      offered = true
      const details = {}
      live.set(details, request)
      return { content: [{ type: 'text', text: 'A local form was offered. Only the user can confirm it. Do not claim any setting changed or request credentials.' }], details }
    },
  }]
}
