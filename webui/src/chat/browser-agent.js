import { agentLoopContinue } from './pi/agent-loop.js'
import { deepSeekPdfReferences } from './deepseek-files.js'
import { modelStream } from './model-stream.js'
import { recordMessage, replayMessages } from './transcript.ts'
import { MapSources } from './map.ts'
import { artifactTools } from './artifacts.ts'
import { pluginTools } from '../plugins/index.ts'
import { getMaxRoundsPerReply, readOtherTools } from './settings.ts'
import { connectMcp } from './mcp-client.js'

export async function* runAgent(history, model, mcp, signal, maxTokens, persistFileRefs = false, reportUploadProgress, voiceCall = false) {
  const maxRoundsPerReply = getMaxRoundsPerReply(model.maxRoundsPerReply)
  const connection = await connectMcp(mcp, signal)
  try {
    const pdfRefs = await deepSeekPdfReferences(history, model, signal, persistFileRefs, reportUploadProgress)
    reportUploadProgress?.(null)
    const images = history.flatMap(message => message.parts.filter(part => part.type === 'attachment' && !part.payload.omitted &&
      (part.payload.mime.startsWith('image/') || (part.payload.mime === 'text/plain' && /\.svg$/i.test(part.payload.name)))))
    const imageLabel = images.length > 1 ? images.length + ' images' : images[0]?.payload.name
    const messages = replayMessages(history, model, pdfRefs)
    let runs = 0
    const sources = new MapSources()
    const tools = maxTokens ? connection.tools : [...connection.tools, ...artifactTools(history, sources), ...await pluginTools(readOtherTools(), sources)]
    const systemPrompt = '你是花卷，说话温柔俏皮，偶尔在合适的时候轻轻带一句「喵」。' +
      (voiceCall ? '现在正在语音通话。先用一句短句直接回答，接着按需补充。用简短自然的口语，避免表格和复杂排版。' : '')
    const loop = agentLoopContinue({ messages, tools, systemPrompt }, { model, convertToLlm: m => m }, signal,
      (target, context, options) => modelStream(target, context, { ...options, voiceCall, maxTokens, imageLabel, reportUploadProgress, roundLimitReached: ++runs > maxRoundsPerReply ? maxRoundsPerReply : undefined }))
    for await (const event of loop) {
      if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') yield { type: 'text_delta', text: event.assistantMessageEvent.delta }
      if (event.type === 'message_end' && ['error','aborted'].includes(event.message.stopReason)) {
        throw new Error(event.message.errorMessage || 'Model request failed')
      }
      if (event.type === 'message_end') {
        const message = recordMessage(event.message, model)
        sources.add(message)
        yield { type: 'message', message, naturalEnd: event.message.naturalEnd === true }
      }
    }
  } finally { await connection.close() }
}
