import type { GetPosition, PluginConfig, PluginTool } from '../types'
export function testPlaceSearch(apiKey: string, signal: AbortSignal): Promise<void>
export function createTools(config: PluginConfig, getPosition?: GetPosition): PluginTool[]
