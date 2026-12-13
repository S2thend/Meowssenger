import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { createVoiceDetector } from '../src/chat/voice-activity.ts'
import { createEchoFilter } from '../src/chat/playback-echo.ts'
import { startVoiceCall } from '../src/chat/voice-call.ts'

const frame = (amplitude = 0, frequency = 200) =>
  Int16Array.from({ length: 320 }, (_, i) => amplitude * Math.sin(2 * Math.PI * frequency * i / 16000)).buffer
const quiet = frame()
const speech = frame(1900)
const tick = () => new Promise(resolve => setImmediate(resolve))

test('local endpointing keeps the onset, ignores clicks and joins pauses shorter than the selected delay', async () => {
  const detector = createVoiceDetector()
  const push = (buffer, count) => {
    for (let i = 0; i < count; i++) assert.equal(detector.push(buffer), undefined)
  }
  push(frame(100), 40)
  push(speech, 2)
  push(quiet, 25)
  assert.equal(detector.finish(), undefined)
  push(speech, 4)
  assert.equal(detector.speaking, true)
  push(quiet, 11)
  push(speech, 5)
  push(quiet, 11)
  const { audio, silenceMs } = detector.push(quiet)
  assert.equal(silenceMs, 240)
  assert.equal(detector.speaking, false)
  const samples = new Int16Array(await audio.arrayBuffer(), 44)
  assert.equal(samples.length, 320 * (13 + 4 + 11 + 5 + 12))
  assert.deepEqual(samples.slice(13 * 320, 14 * 320), new Int16Array(speech).map(s => Math.round(s * 6000 / 1900)))
  push(speech, 4)
  for (let i = 0; i < 29; i++) assert.equal(detector.push(quiet, false, 600), undefined)
  assert.equal(detector.push(quiet, false, 600).silenceMs, 600)
})

test('an uninterrupted utterance is capped at exactly two minutes', () => {
  const detector = createVoiceDetector()
  let result
  for (let i = 0; i < 6000; i++) result = detector.push(speech)
  assert.equal(result.audio.size, 44 + 16000 * 120 * 2)
  assert.equal(detector.speaking, false)
})

test('worklet aligns the speaker reference with the microphone in 20 ms frames', async () => {
  const script = await readFile(new URL('../src/chat/pcm-capture.worklet.js', import.meta.url), 'utf8')
  for (const sampleRate of [44100, 48000]) {
    let Processor
    const frames = []
    runInNewContext(script, {
      sampleRate, registerProcessor: (_, ctor) => { Processor = ctor },
      AudioWorkletProcessor: class { port = { postMessage(data) { frames.push(data) } } },
    })
    const worker = new Processor({ processorOptions: { call: true } })
    for (let i = 0; i < sampleRate; i += 128) {
      const size = Math.min(128, sampleRate - i)
      worker.process([[new Float32Array(size).fill(0.5)], [new Float32Array(size).fill(-0.25)]])
    }
    assert.equal(frames.length, 50)
    for (const { buffer, reference } of frames) {
      assert.equal(buffer.byteLength, 640)
      assert.ok(new Int16Array(buffer).every(x => Math.abs(x - 16384) <= 1))
      assert.ok(new Int16Array(reference).every(x => x === -8192))
    }
  }
})

test('echo filter suppresses delayed, attenuated playback but passes independent speech', () => {
  const clean = createEchoFilter()
  const delay = 173 * 16
  const audio = Int16Array.from({ length: 320 * 40 }, (_, i) => 4400 * Math.sin(0.002 * i ** 1.4) + 2000 * Math.sin(i / 5))
  for (let start = 0; start < audio.length; start += 320) {
    const out = audio.slice(start, start + 320).buffer
    const echo = Int16Array.from({ length: 320 }, (_, i) => (audio[start + i - delay] || 0) * -0.33)
    const filtered = clean(echo.buffer, out)
    if (start > delay + 320) assert.ok(new Int16Array(filtered).every(v => Math.abs(v) <= 1))
  }
  const unrelated = frame(3800, 550)
  for (let i = 0; i < 6; i++) clean(unrelated, speech)
  assert.equal(clean(unrelated, speech), unrelated)
})

test('low-volume one-syllable speech survives gaps and simultaneous louder playback', async () => {
  const detector = createVoiceDetector()
  const filter = createEchoFilter()
  const speaker = Int16Array.from({ length: 320 * 42 }, (_, i) => 6000 * Math.sin(0.0018 * i ** 1.42) + 2800 * Math.cos(i / 6))
  const vowel = new Int16Array(frame(220, 240))
  let segment
  for (let index = 0; index < 42; index++) {
    const start = index * 320
    const mixed = Int16Array.from({ length: 320 }, (_, i) =>
      0.3 * (speaker[start + i - 1019] || 0) + ([20, 22, 23].includes(index) ? vowel[i] : 0))
    const clean = filter(mixed.buffer, speaker.slice(start, start + 320).buffer)
    const result = detector.push(clean, true)
    if (index < 23) assert.equal(detector.speaking, false)
    if (index === 23) assert.equal(detector.speaking, true)
    if (result) {
      assert.equal(segment, undefined)
      segment = result
    }
  }
  assert.equal(segment.silenceMs, 240)
  const samples = new Int16Array(await segment.audio.arrayBuffer(), 44)
  assert.ok(Math.max(...samples) > 1200)
  assert.ok(Math.max(...samples) < 2500)
})

test('a second reflection does not start a turn or mask a quiet short interruption', () => {
  let seed = 7
  const noise = () => (seed = Math.imul(1664525, seed) + 1013904223 | 0) / 2147483648
  const speaker = Int16Array.from({ length: 320 * 75 }, (_, i) =>
    7000 * Math.sin(0.0018 * i ** 1.42) + 5000 * Math.cos(i / 6) + noise() * 1500)
  for (const level of [0, 300, 1000]) {
    const filter = createEchoFilter()
    const detector = createVoiceDetector()
    const vowel = new Int16Array(frame(level, 240))
    const turns = []
    for (let index = 0; index < 75; index++) {
      const start = index * 320
      const mixed = Int16Array.from({ length: 320 }, (_, i) =>
        0.12 * ((speaker[start + i - 1019] || 0) + 0.24 * (speaker[start + i - 1210] || 0)) +
        (index >= 32 && index < 37 ? vowel[i] : 0))
      const cleaned = filter(mixed.buffer, speaker.slice(start, start + 320).buffer)
      if (detector.push(cleaned, true)) turns.push(index)
      if (index < 32 || !level) assert.equal(detector.speaking, false)
    }
    assert.equal(turns.length, level ? 1 : 0)
    assert.equal(detector.speaking, false)
  }
})

function fixture(t, delayed = false) {
  const states = [], sent = [], gains = []
  const track = Object.assign(new EventTarget(), { stop: t.mock.fn(), enabled: true })
  const contextClosed = t.mock.fn(async () => {})
  const port = { close: t.mock.fn() }
  const node = { connect() {}, disconnect() {} }
  const device = { getTracks: () => [track] }
  let grant
  const getUserMedia = t.mock.fn(async () => delayed ? new Promise(resolve => { grant = resolve }) : device)
  const globals = {
    navigator: { mediaDevices: { getUserMedia } },
    AudioContext: class {
      state = 'running'
      close = contextClosed
      audioWorklet = { addModule: async () => {} }
      async resume() {}
      createGain() { return { ...node, gain: { setTargetAtTime(value) { gains.push(value) } } } }
      createMediaStreamSource() { return node }
    },
    AudioWorkletNode: class { constructor() { return { ...node, port } } },
  }
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else delete globalThis[key] })
  }
  const interrupt = t.mock.fn()
  const cancel = t.mock.fn()
  const prepare = t.mock.fn(() => ({ cancel }))
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ text: '你好' }))
  const call = startVoiceCall({ endpoint: 'https://api.deepseek.com/v1/tools/asr', apiKey: 'fixture' }, {
    change: s => states.push(s), send: (text, reader, accepted) => { sent.push({ text, reader }); accepted(); return true },
    prepare, interrupt,
  })
  t.after(call.close)
  function feed(buffer, count, reference = quiet) {
    for (let i = 0; i < count; i++) port.onmessage({ data: { buffer, reference } })
  }
  return { call, feed, states, interrupt, sent, cancel, prepare, fetch, gains, track, contextClosed, grant: () => grant(device) }
}

test('calls preconnect during ASR, suppress echo and send even a short interruption as a new prompt', async t => {
  const { call, feed, states, interrupt, sent, cancel, prepare, fetch, gains } = fixture(t)
  await tick()
  assert.equal(states.at(-1).phase, 'listening')
  feed(speech, 6)
  feed(quiet, 12)
  assert.equal(prepare.mock.callCount(), 1)
  assert.equal(states.at(-1).phase, 'transcribing')
  await tick()
  const playback = prepare.mock.calls[0].arguments[0]
  playback.onText()
  playback.onAudio(15)
  assert.ok(states.at(-1).latency.total >= 255)
  assert.equal(sent[0].text, '你好')
  assert.ok(sent[0].reader)
  feed(frame(900), 22, speech)
  assert.equal(interrupt.mock.callCount(), 0)
  feed(quiet, 25)
  feed(speech, 2)
  assert.equal(gains.at(-1), 0.12)
  feed(quiet, 2)
  assert.equal(gains.at(-1), 1)
  assert.equal(interrupt.mock.callCount(), 0)
  feed(speech, 4)
  assert.equal(interrupt.mock.callCount(), 1)
  assert.equal(states.at(-1).phase, 'speaking')
  fetch.mock.mockImplementation(async () => Response.json({ text: '不用说了！' }))
  feed(quiet, 12)
  await tick()
  assert.equal(sent[1].text, '不用说了！')
  assert.equal(sent[1].reader, prepare.mock.calls[1].result)
  assert.equal(cancel.mock.callCount(), 0)
  assert.equal(states.at(-1).phase, 'replying')
  call.replyEnded()
  assert.equal(states.at(-1).phase, 'listening')
})

test('muting discards speech, disabling interruptions ignores playback, hanging up stops the reply', async t => {
  const { call, feed, states, track, sent, interrupt, contextClosed } = fixture(t)
  await tick()
  feed(speech, 5)
  call.mute()
  assert.equal(track.enabled, false)
  feed(speech, 20)
  feed(quiet, 30)
  call.mute()
  feed(quiet, 15)
  assert.equal(sent.length, 0)
  call.setBargeIn(false)
  feed(speech, 5)
  call.sendNow()
  await tick()
  feed(speech, 25)
  assert.equal(states.at(-1).phase, 'replying')
  assert.equal(interrupt.mock.callCount(), 0)
  call.close()
  call.close()
  assert.equal(interrupt.mock.callCount(), 1)
  assert.equal(contextClosed.mock.callCount(), 1)
  assert.equal(track.stop.mock.callCount(), 1)
})

test('hangup before permission or during ASR releases resources and rejects late transcripts', async t => {
  const first = fixture(t, true)
  first.call.close()
  first.grant()
  await tick()
  assert.equal(first.track.stop.mock.callCount(), 1)
  const { call, feed, sent, cancel, fetch } = fixture(t)
  await tick()
  feed(speech, 10)
  feed(quiet, 12)
  call.close()
  await tick()
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true)
  assert.equal(cancel.mock.callCount(), 1)
  assert.deepEqual(sent, [])
})

test('empty ASR returns to listening, and disconnecting closes the microphone', async t => {
  const { feed, states, fetch, track } = fixture(t)
  await tick()
  fetch.mock.mockImplementation(async () => Response.json({ text: '' }))
  feed(speech, 6)
  feed(quiet, 12)
  await tick()
  assert.equal(states.at(-1).phase, 'listening')
  assert.match(states.at(-1).notice, /No speech/)
  track.dispatchEvent(new Event('ended'))
  assert.equal(states.at(-1).phase, 'error')
  assert.equal(track.stop.mock.callCount(), 1)
})

test('brief instructions during transcription and across the end of playback are not clipped', async t => {
  const { call, feed, fetch, sent, interrupt } = fixture(t)
  await tick()
  const syllable = frame(200, 240)
  let resolve
  fetch.mock.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  feed(speech, 12)
  feed(quiet, 12)
  feed(syllable, 3)
  feed(quiet, 12)
  assert.equal(fetch.mock.callCount(), 1)
  resolve(Response.json({ text: '第一句' }))
  await tick()
  fetch.mock.mockImplementation(async () => Response.json({ text: '换' }))
  feed(quiet, 1)
  await tick()
  assert.equal(interrupt.mock.callCount(), 1)
  feed(syllable, 2)
  call.replyEnded()
  feed(syllable, 1)
  fetch.mock.mockImplementation(async () => Response.json({ text: '嗯' }))
  feed(quiet, 12)
  await tick()
  assert.deepEqual(sent.map(turn => turn.text), ['第一句', '换', '嗯'])
})
