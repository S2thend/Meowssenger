import { agentLoopContinue } from './pi/agent-loop.js'
import { deepSeekPdfReferences } from './deepseek-files.js'
import { modelStream } from './model-stream.js'
import { recordMessage, replayMessages } from './transcript.ts'
import { connectMcp } from './mcp-client.js'

export async function* runAgent(history, model, mcp, signal, maxTokens, persistFileRefs = false, reportPdfProgress) {
  const connection = await connectMcp(mcp, signal)
  try {
    const pdfRefs = await deepSeekPdfReferences(history, model, signal, persistFileRefs, reportPdfProgress)
    reportPdfProgress?.(null)
    const messages = replayMessages(history, model, pdfRefs)
    let runs = 0
    const loop = agentLoopContinue({ messages, tools: connection.tools }, { model, convertToLlm: m => m }, signal,
      (target, context, options) => modelStream(target, context, { ...options, maxTokens, overLimit: ++runs > 16 }))
    for await (const event of loop) {
      if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') yield { type: 'text_delta', text: event.assistantMessageEvent.delta }
      if (event.type === 'message_end' && ['error','aborted'].includes(event.message.stopReason)) {
        throw new Error(event.message.errorMessage || 'Model request failed')
      }
      if (event.type === 'message_end') yield { type: 'message', message: recordMessage(event.message, model) }
    }
  } finally { await connection.close() }
}
