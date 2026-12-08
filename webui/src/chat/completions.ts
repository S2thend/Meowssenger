import type { Message } from './types'

export const CHAT_MODEL = 'Qwen3-0.6B-ONNX'

interface CompletionChunk {
  choices?: { delta?: { content?: string } }[]
  error?: { message?: string }
}

export async function* streamReply(messages: Message[], signal: AbortSignal) {
  const response = await fetch('http://localhost:9070/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: CHAT_MODEL,
      messages: messages.map(({ type, content }) => ({ role: type === 'bot' ? 'assistant' : 'user', content })),
      stream: true,
    }),
    signal,
  })
  if (!response.ok) throw new Error(`Chat request failed (HTTP ${response.status})`)
  if (!response.body) throw new Error('The chat service returned an empty response')

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      pending += value ?? ''
      const lines = pending.split('\n')
      pending = done ? '' : lines.pop() ?? ''
      for (const line of lines) {
        if (!line.startsWith('data:')) continue
        const data = line.slice(5).trim()
        if (data === '[DONE]') return
        if (!data) continue
        const chunk: CompletionChunk = JSON.parse(data)
        if (chunk.error) throw new Error(chunk.error.message ?? 'Chat service error')
        const content = chunk.choices?.[0]?.delta?.content
        if (typeof content === 'string' && content) yield content
      }
      if (done) return
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
