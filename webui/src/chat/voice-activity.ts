import { deepSeekRecordingSeconds, pcmWav } from './deepseek-asr.ts'

// Worklet frames are 20 ms of 16 kHz mono PCM. Count samples so that a
// delayed main thread doesn't turn a brief pause into an end of speech.
const rate = 16000
const preRoll = 0.32 * rate
const limit = deepSeekRecordingSeconds * rate

function rms(block: Int16Array) {
  let energy = 0
  for (const sample of block) energy += sample * sample
  return Math.sqrt(energy / block.length) / 32768
}

// Short, quiet vowels may never clear a conventional volume gate. Look for
// periodic energy at speech pitches, so the lower gate needn't admit clicks.
function hasPitch(samples: Int16Array) {
  for (let lag = 36; lag <= 200; lag += 4) {
    let dot = 0, power = 0
    for (let i = lag; i < samples.length; i += 2) {
      const a = samples[i], b = samples[i - lag]
      dot += a * b
      power += a * a + b * b
    }
    if (2 * dot > 0.55 * power) return true
  }
  return false
}

// Raise quiet short clips before upload. Bound the gain and leave headroom
// for consonants. Do not pad or lengthen the recording.
function boostQuietSpeech(blocks: ArrayBuffer[]) {
  let peak = 0
  for (const block of blocks) {
    for (const sample of new Int16Array(block)) peak = Math.max(peak, Math.abs(sample))
  }
  if (!peak || peak >= 6000) return blocks
  const gain = Math.min(8, 6000 / peak)
  return blocks.map(block => new Int16Array(block).map(sample => Math.round(sample * gain)).buffer)
}

export function createVoiceDetector() {
  let noise = 0.001
  let blocks: ArrayBuffer[] = []
  let length = 0
  const recent: boolean[] = []
  let silence = 0
  let continuous = 0
  let speaking = false

  function reset() {
    blocks = []
    length = silence = continuous = recent.length = 0
    speaking = false
  }

  function finish() {
    if (!speaking) return
    const audio = pcmWav(length < rate * 2 ? boostQuietSpeech(blocks) : blocks, length)
    const result = { audio, silenceMs: silence * 1000 / rate }
    reset()
    return result
  }

  function push(buffer: ArrayBuffer, interrupting = false, pauseMs = 240) {
    const count = Math.min(buffer.byteLength / 2, limit - length)
    if (!count) return
    const samples = new Int16Array(buffer, 0, count)
    const volume = rms(samples)
    blocks.push(count === buffer.byteLength / 2 ? buffer : buffer.slice(0, count * 2))
    length += count

    const strong = volume >= (interrupting ? Math.max(0.012, noise * 3.5) : Math.max(0.009, noise * 3))
    const voiced = strong || (volume >= Math.max(0.0025, noise * 2) && hasPitch(samples))
    // The onset window tolerates gaps. Count only consecutive voiced samples
    // for lowering playback, excluding pre-roll and end-of-turn silence.
    continuous = voiced ? continuous + count : 0
    if (!speaking) {
      if (!voiced) noise += (Math.min(volume, 0.025) - noise) * 0.08
      // Three frames in a five-frame window allow gaps within one syllable.
      recent.push(voiced)
      if (recent.length > 5) recent.shift()
      speaking = recent.filter(Boolean).length >= 3
      while (length - blocks[0].byteLength / 2 >= preRoll) {
        length -= blocks.shift()!.byteLength / 2
      }
    } else {
      silence = volume < Math.max(0.0025, noise * 1.65) ? silence + count : 0
    }
    if (silence * 1000 >= rate * pauseMs || length >= limit) return finish()
  }

  return {
    push, reset, finish,
    get speaking() { return speaking },
    get continuousMs() { return continuous * 1000 / rate },
    get silenceMs() { return silence * 1000 / rate },
  }
}
