import { readModel, readMcp, validateModel, validateMcp, type ModelSettings } from './settings'
import type { ReportUploadProgress } from './upload-progress'
import { textParts, type Message, type Project } from './types'

export async function* streamReply(messages: Message[], signal: AbortSignal, persistFileRefs: boolean, reportUploadProgress: ReportUploadProgress, voiceCall = false, workspace?: { chatId: string; project?: Project }) {
  const model = validateModel(readModel())
  const { runAgent } = await import('./browser-agent.js')
  yield* runAgent(messages, model, validateMcp(readMcp()), signal, undefined, persistFileRefs, reportUploadProgress, voiceCall, workspace)
}

export async function testModel(value: ModelSettings, signal: AbortSignal) {
  const model = validateModel(value)
  const { runAgent } = await import('./browser-agent.js')
  const messages: Message[] = [{ type: 'user', parts: textParts('Reply with OK.'), created_time: Date.now() }]
  for await (const text of runAgent(messages, model, { mcpServers: {} }, AbortSignal.any([signal, AbortSignal.timeout(30000)]), 32)) {
    void text
  }
}
