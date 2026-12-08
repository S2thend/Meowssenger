import { amap } from './amap/index.ts'
import { locationPlugin } from './location/index.ts'
import type { PluginSettings, ToolPlugin } from './types'

export const plugins: readonly ToolPlugin[] = [amap, locationPlugin]

export function withPluginDefaults(stored: PluginSettings): PluginSettings {
  const settings = { ...stored }
  for (const plugin of plugins) {
    const defaults = Object.fromEntries(plugin.fields.map(field => [field.name, '']))
    settings[plugin.id] = { ...defaults, ...stored[plugin.id], enabled: stored[plugin.id]?.enabled === true }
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
      if (config.enabled && field.requiredMessage && !config[field.name]) throw new Error(field.requiredMessage)
    }
  }
  return settings
}

export async function pluginTools(settings: PluginSettings) {
  const enabled = plugins.filter(plugin => {
    const config = settings[plugin.id]
    return config?.enabled && plugin.fields.every(field => !field.requiredMessage || config[field.name])
  })
  return (await Promise.all(enabled.map(plugin => plugin.createTools(settings[plugin.id])))).flat()
}
