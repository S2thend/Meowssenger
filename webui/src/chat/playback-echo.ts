// Both inputs come from the same audio clock. Look for a delayed copy of the
// loudspeaker signal left over after the browser's own echo cancellation.
const frame = 320 // 20 ms at 16 kHz
const windowSize = 2 * frame
const maxDelay = 18 * frame

function append(history: Int16Array, block: Int16Array) {
  history.copyWithin(0, frame)
  history.set(block, history.length - frame)
}

function downsample(block: Int16Array, target: Int16Array) {
  for (let i = 0; i < block.length; i += 4) {
    target[i / 4] = (block[i] + block[i + 1] + block[i + 2] + block[i + 3]) / 4
  }
}

// Search at 4 kHz first, then refine the best delay to a single 16 kHz sample.
function match(mic: Int16Array, speaker: Int16Array, from: number, to: number) {
  let power = 0
  let energy = 0
  for (let i = 0; i < mic.length; i++) {
    energy += mic[i] ** 2
    power += speaker[from + i] ** 2
  }
  if (!energy) return
  let best = 0
  let offset = from
  let gain = 0
  for (let start = from; start <= to; start++) {
    if (start > from) power += speaker[start + mic.length - 1] ** 2 - speaker[start - 1] ** 2
    if (!power) continue
    let dot = 0
    for (let i = 0; i < mic.length; i++) dot += mic[i] * speaker[start + i]
    const score = dot * dot / (energy * power)
    if (score > best) {
      best = score
      gain = dot / power
      offset = start
    }
  }
  if (best >= 0.52 ** 2) return { offset, gain, score: best }
}

type Echo = NonNullable<ReturnType<typeof match>>

// The direct sound and its reflection can be correlated. Fit their gains
// together so that one copy isn't partly subtracted a second time.
function fitGains(output: Int16Array, direct: Echo, reflection: Echo) {
  let aa = 0, ab = 0, bb = 0
  for (let i = 0; i < windowSize; i++) {
    const a = output[direct.offset + i]
    const b = output[reflection.offset + i]
    aa += a * a
    ab += a * b
    bb += b * b
  }
  const independent = 1 - ab * ab / (aa * bb)
  if (independent < 0.15) return false
  reflection.gain /= independent
  direct.gain -= reflection.gain * ab / aa
  return true
}

export function createEchoFilter() {
  const mic = new Int16Array(windowSize)
  const output = new Int16Array(windowSize + maxDelay)
  const coarse = new Int16Array(output.length / 4)
  const reduced = new Int16Array(windowSize / 4)
  const residual = new Int16Array(windowSize)
  let previous: Echo[] = []

  function find(signal: Int16Array, prior?: Echo) {
    if (prior) {
      const stable = match(signal, output, Math.max(0, prior.offset - 3), Math.min(maxDelay, prior.offset + 3))
      if (stable && stable.score > 0.85) return stable
    }
    downsample(signal, reduced)
    const guess = match(reduced, coarse, 0, maxDelay / 4)
    if (!guess) return
    const start = guess.offset * 4
    return match(signal, output, Math.max(0, start - 3), Math.min(maxDelay, start + 3))
  }

  function subtract(paths: Echo[]) {
    let energy = 0
    for (let i = 0; i < windowSize; i++) {
      let sample = mic[i]
      for (const echo of paths) sample -= echo.gain * output[echo.offset + i]
      residual[i] = Math.max(-32768, Math.min(32767, Math.round(sample)))
      energy += sample * sample
    }
    return energy
  }

  return (buffer: ArrayBuffer, reference: ArrayBuffer) => {
    const playback = new Int16Array(reference)
    append(mic, new Int16Array(buffer))
    append(output, playback)
    coarse.copyWithin(0, frame / 4)
    downsample(playback, coarse.subarray(-frame / 4))
    if (!coarse.some(Boolean)) {
      previous = []
      return buffer
    }

    // Reuse a calibrated path while the user talks over the speaker.
    // Preserve the residual even in frames dominated by speaker audio.
    let energy = 0
    for (const value of mic) energy += value * value
    if (!energy) return buffer
    const baseline = previous.length ? subtract(previous) : Infinity
    const confident = previous.length === 1 && previous[0].score > 0.999
    if (confident ? baseline < energy * 0.03 : baseline < Math.min(energy * 0.2, windowSize * 50 ** 2)) {
      return residual.slice(frame).buffer
    }
    const direct = find(mic, previous[0])
    if (!direct) return buffer
    const paths = [direct]
    if (subtract(paths) > windowSize * 30 ** 2) {
      const reflection = find(residual, previous[1])
      if (reflection && reflection.score > 0.52 && fitGains(output, direct, reflection)) paths.push(reflection)
    }
    // Only learn from quiet residuals. Prefer the previous estimate when
    // fitting another path would mostly remove independent user speech.
    const remaining = subtract(paths)
    if (remaining < windowSize * 30 ** 2 && remaining < 0.01 * energy) previous = paths
    else if (baseline < remaining * 1.2) subtract(previous)
    return residual.slice(frame).buffer
  }
}
