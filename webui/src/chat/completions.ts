import { readModel, readMcp, validateModel, validateMcp, type ModelSettings } from './settings'
import type { ReportUploadProgress } from './upload-progress'
import { textParts, type Message, type Project } from './types'
import type { ReplyIdentity } from './browser-agent.js'

export function prepareReply(identity: ReplyIdentity) {
  return { model: validateModel(readModel()), mcp: validateMcp(readMcp()), identity }
}

export async function* streamReply(messages: Message[], signal: AbortSignal, persistFileRefs: boolean, reportUploadProgress: ReportUploadProgress,
  setup: ReturnType<typeof prepareReply>, voiceCall = false, workspace?: { chatId: string; project?: Project }) {
  const { runAgent } = await import('./browser-agent.js')
  yield* runAgent(messages, setup.model, setup.mcp, signal, undefined, persistFileRefs, reportUploadProgress, voiceCall, workspace, setup.identity)
}

export async function testModel(value: ModelSettings, signal: AbortSignal) {
  const model = validateModel(value)
  const { runAgent } = await import('./browser-agent.js')
  const messages: Message[] = [{ type: 'user', parts: textParts('Reply with OK.'), created_time: Date.now() }]
  let replied = false
  for await (const event of runAgent(messages, model, { mcpServers: {} }, AbortSignal.any([signal, AbortSignal.timeout(30000)]), 32)) {
    if (event.type === 'message' && event.message.type === 'bot') replied = true
  }
  if (!replied) throw new Error('The model did not return a reply.')
}
