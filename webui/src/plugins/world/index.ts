import type { ToolPlugin } from '../types'

export const world: ToolPlugin = {
  id: 'world',
  title: 'World places and routes',
  description: 'Leave the key blank for occasional Photon searches. Add a Geoapify key for regular searches and route planning. Nearby searches share your location with the provider and model only when Current location is enabled.',
  enableLabel: 'Enable world place search',
  fields: [{ name: 'apiKey', type: 'password', label: 'Geoapify API key (optional)' }],
  test: {
    label: 'Test place search',
    async run(config, signal) {
      const { createWorldTools } = await import('./tools.js')
      const [search] = createWorldTools(config)
      const { content } = await search.execute('test', { category: 'restaurant', center: [2.2945, 48.8584], limit: 1 }, signal)
      if (!JSON.parse(content[0].text).places.length) throw new Error('No places found for the test search.')
      return String(config.apiKey || '').trim() ? 'Geoapify place search is available.' : 'Photon place search is available.'
    },
  },
  async createTools(config, getPosition, sources) {
    const { createWorldTools } = await import('./tools.js')
    return createWorldTools(config, getPosition, sources)
  },
}
