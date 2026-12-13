// 20 ms frames at 16 kHz. Compare normalized spectral energy so changes
// in microphone gain alone do not turn one sustained vowel into speech.
const window = Float64Array.from({ length: 320 }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / 319))
const edges = [300, 550, 800, 1150, 1600, 2200, 3000, 4000]
const bins = Array.from({ length: 80 }, (_, i) => ({
  coefficient: 2 * Math.cos((i + 1) * 2 * Math.PI / 320),
  band: edges.findIndex(edge => (i + 1) * 50 <= edge),
}))

function spectrum(frame: ArrayBuffer) {
  const samples = new Int16Array(frame)
  const bands = edges.map(() => 0)
  // Goertzel recurrence over a Hann window, 50 to 4000 Hz.
  for (const { coefficient, band } of bins) {
    let a = 0, b = 0
    for (let i = 0; i < samples.length; i++) {
      const c = window[i] * samples[i] + coefficient * a - b
      b = a
      a = c
    }
    bands[band] += Math.max(0, a * a + b * b - coefficient * a * b)
  }
  const sum = bands.reduce((x, y) => x + y, 0)
  return bands.map(p => Math.sqrt(p / (sum || 1)))
}

function similarity(a: number[], b: number[]) {
  return a.reduce((dot, v, i) => dot + v * b[i], 0)
}

// Only gates early cancellation of text generation. Every detected
// utterance still reaches ASR, even if it has no spectral changes.
export function createVoiceDynamics() {
  const frames: (number[] | null)[] = []
  function push(frame: ArrayBuffer, continuousMs: number) {
    frames.push(continuousMs ? spectrum(frame) : null)
    if (frames.length > 24) frames.shift()
    if (!continuousMs || frames.filter(Boolean).length < 18) return false
    // Compare 60 ms averages at least 100 ms apart. Require a syllable
    // boundary unless speech has already lasted 600 ms without a break.
    const slices: { start: number; bands: number[] }[] = []
    let changed = false, gap = false
    for (let i = 2; i < frames.length; i++) {
      const a = frames[i - 2], b = frames[i - 1], c = frames[i]
      if (!a || !b || !c) continue
      const sum = a.map((v, j) => v + b[j] + c[j])
      const norm = Math.hypot(...sum)
      if (!norm) continue
      const bands = sum.map(v => v / norm)
      for (const prior of slices) {
        if (i - 2 - prior.start < 5) continue
        gap ||= frames.slice(prior.start + 3, i - 2).includes(null)
        changed ||= similarity(prior.bands, bands) < 0.8
        if (changed && (gap || continuousMs >= 600)) return true
      }
      slices.push({ start: i - 2, bands })
    }
    return false
  }
  return { push, reset() { frames.length = 0 } }
}
