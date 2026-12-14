import type { MapSources } from '../chat/map.ts'
import { world } from './world/index.ts'
import { amap } from './amap/index.ts'
import { currentPosition, locationPlugin } from './location/index.ts'
import type { PluginSettings, ToolPlugin } from './types'

export const plugins: readonly ToolPlugin[] = [
  { id: 'autoSuggest', title: 'Auto-suggest', enableLabel: 'Enable auto-suggest',
    description: 'After the second exchange, use a separate model request after each reply to suggest what to say next. The recap and suggestion appear only in the composer.',
    fields: [] },
  { id: 'history', title: 'Chat history search', enableLabel: 'Allow the assistant to search saved chats', enabledByDefault: true,
    description: 'On request, the model can retrieve excerpts from other chats in this project. Outside projects it can search only unfiled chats. Temporary chats have no access.',
    fields: [] },
  amap, world, locationPlugin,
]

export function withPluginDefaults(stored: PluginSettings): PluginSettings {
  const settings = { ...stored }
  for (const plugin of plugins) {
    const defaults = Object.fromEntries(plugin.fields.map(field => [field.name, '']))
    const saved = stored[plugin.id]
    const enabled = typeof saved?.enabled === 'boolean' ? saved.enabled : plugin.enabledByDefault === true
    settings[plugin.id] = { ...defaults, ...saved, enabled }
  }
  return settings
}

export function validatePluginSettings(input: PluginSettings): PluginSettings {
  const settings = withPluginDefaults(input)
  for (const plugin of plugins) {
    const config = settings[plugin.id]
    for (const field of plugin.fields) {
      const value = config[field.name]
      config[field.name] = typeof value === 'string' ? value.trim() : ''
    }
  }
  return settings
}

// The agent supplies its per-reply map references. Reading plugin defaults on
// the welcome screen must not pull in map parsing and schema validation.
export async function pluginTools(settings: PluginSettings, sources?: MapSources) {
  const enabled = plugins.filter(plugin => {
    const config = settings[plugin.id]
    // Amap can be enabled before a key is entered. Keep live tools out of
    // the model request until ready, without blocking unrelated settings.
    return config?.enabled && plugin.fields.every(field => {
      const value = config[field.name]
      return !field.requiredForTools || (typeof value === 'string' && value.trim().length > 0)
    })
  })
  const getPosition = enabled.includes(locationPlugin) ? currentPosition : undefined
  return (await Promise.all(enabled.map(plugin => plugin.createTools?.(settings[plugin.id], getPosition, sources) ?? []))).flat()
}
