import type { ToolPlugin } from '../types'

export const amap: ToolPlugin = {
  id: 'amap',
  enabledByDefault: true,
  title: 'Amap places and directions',
  description: 'Mainland China. Enabled by default. Add an Amap Web Service key for place searches and route planning. Map previews with verified coordinates work without a key. Current location is optional.',
  enableLabel: 'Enable place search and route planning',
  fields: [{ name: 'apiKey', type: 'password', label: 'Amap Web Service API key', requiredForTools: true }],
  test: {
    label: 'Test place search',
    async run(config, signal) {
      const apiKey = String(config.apiKey || '').trim()
      if (!apiKey) throw new Error('Enter an Amap Web Service API key.')
      const { testPlaceSearch } = await import('./tools.js')
      await testPlaceSearch(apiKey, signal)
      return 'Amap place search is available.'
    },
  },
  async createTools(config, getPosition) {
    const { createTools } = await import('./tools.js')
    return createTools(config, getPosition)
  },
}
