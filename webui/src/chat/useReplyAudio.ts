import { useCallback, useEffect, useRef, useState } from 'react'
import { streamProviderSpeech } from './provider-speech'
import { streamSpeech, streamingVoiceUrl } from './streaming-tts'
import { errorMessage, messageText } from './types'
import type { MessageNode } from './messageTree'
import { speechChunks, spokenText, synthesize, type TtsConnection } from './tts'

export interface CallPlayback {
  context: AudioContext
  output: AudioNode
  onText: () => void
  onAudio: (delayMs: number) => void
}
export interface ReplyReader {
  update: (message: MessageNode) => void
  finish: (message: MessageNode) => void
  finishInput: () => void
  discard: () => void
  cancel: () => void
}

export function useReplyAudio(connection: TtsConnection | undefined) {
  const context = useRef<AudioContext | null>(null)
  const active = useRef<AbortController | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  const [error, setError] = useState('')

  const stop = useCallback(() => {
    active.current?.abort()
    active.current = null
    setPlaying(null)
    setError('')
  }, [])

  useEffect(() => () => {
    stop()
    if (context.current) void context.current.close().catch(() => {})
    context.current = null
  }, [stop, connection?.endpoint, connection?.apiKey, connection?.voice, connection?.model, connection?.autoRead])

  // Start the audio context during the send/play gesture so later auto-play is permitted.
  function prepare(call?: CallPlayback): ReplyReader | undefined {
    stop()
    if (!connection) return
    const controller = new AbortController()
    const { signal } = controller
    active.current = controller
    let ready: Promise<boolean>
    let ctx: AudioContext
    try {
      // A call already unlocked its capture context on the phone button click.
      ctx = call?.context ?? (context.current ??= new AudioContext())
      ready = ctx.resume().then(() => true, () => false)
    } catch (cause) {
      setError(errorMessage(cause))
      return
    }
    const ensureReady = async () => {
      if (ctx.state !== 'running' && !await Promise.race([
        ready, new Promise<boolean>(resolve => window.setTimeout(() => resolve(false), 1500)),
      ])) throw new Error('Audio playback is paused by the browser. Click Read aloud to play this reply.')
    }
    const settings = connection
    const url = streamingVoiceUrl(settings)
    const providerSpeech = settings.transport === 'speech' || settings.transport === 'realtime'
    let useHttp = !url && !providerSpeech
    let finalMessage: MessageNode | undefined
    let stream: ReturnType<typeof streamSpeech> | undefined
    function openStream() {
      function onEnd(error: Error | undefined, playedAudio: boolean) {
        if (active.current !== controller) return
        setPlaying(null)
        if (!providerSpeech && error && !playedAudio && /^https?:/i.test(settings.endpoint)) {
          useHttp = true
          if (finalMessage) void readFull(finalMessage)
        } else if (error) {
          setError(error.message)
          controller.abort()
        }
      }
      const started = providerSpeech ? streamProviderSpeech(settings, ctx, signal, onEnd, call)
        : streamSpeech(url!, settings.apiKey, ctx, signal, onEnd, call)
      void ensureReady().catch(cause => {
        if (signal.aborted || stream !== started) return
        setError(errorMessage(cause))
        controller.abort()
      })
      return started
    }
    // Overlap the WebSocket handshake with ASR and time to first token.
    if (call && !useHttp) {
      stream = openStream()
      stream.preconnect()
    }
    function update(message: MessageNode, complete = false) {
      if (signal.aborted || message.type !== 'bot') return
      const text = messageText(message)
      if (text.trim()) call?.onText()
      if (useHttp || (!stream && !text.trim())) return
      stream ??= openStream()
      setPlaying(message.id)
      stream.update(text, complete)
    }
    async function readFull(message: MessageNode) {
      const text = spokenText(message)
      if (!text || signal.aborted) return
      call?.onText()
      setPlaying(message.id)
      try {
        await ensureReady()
        for (const chunk of speechChunks(text)) {
          signal.throwIfAborted()
          const bytes = await synthesize(chunk, settings, signal)
          signal.throwIfAborted()
          const audio = await ctx.decodeAudioData(bytes)
          signal.throwIfAborted()
          const source = ctx.createBufferSource()
          source.buffer = audio
          source.connect(call?.output ?? ctx.destination)
          let end: () => void = () => {}
          try {
            await new Promise<void>(resolve => {
              end = () => { source.stop(); resolve() }
              source.onended = () => resolve()
              source.start()
              call?.onAudio(0)
              signal.addEventListener('abort', end, { once: true })
            })
          } finally {
            signal.removeEventListener('abort', end)
            source.disconnect()
          }
        }
      } catch (cause) {
        if (!signal.aborted) setError(errorMessage(cause))
      } finally {
        if (active.current === controller) { active.current = null; setPlaying(null) }
      }
    }
    return {
      update,
      finishInput() { stream?.finishInput() },
      finish(message: MessageNode) {
        finalMessage = message
        if (useHttp) void readFull(message)
        else update(message, true)
      },
      discard() { stream?.cancel(); stream = undefined; finalMessage = undefined },
      cancel() { controller.abort() },
    }
  }

  function onReplyStart(call?: CallPlayback) {
    if (call || connection?.autoRead) return prepare(call)
    stop()
  }
  function read(message: MessageNode) {
    if (playing === message.id) stop()
    else prepare()?.finish(message)
  }
  return { enabled: !!connection, playing, error, stop, read, onReplyStart }
}
