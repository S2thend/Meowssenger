import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plugins, pluginTools, withPluginDefaults, validatePluginSettings } from '../src/plugins/index.ts'
import { composerAsr, speechPreferences, replyTts, validateModel, readModel, readMcp, readOtherTools, readAsr, validateAsr, saveSetting, validateMcp } from '../src/chat/settings.ts'

test('browser settings persist per origin and work in memory when persistent storage is blocked', t => {
  const values = new Map()
  let blocked = false
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) {
      if (blocked) throw new Error('Storage is blocked')
      values.set(key, value)
    },
  }
  const globals = { localStorage: storage, location: { protocol: 'https:' } }
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => { if (original) Object.defineProperty(globalThis, key, original); else delete globalThis[key] })
  }
  const forbidden = t.mock.method(globalThis, 'fetch', () => { throw new Error('Settings must never use a network API') })
  const model = { api: 'openai-completions', id: 'custom', apiKey: 'test-only', baseUrl: 'https://model.example/v1' }
  assert.equal(readModel().provider, 'deepseek-official')
  assert.equal(readModel().id, 'deepseek-flash')
  values.set('meow-model-port', '9071')
  assert.equal(readModel().baseUrl, 'http://localhost:9071/v1')
  values.delete('meow-model-port')
  const first = saveSetting('model', model, null)
  assert.deepEqual(readModel(), { ...model, maxRoundsPerReply: 160 })
  assert.equal(first.temporary, false)
  assert.throws(() => saveSetting('model', model, null), /another tab/)
  assert.equal(validateModel({ ...model, maxRoundsPerReply: 250 }).maxRoundsPerReply, 250)
  for (const invalid of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => saveSetting('model', { ...model, maxRoundsPerReply: invalid }, first.revision), /positive whole number/)
  }
  assert.deepEqual(readOtherTools(), { autoSuggest: { enabled: false }, history: { enabled: true }, world: { enabled: true, apiKey: '', motisUrl: '' }, location: { enabled: false }, amap: { enabled: true, apiKey: '' } })
  const tools = saveSetting('tools', { ...readOtherTools(), location: { enabled: true } }, null)
  assert.equal(readOtherTools().location.enabled, true)
  saveSetting('tools', { amap: { enabled: true, apiKey: ' test-only ' } }, tools.revision)
  assert.deepEqual(readOtherTools(), { autoSuggest: { enabled: false }, history: { enabled: true }, world: { enabled: true, apiKey: '', motisUrl: '' }, location: { enabled: false }, amap: { enabled: true, apiKey: 'test-only' } })
  const list = { mcpServers: { example: { url: 'https://example.com/mcp', enabled: false } } }
  saveSetting('mcp', list, null)
  assert.deepEqual(readMcp(), list)
  assert.throws(() => validateMcp({ mcpServers: { local: { command: 'node' } } }), /stdio/)
  assert.throws(() => validateMcp({ mcpServers: { local: { url: 'file:///tmp/example' } } }), /HTTP/)
  assert.equal(readAsr().endpoint, '')
  const voice = saveSetting('asr', { endpoint: 'https://asr.example/v1', model: '', apiKey: 'test' }, null)
  assert.deepEqual(readAsr(), { endpoint: 'https://asr.example/v1/audio/transcriptions', model: 'whisper-1', apiKey: 'test' })
  const custom = { endpoint: 'https://asr.example/custom?lang=zh', model: 'custom', apiKey: '' }
  assert.deepEqual(validateAsr(custom), custom)
  assert.throws(() => validateAsr({ ...custom, endpoint: 'file:///asr' }), /HTTP/)
  saveSetting('asr', { ...voice.value, endpoint: '' }, voice.revision)
  assert.deepEqual(readAsr(), { endpoint: '', model: 'whisper-1', apiKey: '' })
  blocked = true
  const changed = { ...model, id: 'tab-only', maxRoundsPerReply: 12 }
  const tab = saveSetting('model', changed, first.revision)
  assert.equal(tab.temporary, true)
  assert.deepEqual(readModel(), changed)
  blocked = false
  assert.equal(saveSetting('model', model, tab.revision).temporary, false)
  assert.equal(readModel().id, 'custom')
  assert.equal(forbidden.mock.callCount(), 0)
})

test('DeepSeek Official pins its endpoints and resolves voice from the saved model key', () => {
  const custom = { endpoint: 'https://asr.example/transcribe', model: 'custom', apiKey: 'custom-key' }
  const speech = { ...speechPreferences(undefined, custom), input: 'shared', output: 'shared', autoRead: true }
  const input = { provider: 'deepseek-official', api: 'openai-completions', id: 'deepseek-flash',
    baseUrl: 'https://old-provider.example', apiKey: ' official-key ', speech }
  const model = { ...validateModel(input), speech }
  assert.equal(validateModel({ ...input, maxRoundsPerReply: 4 }).maxRoundsPerReply, 4)
  assert.equal(model.baseUrl, 'https://api.deepseek.com')
  assert.deepEqual(composerAsr(model), { endpoint: 'https://api.deepseek.com/v1/tools/asr', model: '', apiKey: 'official-key' })
  assert.equal(replyTts(model).apiKey, 'official-key')
  assert.equal(replyTts(model).autoRead, true)
  assert.equal(composerAsr({ ...model, apiKey: 'rotated' }).apiKey, 'rotated')
  assert.equal(composerAsr({ ...model, speech: { ...speech, input: 'off' } }), undefined)
  assert.equal(composerAsr({ ...model, speech: { ...speech, input: 'separate' } }), custom)
  assert.equal(composerAsr({ ...model, provider: undefined }), undefined)
  assert.equal(replyTts({ ...model, provider: undefined }), undefined)
  assert.deepEqual(composerAsr(undefined, custom), custom)
  assert.throws(() => validateModel({ ...input, apiKey: ' ' }), /DeepSeek API key/)
})


test('plugin registration preserves saved configs and only exposes configured, enabled tools', async () => {
  const existing = { amap: { apiKey: 'example', enabled: true }, other: { enabled: false, host: 'example' } }
  assert.deepEqual(withPluginDefaults(existing), { ...existing, autoSuggest: { enabled: false }, history: { enabled: true }, world: { enabled: true, apiKey: '', motisUrl: '' }, location: { enabled: false } })
  assert.deepEqual(validatePluginSettings(existing).other, existing.other)
  assert.ok(plugins.some(plugin => plugin.id === 'amap' && plugin.fields.some(field => field.name === 'apiKey')))
  assert.deepEqual((await pluginTools(existing)).map(tool => tool.name), ['plan_route', 'search_places', 'convert_to_amap'])
  assert.deepEqual(await pluginTools({ amap: { apiKey: 'example', enabled: false } }), [])
  assert.deepEqual(await pluginTools({ amap: { apiKey: '', enabled: true } }), [])
})

test('map defaults upgrade untouched legacy entries and preserve configured providers and subsequent opt-outs', async t => {
  let raw = null
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: name => name === 'meow-settings-v1-tools' ? raw : null,
    setItem: (_, value) => { raw = value },
  } })
  t.after(() => { if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else delete globalThis.localStorage })
  const names = async () => (await pluginTools(readOtherTools())).map(tool => tool.name)
  const overseas = ['search_world_places', 'plan_world_route']
  assert.deepEqual(await names(), overseas)
  const old = { autoSuggest: { enabled: true }, location: { enabled: false },
    amap: { enabled: true, apiKey: 'amap-key' }, world: { enabled: false, apiKey: '', motisUrl: '' } }
  raw = JSON.stringify(old)
  assert.deepEqual(await names(), ['plan_route', 'search_places', 'convert_to_amap', ...overseas])
  assert.equal(readOtherTools().autoSuggest.enabled, true)
  assert.equal(readOtherTools().amap.apiKey, 'amap-key')
  const upgraded = readOtherTools()
  upgraded.world.enabled = false
  saveSetting('tools', upgraded, raw)
  assert.equal(readOtherTools().world.enabled, false)
  assert.deepEqual(await names(), ['plan_route', 'search_places', 'convert_to_amap'])
  raw = JSON.stringify({ ...old, amap: { enabled: false, apiKey: 'amap-key' },
    world: { enabled: false, apiKey: '', motisUrl: 'https://example.org' } })
  assert.deepEqual(await names(), [])
  raw = JSON.stringify({ ...old, amap: { enabled: false, apiKey: '' }, world: { enabled: false, apiKey: 'world-key' } })
  assert.equal(readOtherTools().amap.enabled, true)
  assert.equal(readOtherTools().world.enabled, false)
  assert.deepEqual(await names(), [])
  assert.deepEqual(await pluginTools({ amap: { apiKey: '  ', enabled: true } }), [])
})
