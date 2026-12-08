import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pluginTools } from '../src/plugins/index.ts'

test('the opt-in location tool releases the device watch on success, denial, timeout and cancellation', async t => {
  let success, failure, watches = 0, cleared = 0
  const geo = {
    watchPosition(ok, fail) { success = ok; failure = fail; return ++watches },
    clearWatch(id) { assert.equal(id, watches); cleared++ },
  }
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation: geo } })
  t.after(() => { if (original) Object.defineProperty(globalThis, 'navigator', original); else delete globalThis.navigator })
  assert.deepEqual(await pluginTools({ location: { enabled: false } }), [])
  const [tool] = await pluginTools({ location: { enabled: true } })
  assert.equal(tool.name, 'get_current_location')
  assert.equal(watches, 0)
  const controller = new AbortController()
  const run = () => tool.execute('call', {}, controller.signal)
  const position = run()
  success({ coords: { longitude: 120.1, latitude: 30.2, accuracy: 15 }, timestamp: 1000 })
  assert.deepEqual(JSON.parse((await position).content[0].text), {
    longitude: 120.1, latitude: 30.2, accuracyMeters: 15, coordinateSystem: 'WGS84', measuredAt: new Date(1000).toISOString(),
  })
  for (const [code, expected] of [[1, /denied/], [2, /determine/], [3, /timed out/]]) {
    const pending = run()
    failure({ code })
    await assert.rejects(pending, expected)
  }
  const pending = run()
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  await assert.rejects(run(), { name: 'AbortError' })
  assert.equal(watches, 5)
  assert.equal(cleared, watches)
})
