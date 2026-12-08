import type { ToolPlugin } from '../types'

export const amap: ToolPlugin = {
  id: 'amap',
  title: 'Amap route planner',
  description: 'Compare travel times and look up public transit transfers in chat.',
  enableLabel: 'Enable route planning',
  fields: [{ name: 'apiKey', type: 'password', label: 'Amap Web Service API key', requiredMessage: 'Enter an Amap Web Service API key.' }],
  async createTools(config) {
    const { createTools } = await import('./tools.js')
    return createTools(config)
  },
}
