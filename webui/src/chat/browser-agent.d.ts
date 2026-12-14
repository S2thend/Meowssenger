import type { ModelSettings, McpSettings } from './settings'
import type { ReportUploadProgress } from './upload-progress'
import type { Message, Project } from './types'
export function runAgent(history: Message[], model: ModelSettings, mcp: McpSettings, signal: AbortSignal, maxTokens?: number, persistFileRefs?: boolean, reportUploadProgress?: ReportUploadProgress, voiceCall?: boolean, workspace?: { chatId: string; project?: Project }): AsyncGenerator<{ type: 'text_delta'; text: string; assistantName?: string } | { type: 'message'; message: Message; naturalEnd: boolean }>
