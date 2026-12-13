import { preparePcmInput } from './pcm-capture.ts'
import { NoSpeechError, transcribeSpeech } from './speech.ts'
import { errorMessage } from './types.ts'
import { createVoiceDetector } from './voice-activity.ts'
import { createEchoFilter } from './playback-echo.ts'
import type { AsrSettings } from './settings'
import type { CallPlayback, ReplyReader } from './useReplyAudio'

export interface CallState {
  phase: 'connecting' | 'listening' | 'speaking' | 'transcribing' | 'replying' | 'error'
  muted: boolean
  bargeIn: boolean
  longPause: boolean
  notice: string
  transcript?: string
  latency?: { vad: number; asr: number; model: number; tts: number; total: number }
}

interface CallEvents {
  change: (state: CallState) => void
  prepare: (playback: CallPlayback) => ReplyReader | undefined
  send: (text: string, reader: ReplyReader, accepted: () => void) => boolean
  interrupt: () => void
}

export function startVoiceCall(settings: AsrSettings, events: CallEvents) {
  const detector = createVoiceDetector()
  const filterEcho = createEchoFilter()
  let state: CallState = { phase: 'connecting', muted: false, bargeIn: true, longPause: false, notice: '' }
  let closed = false
  let context: AudioContext
  let output: GainNode
  let ducked = false
  let stream: MediaStream | undefined
  let input: Awaited<ReturnType<typeof preparePcmInput>> | undefined
  let pending: AbortController | undefined
  let saving = false
  const buffered: ArrayBuffer[] = []

  function update(patch: Partial<CallState>) {
    if (closed) return
    state = { ...state, ...patch }
    events.change(state)
  }

  function close() {
    if (closed) return
    closed = true
    pending?.abort()
    if (state.phase === 'replying') events.interrupt()
    detector.reset()
    buffered.length = 0
    input?.disconnect()
    for (const track of stream?.getTracks() ?? []) {
      track.removeEventListener('ended', disconnected)
      track.stop()
    }
    if (context) void context.close().catch(() => {})
  }

  function fail(cause: unknown) {
    if (closed) return
    close()
    const notice = cause instanceof DOMException && cause.name === 'NotAllowedError'
      ? 'Allow microphone access in your browser to start a call.' : errorMessage(cause)
    events.change({ ...state, phase: 'error', notice })
  }

  function disconnected() {
    fail(new Error('The microphone disconnected. Try recording again.'))
  }

  function duck(value: boolean) {
    if (ducked === value) return
    ducked = value
    output.gain.setTargetAtTime(value ? 0.12 : 1, context.currentTime, 0.008)
  }

  function listen(notice = '') {
    duck(false)
    detector.reset()
    update({ phase: 'listening', notice })
  }

  async function transcribe({ audio, silenceMs }: { audio: Blob; silenceMs: number }) {
    const request = new AbortController()
    pending = request
    const { signal } = request
    const start = performance.now()
    let recognized: number
    let firstText: number | undefined
    update({ phase: 'transcribing', notice: '', latency: undefined })
    try {
      const reader = events.prepare({
        context, output,
        onText() { firstText ??= performance.now() },
        onAudio(delayMs) {
          if (closed || signal.aborted || state.latency || firstText === undefined) return
          const playback = performance.now() + delayMs + 1000 * ((context.baseLatency || 0) + (context.outputLatency || 0))
          update({ latency: {
            vad: silenceMs, asr: Math.round(recognized - start), model: Math.round(firstText - recognized),
            tts: Math.round(playback - firstText), total: Math.round(playback - start + silenceMs),
          } })
        },
      })
      if (!reader) throw new Error('Could not start audio playback.')
      signal.addEventListener('abort', reader.cancel, { once: true })
      const text = await transcribeSpeech(audio, settings, signal)
      signal.throwIfAborted()
      recognized = performance.now()
      saving = true
      if (!events.send(text, reader, () => { saving = false })) throw new Error('Could not send this message.')
      update({ phase: 'replying', transcript: text })
    } catch (cause) {
      if (signal.aborted) return
      request.abort()
      if (cause instanceof NoSpeechError) listen(cause.message)
      else fail(cause)
    } finally {
      if (pending === request) pending = undefined
    }
  }

  function capture({ data }: MessageEvent<{ buffer: ArrayBuffer; reference: ArrayBuffer } | null>) {
    if (closed || !data) return
    const clean = filterEcho(data.buffer, data.reference)
    if (state.muted) return
    // Keep up to two seconds of follow-up speech while ASR or the first
    // history write is pending. Never interrupt a prompt before it is saved.
    if (state.phase === 'transcribing' || (state.phase === 'replying' && saving)) {
      if (state.bargeIn) {
        buffered.push(clean)
        if (buffered.length > 100) buffered.shift()
      }
      return
    }
    if (!buffered.length) return processFrame(clean)
    buffered.push(clean)
    while (buffered.length && !pending) processFrame(buffered.shift()!)
  }

  function processFrame(clean: ArrayBuffer) {
    const interrupting = state.phase === 'replying'
    if (interrupting && !state.bargeIn) return
    const segment = detector.push(clean, interrupting, state.longPause ? 600 : 240)
    if (interrupting) duck(detector.candidate)
    if (segment) void transcribe({ ...segment, silenceMs: segment.silenceMs + buffered.length * 20 })
    else if (detector.speaking && state.phase !== 'speaking') {
      if (interrupting) {
        events.interrupt()
        duck(false)
      }
      update({ phase: 'speaking', notice: '' })
    }
  }

  async function connect() {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof AudioContext === 'undefined' || typeof AudioWorkletNode === 'undefined') {
        throw new Error('Voice calls require Web Audio and microphone access on HTTPS or localhost.')
      }
      // Resume synchronously inside the user's click, before the permission prompt.
      context = new AudioContext({ latencyHint: 'interactive' })
      output = context.createGain()
      output.connect(context.destination)
      const resumed = context.resume().then(() => true, () => false)
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (closed) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      for (const track of stream.getTracks()) track.addEventListener('ended', disconnected)
      input = await preparePcmInput(context, stream, resumed, output)
      if (closed) return input.disconnect()
      input.node.port.onmessage = capture
      input.node.onprocessorerror = () => fail(new Error('The microphone recording failed.'))
      input.connect()
      listen()
    } catch (cause) {
      if (!closed) fail(cause)
    }
  }

  events.change(state)
  void connect()
  return {
    close,
    replyEnded() {
      if (state.phase !== 'replying') return
      // Preserve a syllable that started just before the last playback frame.
      duck(false)
      update({ phase: 'listening' })
    },
    interrupt() {
      if (state.phase !== 'replying') return
      events.interrupt()
      buffered.length = 0
      listen()
    },
    mute() {
      const muted = !state.muted
      duck(false)
      for (const track of stream?.getTracks() ?? []) track.enabled = !muted
      detector.reset()
      buffered.length = 0
      pending?.abort()
      update({ muted, phase: state.phase === 'replying' ? 'replying' : 'listening', notice: '' })
    },
    setBargeIn(bargeIn: boolean) {
      duck(false)
      buffered.length = 0
      if (state.phase === 'replying') detector.reset()
      update({ bargeIn })
    },
    setLongPause(longPause: boolean) { update({ longPause }) },
    sendNow() {
      const segment = detector.finish()
      if (segment) void transcribe(segment)
    },
  }
}
