import type { ModelSettings, McpSettings } from './settings'
import type { ReportUploadProgress } from './upload-progress'
import type { Message } from './types'
export function runAgent(history: Message[], model: ModelSettings, mcp: McpSettings, signal: AbortSignal, maxTokens?: number, persistFileRefs?: boolean, reportUploadProgress?: ReportUploadProgress, voiceCall?: boolean): AsyncGenerator<{ type: 'text_delta'; text: string } | { type: 'message'; message: Message; naturalEnd: boolean }>
