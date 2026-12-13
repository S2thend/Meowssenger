import type { ToolPlugin } from '../types'

export const amap: ToolPlugin = {
  id: 'amap',
  title: 'Amap places and directions',
  description: 'Find restaurants, attractions, hotels, shops and more, or compare routes. Specify a city or landmark. Enable Current location to send your position to Amap and the model for nearby searches.',
  enableLabel: 'Enable place search and route planning',
  fields: [{ name: 'apiKey', type: 'password', label: 'Amap Web Service API key', requiredMessage: 'Enter an Amap Web Service API key.' }],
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
