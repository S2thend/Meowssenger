import { localFixture } from './user-fixture.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { composerAsr, replyTts, speechPreferences, selectProvider, validateModel, saveSetting, readModel } from '../src/chat/settings.ts'
import { runAgent } from '../src/chat/browser-agent.js'
import { testModel } from '../src/chat/completions.ts'
import { transcribeSpeech } from '../src/chat/speech.ts'
import { streamingVoiceUrl } from '../src/chat/streaming-tts.ts'
import { streamProviderSpeech } from '../src/chat/provider-speech.ts'
import { synthesize } from '../src/chat/tts.ts'

const apiKey = 'fixture-main-key'
const tick = () => new Promise(resolve => setImmediate(resolve))
function preset(id, overrides = {}) {
  const speech = { ...speechPreferences(), input: 'shared', output: 'shared', ...overrides }
  const model = selectProvider({ baseUrl: 'https://elsewhere.invalid', apiKey: 'old-key', speech }, id)
  return { ...model, apiKey, speech }
}
function replaceGlobal(t, name, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { configurable: true, value })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, name, original)
    else delete globalThis[name]
  })
}

test('connection tests keep provider echoes out of the UI and give a local reason for the failure', async t => {
  const input = preset('deepseek-official')
  const signal = new AbortController().signal
  let status
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer ' + apiKey)
    assert.equal(url, input.baseUrl + '/chat/completions')
    return Response.json({ error: { message: 'echo of secret ' + apiKey } }, { status })
  })
  for (const [code, hint] of [[401, /API key/], [402, /balance/], [403, /permissions/], [404, /model ID/],
    [429, /quota/], [503, /unavailable/], [418, /Connection failed/]]) {
    status = code
    await assert.rejects(testModel(input, signal), error => {
      assert.match(error.message, hint)
      assert.doesNotMatch(error.message, /echo of secret|fixture-main-key/)
      return true
    })
  }
})

test('connection tests preserve local input validation and cancellation', async t => {
  const input = preset('openai-official')
  const controller = new AbortController()
  const network = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected') })
  await assert.rejects(testModel({ ...input, apiKey: ' ' }, controller.signal), /Enter your OpenAI API key/)
  controller.abort()
  await assert.rejects(testModel(input, controller.signal), { name: 'AbortError' })
  assert.equal(network.mock.callCount(), 0)
})

test('shared speech follows the selected provider without copying the model key into separate fields', async t => {
  let raw = null
  await localFixture(t)
  for (const id of ['deepseek-official', 'openai-official', 'openrouter']) {
    const input = preset(id)
    const model = { ...input, api: 'anthropic-messages', baseUrl: 'https://unexpected.invalid/' }
    const saved = await saveSetting('model', model, raw)
    assert.equal(saved.temporary, false)
    raw = saved.revision
    assert.equal(raw.split(apiKey).length - 1, 1)
    assert.equal(readModel().baseUrl, input.baseUrl)
    assert.equal(readModel().api, 'openai-completions')
    for (const resolve of [composerAsr, replyTts]) {
      const voice = resolve(model)
      assert.ok(voice.endpoint.startsWith(input.baseUrl + '/'))
      assert.equal(voice.apiKey, apiKey)
      assert.equal(resolve({ ...model, apiKey: 'rotated' }).apiKey, 'rotated')
      assert.equal(resolve({ ...model, apiKey: '' }), undefined)
      assert.equal(resolve({ ...model, provider: undefined }), undefined)
    }
    await assert.rejects(() => saveSetting('model', { ...model, apiKey: ' ' }, raw), /API key/)
  }
  const router = preset('openrouter', { sharedVoice: 'Kore', sharedTtsModel: 'google/gemini-2.5-flash-tts' })
  const openai = selectProvider(router, 'openai-official')
  assert.equal(openai.apiKey, '')
  assert.equal(openai.speech.sharedVoice, undefined)
  assert.equal(replyTts({ ...openai, apiKey }).voice, 'marin')
  const custom = selectProvider(router, 'openai-completions')
  assert.equal(custom.speech.input, 'off')
  assert.equal(custom.speech.output, 'off')
  assert.equal(custom.apiKey, '')
  const own = preset('openrouter', { output: 'separate', tts: { endpoint: 'https://custom.example', apiKey: 'other' } })
  assert.equal(replyTts(own).apiKey, 'other')
  assert.equal(replyTts(own).transport, 'deepseek')
  assert.equal(composerAsr(own).apiKey, apiKey)
})

test('OpenAI and OpenRouter send chat, ASR and speech to their own endpoints using the same authorization', async t => {
  let base
  const fetch = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer ' + apiKey)
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.ok(url.startsWith(base + '/') && !url.includes(apiKey))
    if (url.endsWith('/audio/transcriptions')) return Response.json({ text: 'Hello' })
    if (url.endsWith('/audio/speech')) return new Response('audio')
    assert.equal(url, base + '/chat/completions')
    const choice = { delta: { content: 'Hey' }, finish_reason: 'stop' }
    return new Response('data: ' + JSON.stringify({ choices: [choice] }) + '\n\ndata: [DONE]\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } })
  })
  for (const [id, root, modelId, asrId, ttsId, voice, format] of [
    ['openai-official', 'https://api.openai.com/v1', 'gpt-5.4-mini', 'gpt-transcribe', 'gpt-4o-mini-tts', 'marin', 'wav'],
    ['openrouter', 'https://openrouter.ai/api/v1', 'openai/gpt-5.4-mini', 'openai/gpt-transcribe', 'x-ai/grok-voice-tts-1.0', 'eve', 'mp3'],
  ]) {
    base = root
    const model = preset(id, { sharedTtsModel: ttsId })
    const signal = new AbortController().signal
    const audio = new Blob(['RIFF'], { type: 'audio/wav' })
    const text = await transcribeSpeech(audio, composerAsr(model), signal)
    const form = fetch.mock.calls.at(-1).arguments[1].body
    assert.equal(form.get('model'), asrId)
    assert.equal(form.get('file').name, 'recording.wav')
    const user = { type: 'user', parts: [{ type: 'text', payload: { text } }] }
    const events = await Array.fromAsync(runAgent([user], validateModel(model), { mcpServers: {} }, signal, undefined, false, undefined, true))
    const chat = JSON.parse(fetch.mock.calls.at(-1).arguments[1].body)
    assert.equal(chat.model, modelId)
    assert.equal(chat.thinking, undefined)
    assert.equal(chat.messages.at(-1).content, 'Hello')
    assert.ok(!JSON.stringify(chat).includes(apiKey))
    const config = replyTts(model)
    assert.equal(streamingVoiceUrl(config), undefined)
    await synthesize(events.at(-1).message.parts[0].payload.text, config, signal)
    const request = JSON.parse(fetch.mock.calls.at(-1).arguments[1].body)
    assert.deepEqual(request, { model: ttsId, input: 'Hey', voice, response_format: format })
  }
  assert.equal(fetch.mock.callCount(), 6)
  const alternate = preset('openrouter', { sharedAsrModel: 'elevenlabs/scribe-v2', sharedTtsModel: 'google/gemini-2.5-flash-tts', sharedVoice: 'Puck' })
  assert.equal(composerAsr(alternate).model, 'elevenlabs/scribe-v2')
  assert.equal(replyTts(alternate).format, 'wav')
  assert.equal(replyTts(alternate).voice, 'Puck')
})

function playback(t, connection) {
  const sources = [], controller = new AbortController()
  const end = t.mock.fn(), first = t.mock.fn()
  const ctx = {
    currentTime: 1, destination: {},
    createBuffer: (_, size, rate) => {
      const samples = new Float32Array(size)
      return { getChannelData: () => samples, duration: size / rate, rate }
    },
    createBufferSource() {
      const source = { start: t.mock.fn(), stop: t.mock.fn(), connect: t.mock.fn(), disconnect: t.mock.fn() }
      sources.push(source)
      return source
    },
    decodeAudioData: async () => ({ duration: 0.4 }),
  }
  const reader = streamProviderSpeech(connection, ctx, controller.signal, end, { output: 'call-gain', onAudio: first })
  t.after(reader.cancel)
  return { reader, sources, end, first, controller }
}

test('OpenAI Realtime preconnects with an ephemeral socket token, streams PCM, and flushes queued text', async t => {
  const sockets = []
  replaceGlobal(t, 'WebSocket', class {
    constructor(url, protocols) { sockets.push(this); Object.assign(this, { url, protocols, sent: [] }) }
    send(data) { this.sent.push(JSON.parse(data)) }
    receive(data) { this.onmessage({ data: JSON.stringify(data) }) }
    close() { this.closed = true }
  })
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({ value: 'ek_temporary' }))
  const cfg = replyTts(preset('openai-official', { sharedVoice: 'cedar' }))
  const { reader, sources, end, first } = playback(t, cfg)
  reader.preconnect()
  await tick()
  const [ws] = sockets
  const [url, init] = request.mock.calls[0].arguments
  assert.equal(url, 'https://api.openai.com/v1/realtime/client_secrets')
  assert.equal(init.headers.Authorization, 'Bearer ' + apiKey)
  assert.equal(JSON.parse(init.body).session.audio.output.voice, 'cedar')
  assert.equal(ws.url, 'wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini')
  assert.deepEqual(ws.protocols, ['realtime', 'openai-insecure-api-key.ek_temporary'])
  reader.update('<think>hidden</think>One.', false)
  assert.equal(ws.sent.length, 0)
  ws.receive({ type: 'session.created' })
  reader.update('<think>hidden</think>One. Two', false)
  reader.finishInput()
  assert.equal(ws.sent.length, 1)
  assert.equal(ws.sent[0].response.conversation, 'none')
  assert.equal(ws.sent[0].response.input[0].content[0].text, 'One.')
  assert.ok(!JSON.stringify(ws.sent).includes('hidden'))
  for (let i = 0; i < 2; i++) {
    ws.receive({ type: 'response.output_audio.delta', delta: btoa('\x00\x40') })
    ws.receive({ type: 'response.done', response: { status: 'completed' } })
  }
  assert.equal(ws.sent[1].response.input[0].content[0].text, 'Two')
  assert.equal(sources[0].buffer.rate, 24000)
  assert.equal(sources[0].buffer.getChannelData()[0], 0.5)
  assert.equal(sources[0].connect.mock.calls[0].arguments[0], 'call-gain')
  assert.equal(first.mock.callCount(), 1)
  assert.equal(end.mock.callCount(), 0)
  for (const source of sources) source.onended()
  assert.equal(ws.closed, true)
  assert.deepEqual(end.mock.calls[0].arguments, [undefined, true])
})

test('OpenRouter begins on a phrase and cancels both buffered playback and an in-flight request', async t => {
  const pending = Promise.withResolvers()
  let count = 0
  const fetch = t.mock.method(globalThis, 'fetch', async () => ++count === 1 ? new Response('audio') : pending.promise)
  const { reader, sources, first, controller, end } = playback(t, replyTts(preset('openrouter')))
  reader.preconnect()
  reader.update('Hello', false)
  assert.equal(fetch.mock.callCount(), 0)
  reader.update('Hello!', false)
  await tick()
  assert.equal(sources.length, 1)
  reader.update('Hello! Next sentence.', true)
  assert.equal(fetch.mock.callCount(), 2)
  controller.abort()
  assert.equal(fetch.mock.calls[1].arguments[1].signal.aborted, true)
  assert.equal(sources[0].stop.mock.callCount(), 1)
  pending.resolve(new Response('late'))
  await tick()
  assert.equal(first.mock.callCount(), 1)
  assert.equal(end.mock.callCount(), 1)
  assert.equal(sources.length, 1)
})

test('no fallback to another provider after an invalid Realtime credential or a speech service error', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.json({ value: apiKey }))
  const openai = playback(t, replyTts(preset('openai-official')))
  openai.reader.update('test', true)
  await tick()
  assert.match(openai.end.mock.calls[0].arguments[0].message, /Invalid TTS/)
  request.mock.mockImplementation(async () => new Response('', { status: 403 }))
  const router = playback(t, replyTts(preset('openrouter')))
  router.reader.update('test', true)
  await tick()
  assert.match(router.end.mock.calls[0].arguments[0].message, /403/)
  assert.equal(request.mock.callCount(), 2)
})
