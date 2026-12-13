import type { TtsConnection } from './tts'

export function streamingVoiceUrl(connection: TtsConnection) {
  if (connection.transport && connection.transport !== 'deepseek') return
  const url = new URL(connection.endpoint)
  if (url.protocol !== 'wss:' && url.protocol !== 'ws:') {
    if (url.origin !== 'https://api.deepseek.com' || url.pathname.replace(/\/$/, '') !== '/v1/tools/tts') return
    url.protocol = 'wss:'
  }
  url.searchParams.set('format', 'pcm')
  url.searchParams.set('voice_id', connection.voice)
  url.searchParams.set('filter_markdown', 'true')
  return url.href
}

// Text snapshots can end in the middle of an opening tag or Markdown fence.
export function readableSnapshot(text: string) {
  return text.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .replace(/(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*(?:\n[\s\S]*?(?:\n[ \t]*\2(?=\s|$)|$)|$)/g, '$1')
    .replace(/(?:<t?h?i?n?k?|[`~]{1,2})$/i, '')
}

export function pcmBuffer(ctx: AudioContext, bytes: ArrayBuffer) {
  if (bytes.byteLength % 2) throw new Error('Invalid PCM audio frame.')
  const samples = new DataView(bytes)
  const buffer = ctx.createBuffer(1, bytes.byteLength / 2, 24000)
  const channel = buffer.getChannelData(0)
  for (let i = 0; i < channel.length; i++) channel[i] = samples.getInt16(i * 2, true) / 32768
  return buffer
}

// Each socket accepts incremental text and sends raw 24 kHz mono PCM16 frames.
// Keep the playback clock across sockets when a long answer exceeds the input limit.
export function streamSpeech(url: string, key: string, ctx: AudioContext, signal: AbortSignal,
  onEnd: (error: Error | undefined, playedAudio: boolean) => void,
  call?: { output: AudioNode; onAudio: (delayMs: number) => void }) {
  let socket: WebSocket | undefined
  let waitingForFinish = false
  let final = false
  let closed = false
  let pending = ''
  let sentChars = 0
  let sessionBytes = 0
  let playedAudio = false
  let nextPlay = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const sources = new Set<AudioBufferSourceNode>()
  const encoder = new TextEncoder()

  function end(error?: Error) {
    if (closed) return
    closed = true
    clearTimeout(timer)
    signal.removeEventListener('abort', cancel)
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null
      socket.close()
    }
    for (const source of sources) {
      source.onended = null
      source.stop()
      source.disconnect()
    }
    sources.clear()
    onEnd(error, playedAudio)
  }
  function cancel() { end() }
  function checkDone() {
    if (final && !socket && !pending && !sources.size) end()
  }

  function play(bytes: ArrayBuffer) {
    if (!bytes.byteLength) return
    const buffer = pcmBuffer(ctx, bytes)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(call?.output ?? ctx.destination)
    sources.add(source)
    source.onended = () => { source.disconnect(); sources.delete(source); checkDone() }
    if (nextPlay <= ctx.currentTime) nextPlay = ctx.currentTime + (call ? 0.015 : 0.04)
    source.start(nextPlay)
    if (!playedAudio) call?.onAudio((nextPlay - ctx.currentTime) * 1000)
    playedAudio = true
    nextPlay += buffer.duration
  }

  function connect() {
    // Browser WebSockets authenticate with the documented bearer subprotocol.
    const ws = new WebSocket(url, key ? ['tts', 'bearer.' + key] : ['tts'])
    socket = ws
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => pump()
    ws.onerror = ws.onclose = () => end(new Error('Could not connect to the TTS stream or the connection was interrupted.'))
    ws.onmessage = event => {
      try {
        if (typeof event.data !== 'string') return play(event.data)
        const message = JSON.parse(event.data)
        if (message.event !== 'finish') return
        if (message.code !== 'success' || !waitingForFinish) throw new Error(message.message || 'TTS stream ended unexpectedly.')
        ws.onclose = ws.onerror = ws.onmessage = null
        ws.close()
        socket = undefined
        waitingForFinish = false
        sessionBytes = 0
        pump()
      } catch (cause) { end(cause instanceof Error ? cause : new Error('Invalid TTS response.')) }
    }
  }

  function pump(preconnect = false) {
    if (closed || waitingForFinish) return
    try {
      if (!socket) {
        if (preconnect || pending.trim()) connect()
        else if (final) { pending = ''; checkDone() }
        return
      }
      if (socket.readyState !== WebSocket.OPEN) return
      if (!sessionBytes && !pending.trim()) {
        if (final) end()
        return
      }
      // 9,500 UTF-8 bytes also stays below the provider's 10,000 billed characters.
      const room = 9500 - sessionBytes
      let count = 0
      let bytes = 0
      for (const char of pending) {
        const size = encoder.encode(char).length
        if (bytes + size > room) break
        bytes += size
        count += char.length
      }
      if (count) {
        socket.send(JSON.stringify({ event: 'text', text: pending.slice(0, count) }))
        pending = pending.slice(count)
        sessionBytes += bytes
      }
      if (pending || final) {
        waitingForFinish = true
        socket.send(JSON.stringify({ event: 'finish_text' }))
      }
    } catch {
      // WebSocket constructor errors may include the authentication subprotocol.
      end(new Error('Could not open or write to the TTS stream. Check the TTS endpoint and API key.'))
    }
  }

  function flush() {
    clearTimeout(timer)
    timer = undefined
    pump()
  }
  signal.addEventListener('abort', cancel, { once: true })
  return {
    cancel,
    finishInput() {
      if (closed || signal.aborted || final) return
      final = true
      flush()
    },
    preconnect: () => pump(true),
    update(raw: string, complete: boolean) {
      if (closed || signal.aborted || final) return
      const visible = readableSnapshot(raw)
      if (visible.length > sentChars) {
        pending += visible.slice(sentChars)
        sentChars = visible.length
      }
      final = complete
      if (final || call || /[。！？.!?\n]\s*$/.test(pending) || pending.length >= 80) flush()
      else if (pending.trim() && timer === undefined) timer = setTimeout(flush, 180)
    },
  }
}
