import test from 'node:test'
import assert from 'node:assert/strict'
import { imageTools } from '../src/chat/image-generation.ts'
import { imagePreferences, providerPreset } from '../src/chat/providers.ts'
import { readModel, saveSetting, selectProvider, speechPreferences, validateModel } from '../src/chat/settings.ts'
import { runAgent } from '../src/chat/browser-agent.js'
import { replayMessages } from '../src/chat/transcript.ts'
import { transcriptRows } from '../src/chat/transcriptRows.ts'
import { exportChats, previewBackups } from '../src/chat/chatBackup.ts'

const apiKey = 'fixture-image-key'
const signal = new AbortController().signal
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
function configured(provider, image = {}) {
  const preset = selectProvider({ baseUrl: '', apiKey: '' }, provider)
  return { ...preset, apiKey, speech: speechPreferences(),
    imageGeneration: { ...imagePreferences(providerPreset(provider)), enabled: true, ...image } }
}

test('image generation is opt-in, pinned to its provider and saved with a single key', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  let raw = null
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => raw, setItem: (_, value) => { raw = value },
  } })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  for (const id of ['openai-official', 'openrouter']) {
    const model = configured(id, { ratio: '2:3', endpoint: 'https://elsewhere.invalid', apiKey: 'ignore' })
    assert.deepEqual(imageTools({ ...model, imageGeneration: undefined }), [])
    assert.deepEqual(imageTools(configured(id, { enabled: false })), [])
    assert.deepEqual(imageTools(configured(id, { model: 'unavailable' })), [])
    assert.throws(() => saveSetting('model', { ...model, apiKey: ' ' }, raw), /API key/)
    saveSetting('model', { ...model, baseUrl: 'https://elsewhere.invalid' }, raw)
    assert.equal(raw.split(apiKey).length - 1, 1)
    assert.doesNotMatch(raw, /elsewhere|ignore/)
    const saved = validateModel(readModel())
    assert.equal(saved.baseUrl, model.baseUrl)
    assert.equal(saved.imageGeneration.ratio, '2:3')
    assert.equal(imageTools(saved).length, 1)
    for (const other of ['deepseek-official', 'anthropic-messages', 'openai-completions', id === 'openrouter' ? 'openai-official' : 'openrouter']) {
      assert.equal(selectProvider(saved, other).imageGeneration, undefined)
    }
    assert.deepEqual(imageTools({ ...model, provider: undefined }), [])
    assert.deepEqual(imageTools({ ...model, provider: 'deepseek-official' }), [])
  }
})

test('a prompt and the selected image settings reach only the official image API', async t => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer ' + apiKey)
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.method, 'POST')
    requests.push([url, JSON.parse(options.body)])
    return Response.json({ data: [{ b64_json: png }] })
  })
  for (const model of [
    configured('openai-official', { quality: 'low' }),
    configured('openrouter', { ratio: '2:3', quality: 'high' }),
    configured('openrouter', { model: 'openai/gpt-image-2.6-flare', quality: 'medium' }),
  ]) {
    const [tool] = imageTools({ ...model, baseUrl: 'https://elsewhere.invalid' })
    const args = { prompt: '  Cat  ', ...(model.imageGeneration.ratio === 'auto' && { aspect_ratio: '3:2' }) }
    const result = await tool.execute('call', args, signal)
    assert.equal(result.details.generatedImage.payload.data, png)
    assert.ok(!JSON.stringify(result.content).includes(png))
    await assert.rejects(tool.execute('duplicate', args, signal), /One image/)
  }
  assert.deepEqual(requests, [
    ['https://api.openai.com/v1/images/generations', { model: 'gpt-image-2.5-flare', prompt: 'Cat', n: 1, size: '1536x1024', quality: 'low' }],
    ['https://openrouter.ai/api/v1/images', { model: 'google/gemini-3.1-flash-image', prompt: 'Cat', n: 1, aspect_ratio: '2:3', response_format: 'b64_json' }],
    ['https://openrouter.ai/api/v1/images', { model: 'openai/gpt-image-2.6-flare', prompt: 'Cat', n: 1, aspect_ratio: '3:2', quality: 'medium', response_format: 'b64_json' }],
  ])
})

test('stopping a reply cancels an in-flight image request and discards late results', async t => {
  const controller = new AbortController()
  let requestSignal
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, init) => {
    requestSignal = init.signal
    return Response.json({ data: [{ b64_json: png }] })
  })
  const [tool] = imageTools(configured('openrouter'))
  const pending = tool.execute('call', { prompt: 'cat' }, controller.signal)
  assert.equal(requestSignal.aborted, false)
  controller.abort()
  assert.equal(requestSignal.aborted, true)
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 1)
})

test('image cancellation, rejected requests and invalid responses never trigger fallback or leak credentials', async t => {
  const model = configured('openai-official')
  const args = { prompt: 'cat' }
  const responses = [
    Response.json({ error: { message: apiKey } }, { status: 403 }),
    Response.json({ data: [{ url: 'https://elsewhere.invalid/cat.png' }] }),
    Response.json({ data: [{ b64_json: btoa('<svg></svg>') }] }),
    new Response('not JSON'),
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async () => responses.shift())
  const [tool] = imageTools(model)
  await assert.rejects(tool.execute('a', args, AbortSignal.abort()), { name: 'AbortError' })
  await assert.rejects(tool.execute('a', { prompt: ' ' }, signal), /Describe/)
  assert.equal(fetch.mock.callCount(), 0)
  await assert.rejects(tool.execute('a', args, signal), error => error.message.includes('403') && !error.message.includes(apiKey))
  await assert.rejects(tool.execute('retry', args, signal), /One image/)
  for (let i = 0; i < 3; i++) await assert.rejects(imageTools(model)[0].execute('a', args, signal), /supported PNG/)
  assert.equal(fetch.mock.callCount(), 4)
})

function stream(delta, finish_reason = 'stop') {
  return new Response('data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\ndata: [DONE]\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } })
}

test('generated images stay visible with collapsed tools, survive backups and never go into follow-up chat requests', async t => {
  const model = validateModel(configured('openrouter'))
  const mcp = { mcpServers: {} }
  const user = { type: 'user', parts: [{ type: 'text', payload: { text: 'Draw a cat' } }], created_time: 1 }
  let turn = 0, generations = 0
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body)
    assert.ok(!options.body.includes(png) && !options.body.includes(apiKey))
    if (url === model.baseUrl + '/images') {
      generations++
      assert.equal(body.prompt, 'Cat')
      assert.equal(body.aspect_ratio, undefined)
      return Response.json({ data: [{ b64_json: png }] })
    }
    assert.equal(url, model.baseUrl + '/chat/completions')
    if (++turn === 1) {
      assert.equal(body.tools, undefined)
      return stream({ content: 'OK' })
    }
    assert.ok(body.tools.some(item => item.function.name === 'generate_image'))
    if (turn === 2) return stream({ tool_calls: [{ index: 0, id: 'call', function: {
      name: 'generate_image', arguments: JSON.stringify({ prompt: 'Cat' }),
    } }] }, 'tool_calls')
    if (turn === 3) assert.equal(body.messages.at(-1).role, 'tool')
    return stream({ content: 'Done' })
  })
  await Array.fromAsync(runAgent([user], model, mcp, signal, 32))
  const events = await Array.fromAsync(runAgent([user], model, mcp, signal))
  const history = [user, ...events.filter(e => e.type === 'message').map(e => e.message)]
  const nodes = history.map((message, i) => ({ ...message, id: 'n' + i, parentId: i ? 'n' + (i - 1) : null }))
  assert.deepEqual(transcriptRows(nodes).map(row => row.kind), ['message', 'tools', 'message', 'message'])
  const image = transcriptRows(nodes)[2].message.parts[0]
  assert.equal(image.type, 'attachment')
  assert.equal(image.payload.mime, 'image/png')
  assert.equal(image.payload.data, png)
  assert.ok(!JSON.stringify(replayMessages(nodes, model)).includes(png))
  const source = { id: 'chat', name: 'cat', load: async () => ({ nodes, leafId: 'n3', preferred: {} }) }
  for (const [format, include] of [['backup', true], ['zip', true], ['backup', false]]) {
    const { blob, filename } = await exportChats([source], format, include)
    const [entry] = await previewBackups([new File([blob], filename)])
    const { tree } = await entry.read()
    const restored = tree.nodes[2].parts[1].payload
    if (include) assert.equal(restored.data, png)
    else assert.equal(restored.omitted, true)
  }
  await Array.fromAsync(runAgent([...nodes, user], model, mcp, signal, undefined, false, () => {}))
  assert.equal(generations, 1)
  assert.equal(turn, 4)
})
