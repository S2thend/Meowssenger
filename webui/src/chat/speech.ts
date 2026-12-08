import { browserFetch, checkResponse } from './events.js'
import { deepSeekWav, isDeepSeekAsr } from './deepseek-asr.ts'
import type { AsrSettings } from './settings'

export function recordSpeech(signal: AbortSignal, onRecording: () => void) {
  let recorder: MediaRecorder | undefined
  let released = false
  const stop = () => {
    if (recorder && recorder.state !== 'inactive') recorder.stop()
  }
  async function capture() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      throw new Error('Microphone recording requires a supported browser on HTTPS or localhost.')
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    try {
      signal.throwIfAborted()
      if (released) return null
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type))
      const recording = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      recorder = recording
      return await new Promise<Blob>((resolve, reject) => {
        const chunks: Blob[] = []
        recording.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
        recording.onerror = () => reject(new Error('The microphone recording failed.'))
        recording.onstop = () => {
          if (signal.aborted) reject(signal.reason)
          else if (!released) reject(new Error('The microphone disconnected. Try recording again.'))
          else if (!chunks.length) reject(new Error('No audio was captured. Hold the button while speaking.'))
          else resolve(new Blob(chunks, { type: chunks[0].type || recording.mimeType }))
        }
        signal.addEventListener('abort', stop, { once: true })
        recording.start()
        onRecording()
      })
    } finally {
      signal.removeEventListener('abort', stop)
      stop()
      for (const track of stream.getTracks()) track.stop()
    }
  }
  return { result: capture(), finish: () => { released = true; stop() } }
}

export async function transcribeSpeech(audio: Blob, settings: AsrSettings, signal: AbortSignal) {
  const deepSeek = isDeepSeekAsr(settings.endpoint)
  if (deepSeek) audio = await deepSeekWav(audio, signal)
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
  if (!data.text.trim()) throw new Error('No speech recognized. Try again.')
  return data.text.trim()
}
