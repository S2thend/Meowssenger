import { preparePcmInput } from './pcm-capture.ts'
import { NoSpeechError, transcribeSpeech } from './speech.ts'
import { errorMessage } from './types.ts'
import { createVoiceDetector } from './voice-activity.ts'
import { createVoiceDynamics } from './voice-dynamics.ts'
import { needsVoiceReview, type ReviewInput, type ReviewDecision } from './voice-review.js'
import { createEchoFilter } from './playback-echo.ts'
import type { AsrSettings } from './settings'
import type { CallPlayback, ReplyReader } from './useReplyAudio'

export interface InterruptOptions {
  acousticInterrupt: boolean
  reviewInterrupt: boolean
}

export interface CallState extends InterruptOptions {
  phase: 'connecting' | 'listening' | 'speaking' | 'transcribing' | 'replying' | 'error'
  muted: boolean
  bargeIn: boolean
  longPause: boolean
  hearing?: boolean
  reviewing?: 'checking' | 'waiting'
  notice: string
  transcript?: string
  latency?: { vad: number; asr: number; review: number; model: number; tts: number; total: number }
}

interface CallEvents {
  change: (state: CallState) => void
  prepare: (playback: CallPlayback) => ReplyReader | undefined
  send: (text: string, reader: ReplyReader, accepted: () => void) => boolean
  stopGenerating: () => void
  interrupt: () => void
  replyPreview?: () => string
  review?: (input: ReviewInput, signal: AbortSignal) => Promise<ReviewDecision>
}

const duckAfterMs = 220
const stopGenerationAfterMs = 360
const reviewTimeoutMs = 450
const waitForOnsetMs = 320
const endsInQuestion = /[?？]["'”’」』）)\s]*$/
type Segment = { audio: Blob; silenceMs: number }

// Only classify the complete overlapping utterance. Never strip a prefix
// from a real message, or require a command to be on an allowlist.
function isBackchannel(text: string, replyEnd: string) {
  const words = text.normalize('NFKC').toLowerCase().replace(/[\p{P}\s~～]+/gu, ' ').trim()
  if (!words) return true
  const compact = words.replaceAll(' ', '')
  // A short acknowledgement can answer a question just as playback ends.
  if (/^(?:[嗯恩]+哼?|mh+m+)$/.test(compact) && endsInQuestion.test(replyEnd)) return false
  return words.split(' ').every(word => /^(?:[嗯恩唔呃额啊哦噢喔诶欸哎哼]+|u+h+|u+m+|e+rm*|hm+|mh+m+|a+h+|o+h+)$/.test(word))
}

export function startVoiceCall(settings: AsrSettings, events: CallEvents, options: Partial<InterruptOptions> = {}) {
  const detector = createVoiceDetector()
  const filterEcho = createEchoFilter()
  const dynamics = createVoiceDynamics()
  let state: CallState = {
    phase: 'connecting', muted: false, bargeIn: true, longPause: false, notice: '',
    acousticInterrupt: options.acousticInterrupt === true, reviewInterrupt: options.reviewInterrupt === true,
  }
  let closed = false
  let context: AudioContext
  let output: GainNode
  let overlap = false
  let generationStopped = false
  let replyEnd = ''
  let stream: MediaStream | undefined
  let input: Awaited<ReturnType<typeof preparePcmInput>> | undefined
  let pending: AbortController | undefined
  let saving = false
  const buffered: ArrayBuffer[] = []
  let collect: ((frame: ArrayBuffer) => void) | undefined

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
    dynamics.reset()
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
    if (!!state.hearing === value) return
    output.gain.setTargetAtTime(value ? 0.45 : 1, context.currentTime, 0.025)
    update({ hearing: value })
  }

  function listen(notice = '') {
    duck(false)
    overlap = false
    detector.reset()
    dynamics.reset()
    update({ phase: 'listening', notice, reviewing: undefined })
  }

  function dismissOverlap(notice = '') {
    overlap = false
    duck(false)
    dynamics.reset()
    if (state.phase === 'replying') update({ notice, reviewing: undefined })
    else listen(notice)
  }

  // WAIT means one more utterance at most. First consume speech that
  // arrived during ASR / review, leaving any later turn in the queue.
  function continuation(signal: AbortSignal) {
    const next = createVoiceDetector()
    dynamics.reset()
    return new Promise<Segment | undefined>(resolve => {
      const timer = setTimeout(cancel, waitForOnsetMs)
      function cancel() { finish() }
      function finish(segment?: Segment) {
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
        collect = undefined
        resolve(segment)
      }
      signal.addEventListener('abort', cancel, { once: true })
      collect = frame => {
        const segment = next.push(frame, true, state.longPause ? 600 : 240)
        if (state.phase === 'replying') monitorOverlap(next, frame)
        if (segment) finish(segment)
        else if (next.speaking) clearTimeout(timer)
      }
      while (buffered.length && collect) collect(buffered.shift()!)
    })
  }

  async function decide(text: string, signal: AbortSignal): Promise<ReviewDecision> {
    if (!events.review) return 'INTERRUPT'
    update({ reviewing: 'checking' })
    const limited = AbortSignal.any([signal, AbortSignal.timeout(reviewTimeoutMs)])
    const expired = new Promise<'INTERRUPT'>(resolve => {
      limited.addEventListener('abort', () => resolve('INTERRUPT'), { once: true })
    })
    try {
      const input = { text, previous: state.transcript ?? '', reply: replyEnd || events.replyPreview?.() || '' }
      return await Promise.race([events.review(input, limited), expired])
    } catch { return 'INTERRUPT' }
  }

  async function transcribe({ audio, silenceMs }: Segment) {
    const request = new AbortController()
    pending = request
    const { signal } = request
    const start = performance.now()
    let recognized: number, reviewed: number
    let firstText: number | undefined
    const checking = overlap
    if (!checking) update({ phase: 'transcribing', notice: '', latency: undefined })
    function prepare() {
      const reader = events.prepare({
        context, output,
        onText() { firstText ??= performance.now() },
        onAudio(delayMs) {
          if (closed || signal.aborted || state.latency || firstText === undefined) return
          const playback = performance.now() + delayMs + 1000 * ((context.baseLatency || 0) + (context.outputLatency || 0))
          update({ latency: {
            vad: silenceMs, asr: Math.round(recognized - start), review: Math.round(reviewed - recognized), model: Math.round(firstText - reviewed),
            tts: Math.round(playback - firstText), total: Math.round(playback - start + silenceMs),
          } })
        },
      })
      if (!reader) throw new Error('Could not start audio playback.')
      signal.addEventListener('abort', reader.cancel, { once: true })
      return reader
    }
    try {
      // prepare() replaces the current TTS reader. Only preconnect on
      // ordinary turns, never while checking a possible interruption.
      const prepared = checking ? undefined : prepare()
      let notice = ''
      let text = await transcribeSpeech(audio, settings, signal)
      signal.throwIfAborted()
      recognized = performance.now()
      if (checking && isBackchannel(text, replyEnd)) return dismissOverlap()
      if (checking && state.reviewInterrupt && !endsInQuestion.test(replyEnd) && needsVoiceReview(text)) {
        const decision = await decide(text, signal)
        signal.throwIfAborted()
        // The reply can finish while the reviewer runs. Protect a direct answer.
        if (!endsInQuestion.test(replyEnd)) {
          if (decision === 'IGNORE') return dismissOverlap()
          if (decision === 'WAIT') {
            update({ reviewing: 'waiting' })
            const extra = await continuation(signal)
            signal.throwIfAborted()
            if (extra) {
              try {
                const more = await transcribeSpeech(extra.audio, settings, signal)
                text += ' ' + more
              } catch (cause) {
                // A failed follow-up may not erase an already recognized turn.
                if (!(cause instanceof NoSpeechError)) notice = errorMessage(cause)
              }
              signal.throwIfAborted()
            }
          }
        }
      }
      reviewed = performance.now()
      if (checking && state.phase === 'replying') events.interrupt()
      overlap = false
      duck(false)
      const reader = prepared ?? prepare()
      saving = true
      if (!events.send(text, reader, () => { saving = false })) throw new Error('Could not send this message.')
      generationStopped = false
      dynamics.reset()
      replyEnd = ''
      update({ phase: 'replying', transcript: text, latency: undefined, reviewing: undefined, notice })
    } catch (cause) {
      if (signal.aborted) return
      request.abort()
      if (checking && overlap) dismissOverlap(cause instanceof NoSpeechError ? '' : errorMessage(cause))
      else if (cause instanceof NoSpeechError) listen(cause.message)
      else fail(cause)
    } finally {
      if (pending === request) pending = undefined
    }
  }

  function capture({ data }: MessageEvent<{ buffer: ArrayBuffer; reference: ArrayBuffer } | null>) {
    if (closed || !data) return
    const clean = filterEcho(data.buffer, data.reference)
    if (state.muted) return
    if (collect) return collect(clean)
    // Keep up to two seconds of follow-up speech while ASR or the first
    // history write is pending. Never interrupt a prompt before it is saved.
    if (pending || (state.phase === 'replying' && saving)) {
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

  function monitorOverlap(vad: ReturnType<typeof createVoiceDetector>, clean: ArrayBuffer) {
    const earlyStop = state.acousticInterrupt
      ? !generationStopped && dynamics.push(clean, vad.continuousMs)
      : vad.continuousMs >= stopGenerationAfterMs
    if (vad.speaking) {
      overlap = true
      if (vad.continuousMs >= duckAfterMs) duck(true)
      else if (vad.silenceMs >= 100) duck(false)
      if (!generationStopped && earlyStop) {
        generationStopped = true
        events.stopGenerating()
      }
    }
  }

  function processFrame(clean: ArrayBuffer) {
    const interrupting = state.phase === 'replying'
    if (interrupting && !state.bargeIn) return
    const segment = detector.push(clean, interrupting, state.longPause ? 600 : 240)
    if (interrupting) monitorOverlap(detector, clean)
    if (segment) void transcribe({ ...segment, silenceMs: segment.silenceMs + buffered.length * 20 })
    else if (!interrupting && detector.speaking && state.phase !== 'speaking') {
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
    replyEnded(text = '') {
      if (state.phase !== 'replying') return
      // Preserve a syllable that started just before the last playback frame.
      replyEnd = text
      duck(false)
      update({ phase: pending ? 'transcribing' : detector.speaking ? 'speaking' : 'listening' })
    },
    interrupt() {
      if (state.phase !== 'replying') return
      pending?.abort()
      events.interrupt()
      buffered.length = 0
      listen()
    },
    mute() {
      const muted = !state.muted
      duck(false)
      for (const track of stream?.getTracks() ?? []) track.enabled = !muted
      detector.reset()
      dynamics.reset()
      overlap = false
      buffered.length = 0
      pending?.abort()
      update({ muted, reviewing: undefined, phase: state.phase === 'replying' ? 'replying' : 'listening', notice: '' })
    },
    setBargeIn(bargeIn: boolean) {
      duck(false)
      buffered.length = 0
      if (state.phase === 'replying' || overlap) {
        pending?.abort()
        detector.reset()
        dismissOverlap()
      }
      update({ bargeIn })
    },
    setExperiment(layer: keyof InterruptOptions, enabled: boolean) {
      if (layer === 'acousticInterrupt') dynamics.reset()
      if (layer === 'reviewInterrupt' && !enabled && state.reviewing) {
        pending?.abort()
        buffered.length = 0
        dismissOverlap()
      }
      update({ [layer]: enabled })
    },
    setLongPause(longPause: boolean) { update({ longPause }) },
    sendNow() {
      const segment = detector.finish()
      if (segment) void transcribe(segment)
    },
  }
}
