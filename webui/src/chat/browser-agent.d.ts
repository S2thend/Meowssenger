import type { ModelSettings, McpSettings } from './settings'
import type { ReportUploadProgress } from './upload-progress'
import type { Message, Project } from './types'
import type { SystemPrompt } from './systemPrompts'
import type { Locale } from '../i18n/messages'
import type { SettingsRequest } from './settingsRequests'

export type ReplyIdentity = { persona: SystemPrompt; locale: Locale; questionOnly?: boolean; group?: boolean; additionalInstructions?: string; settingsGrant?: string }
export function runAgent(history: Message[], model: ModelSettings, mcp: McpSettings, signal: AbortSignal, maxTokens?: number, persistFileRefs?: boolean, reportUploadProgress?: ReportUploadProgress, voiceCall?: boolean, workspace?: { chatId: string; project?: Project }, reply?: ReplyIdentity): AsyncGenerator<{ type: 'text_delta'; text: string; assistantName?: string } | { type: 'message'; message: Message; naturalEnd: boolean; interaction?: SettingsRequest }>
