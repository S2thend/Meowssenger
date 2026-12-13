import { browserFetch, checkResponse } from './events.js'
import { MonoPcmWav, deepSeekWav, isDeepSeekAsr, deepSeekRecordingSeconds } from './deepseek-asr.ts'
import { preparePcmCapture } from './pcm-capture.ts'
import type { AsrSettings } from './settings'

const oggOpus = 'audio/ogg;codecs=opus'

function startMediaRecorder(stream: MediaStream, mimeType?: string) {
  if (typeof MediaRecorder === 'undefined') throw new Error('Microphone recording requires a supported browser on HTTPS or localhost.')
  const recorder = new MediaRecorder(stream, mimeType ? {
    mimeType, ...(mimeType === oggOpus ? { audioBitsPerSecond: 24000 } : {}),
  } : undefined)
  const chunks: Blob[] = []
  const result = new Promise<Blob>((resolve, reject) => {
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
    recorder.onerror = () => reject(new Error('The microphone recording failed.'))
    recorder.onstop = () => chunks.length
      ? resolve(new Blob(chunks, { type: recorder.mimeType || chunks[0].type }))
      : reject(new Error('No audio was captured. Hold the button while speaking.'))
  })
  recorder.start()
  return { result, stop() { if (recorder.state !== 'inactive') recorder.stop() } }
}

export function recordSpeech(signal: AbortSignal, onRecording: () => void, deepSeek = false) {
  let released = false
  let device: ReturnType<typeof startMediaRecorder> | undefined
  let context: AudioContext | undefined
  let resumed: Promise<boolean> | undefined
  const stop = () => { device?.stop(); device = undefined }
  async function capture() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone recording requires a supported browser on HTTPS or localhost.')
    const supported = (type: string) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(type)
    const nativeOgg = deepSeek && supported(oggOpus)
    if (deepSeek && !nativeOgg && typeof AudioWorkletNode !== 'undefined') {
      try {
        context = new AudioContext()
        resumed = context.resume().then(() => true, () => false)
      } catch { /* Use MediaRecorder if the Web Audio context is unavailable. */ }
    }
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: deepSeek ? { channelCount: 1 } : true })
      signal.throwIfAborted()
      if (released) return null
      if (nativeOgg) {
        try { device = startMediaRecorder(stream, oggOpus) } catch { /* Try the browser default below. */ }
      }
      if (!device && context && resumed) {
        try {
          const start = await preparePcmCapture(context, stream, resumed)
          if (!signal.aborted && !released) device = start()
        } catch { /* Older browsers use MediaRecorder and convert after release. */ }
      }
      signal.throwIfAborted()
      if (released) return null
      device ??= startMediaRecorder(stream, ['audio/webm;codecs=opus', 'audio/mp4', oggOpus].find(supported))
      signal.addEventListener('abort', stop, { once: true })
      const started = performance.now()
      for (const track of stream.getTracks()) track.addEventListener('ended', stop)
      const result = device.result
      onRecording()
      const audio = await result
      signal.throwIfAborted()
      if (!released) throw new Error('The microphone disconnected. Try recording again.')
      // A delayed mobile timer can stop a native Ogg recording beyond the service limit.
      if (nativeOgg && performance.now() - started >= deepSeekRecordingSeconds * 1000) return deepSeekWav(audio, signal)
      return audio
    } finally {
      signal.removeEventListener('abort', stop)
      stop()
      for (const track of stream?.getTracks() ?? []) {
        track.removeEventListener?.('ended', stop)
        track.stop()
      }
      if (context) void context.close().catch(() => {})
    }
  }
  return { result: capture(), finish: () => { released = true; stop() } }
}

export class NoSpeechError extends Error {}

export async function transcribeSpeech(audio: Blob, settings: AsrSettings, signal: AbortSignal) {
  const deepSeek = isDeepSeekAsr(settings.endpoint)
  if (deepSeek && !(audio instanceof MonoPcmWav) && !/^audio\/ogg;\s*codecs="?opus"?$/i.test(audio.type)) {
    audio = await deepSeekWav(audio, signal)
  }
  signal.throwIfAborted()
  const format = audio.type.split(';')[0]
  const extension = ({ 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/webm': 'webm', 'audio/wav': 'wav' })[format] || format.split('/')[1] || 'webm'
  const form = new FormData()
  form.append('file', audio, 'recording.' + extension)
  if (!deepSeek) form.append('model', settings.model)
  const headers = settings.apiKey ? { Authorization: 'Bearer ' + settings.apiKey } : undefined
  const response = await browserFetch(settings.endpoint, { method: 'POST', headers, body: form, signal })
  await checkResponse(response)
  const data = await response.json()
  if (typeof data?.text !== 'string') throw new Error('The ASR endpoint must return JSON with a text field.')
  if (!data.text.trim()) throw new NoSpeechError('No speech recognized. Try again.')
  return data.text.trim()
}
