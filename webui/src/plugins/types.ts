import type { MapSources } from '../chat/map.ts'
import type { MessageKey } from '../i18n/messages'

export interface PluginConfig {
  enabled: boolean
  [key: string]: string | boolean
}
export type PluginSettings = Record<string, PluginConfig>
export type GetPosition = (signal: AbortSignal) => Promise<GeolocationPosition>

export interface PluginTool {
  name: string
  description: string
  parameters: Record<string, unknown>
  execute(id: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{
    content: { type: 'text'; text: string }[]
    details: Record<string, unknown>
  }>
}

export interface ToolPlugin {
  id: string
  title: MessageKey
  description: MessageKey
  enableLabel: MessageKey
  enabledByDefault?: boolean
  fields: ReadonlyArray<{
    name: string
    label: MessageKey
    type: 'text' | 'password'
    requiredForTools?: boolean
  }>
  test?: {
    label: MessageKey
    run(config: PluginConfig, signal: AbortSignal): Promise<MessageKey>
  }
  createTools?(config: PluginConfig, getPosition?: GetPosition, sources?: MapSources): Promise<PluginTool[]>
}
