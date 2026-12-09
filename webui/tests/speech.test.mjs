import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recordSpeech, transcribeSpeech } from '../src/chat/speech.ts'

test('releasing or cancelling while awaiting permission releases the microphone once granted', async t => {
  let grant
  const stop = t.mock.fn()
  const stream = { getTracks: () => [{ stop }] }
  const mediaDevices = { getUserMedia: () => new Promise(resolve => { grant = resolve }) }
  for (const [key, value] of Object.entries({ navigator: { mediaDevices }, MediaRecorder: class {} })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else delete globalThis[key] })
  }
  const onRecording = t.mock.fn()
  const first = recordSpeech(new AbortController().signal, onRecording)
  first.finish()
  grant(stream)
  assert.equal(await first.result, null)
  const controller = new AbortController()
  const second = recordSpeech(controller.signal, onRecording)
  controller.abort()
  grant(stream)
  await assert.rejects(second.result, { name: 'AbortError' })
  assert.equal(stop.mock.callCount(), 2)
  assert.equal(onRecording.mock.callCount(), 0)
})

test('ASR posts multipart audio and model to the configured endpoint, with optional authentication', async t => {
  const audio = new Blob(['sample'], { type: 'audio/mp4;codecs=mp4a' })
  const settings = { endpoint: 'https://example.test/transcribe', model: 'local-model', apiKey: '' }
  const signal = new AbortController().signal
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ text: ' hello ' }))
  for (const apiKey of ['', 'test-only']) {
    assert.equal(await transcribeSpeech(audio, { ...settings, apiKey }, signal), 'hello')
    const [url, request] = fetch.mock.calls.at(-1).arguments
    assert.equal(url, settings.endpoint)
    assert.equal(request.signal, signal)
    assert.equal(request.method, 'POST')
    assert.equal(request.body.get('file').name, 'recording.m4a')
    assert.equal(await request.body.get('file').text(), 'sample')
    assert.equal(request.body.get('model'), settings.model)
    assert.equal(request.headers?.Authorization, apiKey ? 'Bearer ' + apiKey : undefined)
  }
  fetch.mock.mockImplementation(async () => Response.json({ text: ' ' }))
  await assert.rejects(transcribeSpeech(audio, settings, signal), /No speech/)
  fetch.mock.mockImplementation(async () => Response.json({ error: { message: 'Invalid key' } }, { status: 401 }))
  await assert.rejects(transcribeSpeech(audio, settings, signal), /401.*Invalid key/)
})

test('DeepSeek uploads a single bounded mono 16-bit WAV and reads the transcript', async t => {
  const samples = new Float32Array(121 * 16000)
  samples.set([-1, 0, 1])
  const original = Object.getOwnPropertyDescriptor(globalThis, 'OfflineAudioContext')
  class Decoder {
    constructor(_channels, _length, rate) { assert.equal(rate, 16000) }
    async decodeAudioData() {
      return { getChannelData(channel) { assert.equal(channel, 0); return samples } }
    }
  }
  Object.defineProperty(globalThis, 'OfflineAudioContext', { configurable: true, value: Decoder })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'OfflineAudioContext', original)
    else delete globalThis.OfflineAudioContext
  })
  const endpoint = 'https://api.deepseek.com/v1/tools/asr'
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ request_id: 'test', text: '你好', duration_ms: 120000 }))
  const result = await transcribeSpeech(new Blob(['audio']), { endpoint, apiKey: 'test', model: '' }, new AbortController().signal)
  assert.equal(result, '你好')
  const [url, request] = fetch.mock.calls[0].arguments
  assert.equal(url, endpoint)
  assert.equal(request.headers.Authorization, 'Bearer test')
  assert.deepEqual([...request.body.keys()], ['file'])
  const file = request.body.get('file')
  assert.equal(file.name, 'recording.wav')
  assert.equal(file.size, 44 + 120 * 16000 * 2)
  const wav = await file.arrayBuffer()
  assert.equal(new TextDecoder().decode(wav.slice(0, 4)), 'RIFF')
  const view = new DataView(wav)
  assert.equal(view.getUint16(20, true), 1)
  assert.equal(view.getUint16(22, true), 1)
  assert.equal(view.getUint32(24, true), 16000)
  assert.equal(view.getUint16(34, true), 16)
  assert.deepEqual([44, 46, 48].map(i => view.getInt16(i, true)), [-32768, 0, 32767])
})

test('read aloud sends only visible reply text in bounded WAV synthesis requests', async t => {
  const { speechChunks, spokenText, synthesize } = await import('../src/chat/tts.ts')
  const text = spokenText({ type: 'bot', parts: [
    { type: 'metadata', payload: { type: 'reasoning_content', text: 'private' } },
    { type: 'text', payload: { text: '<think>hidden</think>你好！' } },
  ] })
  assert.equal(text, '你好！')
  const long = '中文💬'.repeat(6200)
  const chunks = [...speechChunks(long)]
  assert.equal(chunks.join(''), long)
  for (const chunk of chunks) assert.ok(Buffer.byteLength(chunk) <= 9500)
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('wav'))
  const bytes = await synthesize(text, { endpoint: 'https://example.test/tts', apiKey: 'tts-only', voice: 'tide' }, new AbortController().signal)
  assert.equal(new TextDecoder().decode(bytes), 'wav')
  const [url, request] = fetch.mock.calls[0].arguments
  assert.equal(url, 'https://example.test/tts')
  assert.equal(request.headers.Authorization, 'Bearer tts-only')
  assert.deepEqual(JSON.parse(request.body), {text, voice_id: 'tide', format: 'wav', filter_markdown: true})
})

test('DeepSeek sends native Ogg Opus unchanged in a single multipart request', async t => {
  const audio = new Blob(['OggS', 'OpusHead'], { type: 'audio/ogg;codecs=opus' })
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({text: '好'}))
  const settings = { endpoint: 'https://api.deepseek.com/v1/tools/asr', apiKey: 'test', model: '' }
  assert.equal(await transcribeSpeech(audio, settings, new AbortController().signal), '好')
  const file = fetch.mock.calls[0].arguments[1].body.get('file')
  assert.equal(file.name, 'recording.ogg')
  assert.equal(await file.text(), await audio.text())
})

test('the capture worklet preserves mono PCM timing across render blocks at hardware sample rates', async () => {
  const { readFile } = await import('node:fs/promises')
  const { runInNewContext } = await import('node:vm')
  const script = await readFile(new URL('../src/chat/pcm-capture.worklet.js', import.meta.url), 'utf8')
  for (const sampleRate of [16000, 44100, 48000]) {
    const chunks = []
    let Processor
    runInNewContext(script, {
      sampleRate, registerProcessor: (_, ctor) => { Processor = ctor },
      AudioWorkletProcessor: class { port = { postMessage(data) { chunks.push(data) } } },
    })
    const worklet = new Processor()
    for (let i = 0; i < sampleRate; i += 128) {
      worklet.process([[new Float32Array(Math.min(128, sampleRate - i)).fill(0.5)]])
    }
    worklet.port.onmessage()
    assert.equal(chunks.pop(), null)
    const samples = chunks.flatMap(chunk => Array.from(new Int16Array(chunk)))
    assert.equal(samples.length, 16000)
    assert.ok(samples.every(value => Math.abs(value - 0.5 * 32767) <= 0.5))
  }
})
