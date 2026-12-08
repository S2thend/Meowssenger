import { useCallback, useEffect, useRef, useState } from 'react'
import { errorMessage } from './types'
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
    return async (message: MessageNode) => {
      const text = spokenText(message)
      if (!text || signal.aborted) return
      setPlaying(message.id)
      try {
        if (ctx.state !== 'running' && !await Promise.race([
          ready, new Promise<boolean>(resolve => window.setTimeout(() => resolve(false), 1500)),
        ])) {
          throw new Error('Audio playback is paused by the browser. Click Read aloud to play this reply.')
        }
        for (const chunk of speechChunks(text)) {
          signal.throwIfAborted()
          const bytes = await synthesize(chunk, connection, signal)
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
  }

  function onReplyStart() {
    if (connection?.autoRead) return prepare()
    stop()
  }
  function read(message: MessageNode) {
    if (playing === message.id) stop()
    else void prepare()?.(message)
  }
  return { enabled: !!connection, playing, error, stop, read, onReplyStart }
}
