const sampleRate = 16000
export const deepSeekRecordingSeconds = 120

export function isDeepSeekAsr(endpoint: string) {
  let url: URL
  try { url = new URL(endpoint) } catch { return false }
  const path = url.pathname.replace(/\/+$/, '')
  return path.endsWith('/v1/tools/asr') ||
    (url.hostname === 'api.deepseek.com' && (path === '' || path === '/v1'))
}

// Decoding in a 16 kHz context resamples the browser's native recording format.
export async function deepSeekWav(audio: Blob, signal: AbortSignal) {
  const context = new OfflineAudioContext(1, 1, sampleRate)
  const decoded = await context.decodeAudioData(await audio.arrayBuffer())
  signal.throwIfAborted()
  // Keep the left channel and trim any codec padding at the recording limit.
  const samples = decoded.getChannelData(0).subarray(0, sampleRate * deepSeekRecordingSeconds)
  const pcm = new Int16Array(samples.length)
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    pcm[i] = Math.round(value * (value < 0 ? 32768 : 32767))
  }
  return pcmWav([pcm.buffer], pcm.length)
}

export class MonoPcmWav extends Blob {}

export function pcmWav(chunks: ArrayBuffer[], sampleCount: number) {
  const buffer = new ArrayBuffer(44)
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  const encoder = new TextEncoder()
  bytes.set(encoder.encode('RIFF'), 0)
  view.setUint32(4, 36 + sampleCount * 2, true)
  bytes.set(encoder.encode('WAVEfmt '), 8)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  bytes.set(encoder.encode('data'), 36)
  view.setUint32(40, sampleCount * 2, true)
  return new MonoPcmWav([buffer, ...chunks], { type: 'audio/wav' })
}
