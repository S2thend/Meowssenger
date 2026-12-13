import type { GetPosition, PluginConfig, PluginTool } from '../types'
import type { MapSources } from '../../chat/map'
export function createWorldTools(config: PluginConfig, getPosition?: GetPosition, sources?: MapSources): PluginTool[]
