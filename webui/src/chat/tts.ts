import { browserFetch, checkResponse } from './events.js'
import { messageText, type Message } from './types.ts'
import type { replyTts } from './settings'

export type TtsConnection = NonNullable<ReturnType<typeof replyTts>>

export function spokenText(message: Message) {
  return message.type === 'bot' ? messageText(message).replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').trim() : ''
}

// A UTF-8 byte budget also leaves room for escaped text in the 64 KiB JSON body.
export function* speechChunks(text: string) {
  const encoder = new TextEncoder()
  let chunk = ''
  let bytes = 0
  for (const segment of text.match(/[^。！？.!?\n]+[。！？.!?\n]*|[。！？.!?\n]+/gu) || []) {
    const length = encoder.encode(segment).length
    if (chunk && bytes + length > 9500) {
      if (chunk.trim()) yield chunk.trim()
      chunk = ''
      bytes = 0
    }
    if (length <= 9500) {
      chunk += segment
      bytes += length
    } else {
      for (const character of segment) {
        const size = encoder.encode(character).length
        if (bytes + size > 9500) {
          if (chunk.trim()) yield chunk.trim()
          chunk = ''
          bytes = 0
        }
        chunk += character
        bytes += size
      }
    }
  }
  if (chunk.trim()) yield chunk.trim()
}

export async function synthesize(text: string, settings: TtsConnection, signal: AbortSignal) {
  if (settings.transport === 'realtime') throw new Error('Invalid TTS response.')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (settings.apiKey) headers.Authorization = 'Bearer ' + settings.apiKey
  const response = await browserFetch(settings.endpoint, {
    method: 'POST', headers, signal,
    body: JSON.stringify(settings.transport === 'speech'
      ? { model: settings.model, input: text, voice: settings.voice, response_format: settings.format }
      : { text, voice_id: settings.voice, format: 'wav', filter_markdown: true }),
  })
  await checkResponse(response)
  return response.arrayBuffer()
}
