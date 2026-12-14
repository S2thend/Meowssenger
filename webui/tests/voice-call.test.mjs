import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { createVoiceDetector } from '../src/chat/voice-activity.ts'
import { createEchoFilter } from '../src/chat/playback-echo.ts'
import { reviewVoice } from '../src/chat/voice-review.js'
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

test('a call counts empty input quanta as silence at the end of a spoken phrase', async () => {
  const script = await readFile(new URL('../src/chat/pcm-capture.worklet.js', import.meta.url), 'utf8')
  let Processor, segment
  const detector = createVoiceDetector()
  runInNewContext(script, {
    sampleRate: 48000, registerProcessor: (_, ctor) => { Processor = ctor },
    AudioWorkletProcessor: class { port = { postMessage({ buffer }) { segment = detector.push(buffer) ?? segment } } },
  })
  const worker = new Processor({ processorOptions: { call: true } })
  const output = [[new Float32Array(128)]]
  for (let n = 0; n < 75; n++) worker.process([[new Float32Array(128).fill(.2)], []], output)
  assert.equal(detector.speaking, true)
  for (let n = 0; n < 90; n++) worker.process([[], []], output)
  assert.equal(segment.silenceMs, 240)
  assert.equal(detector.speaking, false)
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

function fixture(t, delayed = false, review, options) {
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
  const stopGenerating = t.mock.fn()
  const cancel = t.mock.fn()
  const prepare = t.mock.fn(() => ({ cancel }))
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ text: '你好' }))
  const call = startVoiceCall({ endpoint: 'https://api.deepseek.com/v1/tools/asr', apiKey: 'fixture' }, {
    change: s => states.push(s), send: (text, reader, accepted) => { sent.push({ text, reader }); accepted(); return true },
    prepare, interrupt, stopGenerating, review, replyPreview: () => '这是正在播放的回答。',
  }, options)
  t.after(call.close)
  function feed(buffer, count, reference = quiet) {
    for (let i = 0; i < count; i++) port.onmessage({ data: { buffer, reference } })
  }
  return { call, feed, states, interrupt, stopGenerating, sent, cancel, prepare, fetch, gains, track, contextClosed, grant: () => grant(device) }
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
  feed(quiet, 2)
  assert.deepEqual(gains, [])
  assert.equal(interrupt.mock.callCount(), 0)
  feed(speech, 4)
  assert.equal(interrupt.mock.callCount(), 0)
  assert.equal(states.at(-1).phase, 'replying')
  fetch.mock.mockImplementation(async () => Response.json({ text: '不用说了！' }))
  feed(quiet, 12)
  assert.equal(prepare.mock.callCount(), 1)
  await tick()
  assert.equal(interrupt.mock.callCount(), 1)
  assert.equal(sent[1].text, '不用说了！')
  assert.equal(sent[1].reader, prepare.mock.calls[1].result)
  assert.equal(cancel.mock.callCount(), 0)
  assert.equal(states.at(-1).phase, 'replying')
  call.replyEnded()
  assert.equal(states.at(-1).phase, 'listening')
})

async function replying(t, review, options) {
  const f = fixture(t, false, review, options)
  await tick()
  f.feed(speech, 6)
  f.feed(quiet, 12)
  await tick()
  assert.equal(f.states.at(-1).phase, 'replying')
  return f
}

test('only sustained voicing lowers playback at 220 ms and stops generation at 360 ms', async t => {
  const { feed, gains, interrupt, stopGenerating, fetch, prepare, sent } = await replying(t)
  let resolve
  fetch.mock.mockImplementationOnce(() => new Promise(done => { resolve = done }))
  feed(speech, 10)
  feed(quiet, 3)
  feed(speech, 10)
  assert.deepEqual(gains, [])
  feed(speech, 1)
  assert.deepEqual(gains, [0.45])
  feed(speech, 6)
  assert.equal(stopGenerating.mock.callCount(), 0)
  feed(speech, 1)
  assert.equal(stopGenerating.mock.callCount(), 1)
  feed(speech, 20)
  feed(quiet, 12)
  assert.deepEqual(gains, [0.45, 1])
  assert.equal(stopGenerating.mock.callCount(), 1)
  assert.equal(prepare.mock.callCount(), 1)
  assert.equal(interrupt.mock.callCount(), 0)
  resolve(Response.json({ text: '嗯，换成第二个。' }))
  await tick()
  assert.equal(interrupt.mock.callCount(), 1)
  assert.equal(sent.at(-1).text, '嗯，换成第二个。')
})

test('short fillers, silence and recognition errors leave the current reader and message intact', async t => {
  const { feed, states, gains, prepare, interrupt, stopGenerating, sent, fetch } = await replying(t)
  for (const text of ['嗯。', '啊？', '嗯… 啊！', '哦哦', '呃～', 'Hmm...', '...', '']) {
    fetch.mock.mockImplementationOnce(async () => Response.json({ text }))
    feed(speech, 8)
    feed(quiet, 12)
    await tick()
    assert.equal(states.at(-1).notice, '')
  }
  fetch.mock.mockImplementationOnce(async () => new Response('error', { status: 503 }))
  feed(speech, 3)
  feed(quiet, 12)
  await tick()
  assert.match(states.at(-1).notice, /503/)
  assert.deepEqual(gains, [])
  assert.equal(stopGenerating.mock.callCount(), 0)
  assert.equal(interrupt.mock.callCount(), 0)
  assert.equal(prepare.mock.callCount(), 1)
  assert.equal(sent.length, 1)
  assert.equal(states.at(-1).phase, 'replying')
  assert.equal(states.at(-1).transcript, '你好')
})

test('a drawn-out filler never cancels queued audio or starts a new turn', async t => {
  const { feed, states, fetch, interrupt, stopGenerating, sent, prepare } = await replying(t)
  fetch.mock.mockImplementationOnce(async () => Response.json({ text: '啊啊…' }))
  feed(speech, 28)
  feed(quiet, 12)
  await tick()
  assert.equal(stopGenerating.mock.callCount(), 1)
  assert.equal(interrupt.mock.callCount(), 0)
  assert.equal(prepare.mock.callCount(), 1)
  assert.equal(sent.length, 1)
  assert.equal(states.at(-1).phase, 'replying')
})

test('one-syllable commands and arbitrary meaningful phrases bypass the sustained-speech gate after ASR', async t => {
  const { feed, fetch, stopGenerating, interrupt, sent } = await replying(t)
  const texts = ['停', '换', '不', '好', '对', '继续', '嗯，先说价格', '啊，不是这个']
  for (const text of texts) {
    fetch.mock.mockImplementationOnce(async () => Response.json({ text }))
    feed(frame(200, 240), 3)
    feed(quiet, 12)
    await tick()
  }
  assert.equal(stopGenerating.mock.callCount(), 0)
  assert.equal(interrupt.mock.callCount(), texts.length)
  assert.deepEqual(sent.slice(1).map(t => t.text), texts)
})

test('an overlap crossing playback end keeps acknowledgements to a question and ignores other fillers', async t => {
  for (const [answer, count] of [['还要继续吗？', 2], ['刚才说的是这个。', 1]]) {
    const { feed, call, fetch, sent, interrupt, states } = await replying(t)
    fetch.mock.mockImplementationOnce(async () => Response.json({ text: '嗯。' }))
    feed(speech, 5)
    feed(quiet, 12)
    call.replyEnded(answer)
    assert.equal(states.at(-1).phase, 'transcribing')
    await tick()
    assert.equal(sent.length, count)
    assert.equal(interrupt.mock.callCount(), 0)
    assert.equal(states.at(-1).phase, count === 2 ? 'replying' : 'listening')
    call.close()
  }
})

test('manual control during a pending interruption cancels the check and rejects stale ASR', async t => {
  for (const action of ['interrupt', 'mute', 'setBargeIn', 'close']) {
    const { feed, call, fetch, sent, interrupt, prepare } = await replying(t)
    let resolve
    fetch.mock.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    feed(speech, 7)
    feed(quiet, 12)
    call[action](false)
    assert.equal(fetch.mock.calls[1].arguments[1].signal.aborted, true)
    resolve(Response.json({ text: '继续' }))
    await tick()
    assert.equal(prepare.mock.callCount(), 1)
    assert.equal(sent.length, 1)
    assert.equal(interrupt.mock.callCount(), ['interrupt', 'close'].includes(action) ? 1 : 0)
    call.close()
  }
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

function say(f, text, count = 5) {
  f.fetch.mock.mockImplementationOnce(async () => Response.json({ text }))
  f.feed(speech, count)
  f.feed(quiet, 12)
  return tick()
}

test('experimental local gate distinguishes sustained vowels from distinct syllables and never gates ASR', async t => {
  const f = await replying(t, undefined, { acousticInterrupt: true })
  await say(f, '啊…', 34)
  assert.equal(f.stopGenerating.mock.callCount(), 0)
  assert.equal(f.sent.length, 1)
  f.feed(speech, 9)
  f.feed(quiet, 2)
  f.feed(frame(1900, 1250), 8)
  assert.equal(f.stopGenerating.mock.callCount(), 0)
  f.feed(frame(1900, 1250), 1)
  assert.equal(f.stopGenerating.mock.callCount(), 1)
  assert.equal(f.interrupt.mock.callCount(), 0)
  f.fetch.mock.mockImplementationOnce(async () => Response.json({ text: '慢一点' }))
  f.feed(quiet, 12)
  await tick()
  assert.equal(f.sent.at(-1).text, '慢一点')
  await say(f, '换', 3)
  assert.equal(f.sent.at(-1).text, '换')
  assert.equal(f.interrupt.mock.callCount(), 2)
  f.call.setExperiment('acousticInterrupt', false)
  f.feed(speech, 18)
  assert.equal(f.stopGenerating.mock.callCount(), 2)
})

test('review is opt-in, applies to ambiguous overlaps only and never rewrites commands', async t => {
  const review = t.mock.fn(async () => 'IGNORE')
  const f = await replying(t, review)
  await say(f, '嗯，行吧')
  assert.equal(f.sent.length, 2)
  assert.equal(review.mock.callCount(), 0)
  f.call.setExperiment('reviewInterrupt', true)
  await say(f, '嗯，行吧')
  assert.equal(review.mock.callCount(), 1)
  assert.deepEqual(review.mock.calls[0].arguments[0], { text: '嗯，行吧', previous: '嗯，行吧', reply: '这是正在播放的回答。' })
  assert.equal(f.sent.length, 2)
  assert.equal(f.prepare.mock.callCount(), 2)
  assert.equal(f.interrupt.mock.callCount(), 1)
  for (const filler of ['嗯', '啊', '呃…']) await say(f, filler)
  const direct = ['好', '换', '停', '不', '对', '继续', '不用说了', '嗯，换个方向', '呃，我想去巴黎', '选三', 'Frank', 'go on']
  for (const text of direct) await say(f, text, 3)
  assert.deepEqual(f.sent.slice(2).map(m => m.text), direct)
  assert.equal(review.mock.callCount(), 1)
  f.call.replyEnded()
  await say(f, '嗯，行吧')
  assert.equal(f.sent.length, 3 + direct.length)
  assert.equal(review.mock.callCount(), 1)
})

test('review keeps old playback and permits a late answer to a completed question', async t => {
  const { promise, resolve } = Promise.withResolvers()
  const f = await replying(t, () => promise, { reviewInterrupt: true })
  await say(f, '好的')
  assert.equal(f.states.at(-1).reviewing, 'checking')
  assert.equal(f.prepare.mock.callCount(), 1)
  assert.equal(f.interrupt.mock.callCount(), 0)
  f.call.replyEnded('要接着查火车吗？')
  resolve('IGNORE')
  await tick()
  assert.equal(f.sent.at(-1).text, '好的')
  assert.equal(f.interrupt.mock.callCount(), 0)
  assert.equal(f.states.at(-1).reviewing, undefined)
})

test('WAIT joins speech already buffered or arriving after review exactly once', async t => {
  for (const buffered of [true, false]) {
    const request = Promise.withResolvers()
    const review = t.mock.fn(() => request.promise)
    const f = await replying(t, review, { reviewInterrupt: true })
    await say(f, '嗯，那个…')
    if (buffered) await say(f, '改成公交')
    assert.equal(f.sent.length, 1)
    request.resolve('WAIT')
    await tick()
    if (!buffered) {
      assert.equal(f.states.at(-1).reviewing, 'waiting')
      await say(f, '改成公交')
    }
    assert.equal(f.sent.length, 2)
    assert.equal(f.sent.at(-1).text, '嗯，那个… 改成公交')
    assert.equal(review.mock.callCount(), 1)
    assert.equal(f.interrupt.mock.callCount(), 1)
    assert.equal(f.states.at(-1).reviewing, undefined)
    f.call.close()
  }
})

test('WAIT without follow-up, timeout, failed or unknown decisions keep the transcript', async t => {
  for (const label of ['WAIT', 'TIMEOUT', 'ERROR', 'INVALID', 'INTERRUPT']) {
    const review = t.mock.fn(async () => {
      if (label === 'TIMEOUT') return new Promise(() => {})
      if (label === 'ERROR') throw new Error('offline')
      return label
    })
    const f = await replying(t, review, { reviewInterrupt: true })
    await say(f, '我觉得…')
    if (label === 'WAIT' || label === 'TIMEOUT') {
      assert.equal(f.sent.length, 1)
      await new Promise(resolve => setTimeout(resolve, label === 'WAIT' ? 380 : 520))
    }
    if (label === 'TIMEOUT') assert.equal(review.mock.calls[0].arguments[1].aborted, true)
    assert.equal(f.sent.length, 2)
    assert.equal(f.sent.at(-1).text, '我觉得…')
    assert.equal(f.states.at(-1).reviewing, undefined)
    f.call.close()
  }
})

test('manual actions cancel an outstanding review and ignore late decisions', async t => {
  for (const method of ['mute', 'interrupt', 'close', 'setBargeIn', 'setExperiment']) {
    const request = Promise.withResolvers()
    const review = t.mock.fn(() => request.promise)
    const f = await replying(t, review, { reviewInterrupt: true })
    await say(f, '对对对')
    if (method === 'setExperiment') f.call.setExperiment('reviewInterrupt', false)
    else f.call[method](false)
    assert.equal(review.mock.calls[0].arguments[1].aborted, true)
    request.resolve('INTERRUPT')
    await tick()
    assert.equal(f.sent.length, 1)
    assert.equal(f.prepare.mock.callCount(), 1)
    f.call.close()
  }
})

test('review request is isolated, bounded and tool-free, and rejects malformed or truncated labels', async t => {
  const model = { api: 'openai-completions', provider: 'deepseek-official', id: 'fixture', baseUrl: 'https://api.deepseek.com', apiKey: 'secret' }
  const args = { text: '好的', previous: 'A'.repeat(300), reply: 'B'.repeat(600) }
  let label = 'IGNORE', finish = 'stop'
  const request = t.mock.method(globalThis, 'fetch', async () => {
    const delta = { content: label }
    const frame = JSON.stringify({ choices: [{ delta, finish_reason: finish }] })
    return new Response('data: ' + frame + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
  })
  const decide = () => reviewVoice(model, args, new AbortController().signal)
  assert.equal(await decide(), 'IGNORE')
  const body = JSON.parse(request.mock.calls[0].arguments[1].body)
  assert.equal(body.tools, undefined)
  assert.equal(body.thinking.type, 'disabled')
  assert.equal(body.max_tokens, 8)
  assert.equal(body.messages.length, 2)
  assert.deepEqual(JSON.parse(body.messages[1].content), { text: '好的', previous: 'A'.repeat(160), reply: 'B'.repeat(300) })
  assert.ok(!JSON.stringify(body).includes('secret'))
  label = 'WAIT'
  assert.equal(await decide(), 'WAIT')
  label = 'IGNORE because ...'
  assert.equal(await decide(), 'INTERRUPT')
  label = 'IGNORE'
  finish = 'length'
  assert.equal(await decide(), 'INTERRUPT')
})

test('a continued utterance can halt generation, and a second ASR failure preserves the initial words', async t => {
  const f = await replying(t, async () => 'WAIT', { reviewInterrupt: true })
  await say(f, '我想…')
  assert.equal(f.states.at(-1).reviewing, 'waiting')
  f.feed(speech, 18)
  assert.equal(f.stopGenerating.mock.callCount(), 1)
  assert.equal(f.interrupt.mock.callCount(), 0)
  f.fetch.mock.mockImplementationOnce(async () => new Response('error', { status: 503 }))
  f.feed(quiet, 12)
  await tick()
  assert.equal(f.sent.at(-1).text, '我想…')
  assert.match(f.states.at(-1).notice, /503/)
})

test('mute during WAIT discards the fragment and buffered continuation', async t => {
  const f = await replying(t, async () => 'WAIT', { reviewInterrupt: true })
  await say(f, '我想…')
  f.feed(speech, 6)
  f.call.mute()
  f.feed(quiet, 16)
  await tick()
  assert.equal(f.states.at(-1).reviewing, undefined)
  assert.equal(f.sent.length, 1)
  f.call.mute()
  await say(f, '查机票')
  assert.equal(f.sent.at(-1).text, '查机票')
  assert.equal(f.sent.length, 2)
})
