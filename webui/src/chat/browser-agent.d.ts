import type { ModelSettings, McpSettings } from './settings'
import type { ReportPdfProgress } from './pdf-upload'
import type { Message } from './types'
export function runAgent(history: Message[], model: ModelSettings, mcp: McpSettings, signal: AbortSignal, maxTokens?: number, persistFileRefs?: boolean, reportPdfProgress?: ReportPdfProgress): AsyncGenerator<{ type: 'text_delta'; text: string } | { type: 'message'; message: Message }>
