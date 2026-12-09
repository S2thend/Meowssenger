import { useCallback, useEffect, useRef, useState } from 'react'
import { streamSpeech, streamingVoiceUrl } from './streaming-tts'
import { errorMessage, messageText } from './types'
import type { MessageNode } from './messageTree'
import { speechChunks, spokenText, synthesize, type TtsConnection } from './tts'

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
  }, [stop, connection?.endpoint, connection?.apiKey, connection?.voice, connection?.autoRead])

  // Start the audio context during the send/play gesture so later auto-play is permitted.
  function prepare() {
    stop()
    if (!connection) return
    const controller = new AbortController()
    const { signal } = controller
    active.current = controller
    let ready: Promise<boolean>
    let ctx: AudioContext
    try {
      ctx = context.current ??= new AudioContext()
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
    let useHttp = !url
    let finalMessage: MessageNode | undefined
    let stream: ReturnType<typeof streamSpeech> | undefined
    function update(message: MessageNode, complete = false) {
      if (!url || useHttp || signal.aborted || message.type !== 'bot') return
      if (!stream) {
        if (!messageText(message).trim()) return
        setPlaying(message.id)
        stream = streamSpeech(url, settings.apiKey, ctx, signal, (error, playedAudio) => {
          if (active.current !== controller) return
          setPlaying(null)
          if (error && !playedAudio && /^https?:/i.test(settings.endpoint)) {
            useHttp = true
            if (finalMessage) void readFull(finalMessage)
          } else if (error) {
            setError(error.message)
            controller.abort()
          }
        })
        const started = stream
        void ensureReady().catch(cause => {
          if (signal.aborted || stream !== started) return
          setError(errorMessage(cause))
          controller.abort()
        })
      }
      stream.update(messageText(message), complete)
    }
    async function readFull(message: MessageNode) {
      const text = spokenText(message)
      if (!text || signal.aborted) return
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
          source.connect(ctx.destination)
          let end: () => void = () => {}
          try {
            await new Promise<void>(resolve => {
              end = () => { source.stop(); resolve() }
              source.onended = () => resolve()
              source.start()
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
      finish(message: MessageNode) {
        finalMessage = message
        if (useHttp) void readFull(message)
        else update(message, true)
      },
      discard() { stream?.cancel(); stream = undefined; finalMessage = undefined },
      cancel() { controller.abort() },
    }
  }

  function onReplyStart() {
    if (connection?.autoRead) return prepare()
    stop()
  }
  function read(message: MessageNode) {
    if (playing === message.id) stop()
    else prepare()?.finish(message)
  }
  return { enabled: !!connection, playing, error, stop, read, onReplyStart }
}
