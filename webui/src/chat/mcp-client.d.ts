import type { McpSettings } from './settings'
export interface McpServerStatus { name: string; tools: string[]; error?: string }
export function connectMcp(config: McpSettings, signal: AbortSignal): Promise<{ servers: McpServerStatus[]; close(): Promise<unknown> }>
