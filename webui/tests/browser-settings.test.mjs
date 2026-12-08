import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readModel, readMcp, saveSetting, validateMcp } from '../src/chat/settings.ts'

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
  assert.equal(readModel().baseUrl, '')
  const first = saveSetting('model', model, null)
  assert.deepEqual(readModel(), model)
  assert.equal(first.temporary, false)
  assert.throws(() => saveSetting('model', model, null), /another tab/)
  const list = { mcpServers: { example: { url: 'https://example.com/mcp', enabled: false } } }
  saveSetting('mcp', list, null)
  assert.deepEqual(readMcp(), list)
  assert.throws(() => validateMcp({ mcpServers: { local: { command: 'node' } } }), /stdio/)
  assert.throws(() => validateMcp({ mcpServers: { local: { url: 'file:///tmp/example' } } }), /HTTP/)
  blocked = true
  const changed = { ...model, id: 'tab-only' }
  assert.equal(saveSetting('model', changed, first.revision).temporary, true)
  assert.deepEqual(readModel(), changed)
  assert.equal(forbidden.mock.callCount(), 0)
})
