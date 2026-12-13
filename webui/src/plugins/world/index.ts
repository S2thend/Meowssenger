import type { ToolPlugin } from '../types'

export const world: ToolPlugin = {
  id: 'world',
  enabledByDefault: true,
  title: 'World places and routes',
  description: 'Outside mainland China. Enabled by default for occasional noncommercial use with Photon, OSRM, Valhalla and Transitous. A Geoapify key makes it the default. A custom MOTIS server overrides transit. Queries share addresses or coordinates with the service and model. GPS requires Current location.',
  enableLabel: 'Enable world places and routes',
  fields: [
    { name: 'apiKey', type: 'password', label: 'Geoapify API key (optional)' },
    { name: 'motisUrl', type: 'text', label: 'MOTIS server root (optional, without /api)' },
  ],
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
