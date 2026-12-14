import { readModel, readMcp, validateModel, validateMcp, type ModelSettings } from './settings.ts'
import type { ReportUploadProgress } from './upload-progress'
import { errorMessage, textParts, type Message, type Project } from './types.ts'
import type { ReplyIdentity } from './browser-agent.js'

export function prepareReply(identity: ReplyIdentity) {
  return { model: validateModel(readModel()), mcp: validateMcp(readMcp()), identity }
}

export async function* streamReply(messages: Message[], signal: AbortSignal, persistFileRefs: boolean, reportUploadProgress: ReportUploadProgress,
  setup: ReturnType<typeof prepareReply>, voiceCall = false, workspace?: { chatId: string; project?: Project }) {
  const { runAgent } = await import('./browser-agent.js')
  yield* runAgent(messages, setup.model, setup.mcp, signal, undefined, persistFileRefs, reportUploadProgress, voiceCall, workspace, setup.identity)
}

// Providers sometimes echo all or part of the submitted key on failure.
// Give every connection form the same local, actionable error instead.
function testFailure(cause: unknown) {
  const message = errorMessage(cause)
  switch (/^HTTP (\d{3})\b/.exec(message)?.[1]) {
    case '401':
    case '403': return 'Access denied. Check the provider, API key and model permissions.'
    case '402': return 'Check your balance with the provider before trying again.'
    case '400':
    case '404':
    case '422': return 'Check the API base URL and model ID for this provider.'
    case '429': return 'Request limit reached. Check your quota or try again later.'
  }
  if (/^HTTP 5\d\d\b/.test(message)) return 'The model service is unavailable. Try again later.'
  if (message.startsWith('The browser could not reach ')) return 'Cannot reach the model. Check the address, network and CORS settings.'
  if (message === 'The model endpoint did not return a streaming API response. Check the API base URL.') return message
  return 'Connection failed. Check the provider, key and network, then try again.'
}

export async function testModel(value: ModelSettings, signal: AbortSignal) {
  const model = validateModel(value)
  const { runAgent } = await import('./browser-agent.js')
  const messages: Message[] = [{ type: 'user', parts: textParts('Reply with OK.'), created_time: Date.now() }]
  let replied = false
  const deadline = AbortSignal.timeout(30000)
  try {
    for await (const event of runAgent(messages, model, { mcpServers: {} }, AbortSignal.any([signal, deadline]), 32)) {
      if (event.type === 'message' && event.message.type === 'bot') replied = true
    }
  } catch (cause) {
    signal.throwIfAborted()
    throw new Error(deadline.aborted ? 'The connection test timed out. Check your network and try again.' : testFailure(cause))
  }
  if (!replied) throw new Error('The model did not return a reply.')
}
