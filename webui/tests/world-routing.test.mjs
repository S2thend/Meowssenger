import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createWorldTools } from '../src/plugins/world/tools.js'
import { navigationLinks, MapSources, resolveMap } from '../src/chat/map.ts'
import { recordMessage, replayMessages } from '../src/chat/transcript.ts'
import { transcriptRows } from '../src/chat/transcriptRows.ts'

const points = [[2.2945, 48.8584], [2.295, 48.86]]
const line = [points[0], [2.29458, 48.859], points[1]]
const encoded = '_qae|Agm\x60kCod@_Do}@gY'
const plan = (args, config = {}, signal = new AbortController().signal) =>
  createWorldTools(config)[1].execute('r1', { waypoints: points, ...args }, signal)

function verify(result, source) {
  const data = JSON.parse(result.content[0].text)
  assert.equal(data.source, source)
  const message = recordMessage({ role: 'toolResult', toolCallId: 'r1', toolName: 'plan_world_route', ...result, isError: false }, {})
  assert.deepEqual(transcriptRows([message])[0].sources, [source])
  const sources = new MapSources()
  sources.add(JSON.parse(JSON.stringify(message)))
  const artifact = resolveMap({ coordinateSystem: 'WGS84', routes: [{ name: 'A', ref: data.ref }] }, sources)
  assert.deepEqual(artifact.sources, [source])
  assert.deepEqual(artifact.routes[0].lines, [line])
  assert.deepEqual(artifact.routes[0].navigation, { waypoints: points, mode: data.mode })
  assert.ok(!JSON.stringify(replayMessages([message], {})).includes('2.29458'))
  return data
}

test('keyless OSRM and Valhalla share a public rate limit and preserve route geometry and attribution', async t => {
  const starts = []
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    starts.push(performance.now())
    assert.equal(options.redirect, 'error')
    assert.equal(options.credentials, 'omit')
    assert.ok(!url.includes('secret') && !url.includes('apiKey'))
    const { pathname, searchParams } = new URL(url)
    if (pathname === '/route') {
      assert.equal(options.headers['X-Client-Id'], 's2thend.github.io/Meowssenger')
      const query = JSON.parse(searchParams.get('json'))
      assert.equal(query.costing, 'auto')
      assert.deepEqual(query.costing_options, { auto: { use_tolls: 0, use_highways: 0 } })
      assert.equal(query.locations[0].lon, points[0][0])
      return Response.json({ trip: { units: 'kilometers', summary: { length: 0.287, time: 46 },
        legs: [{ shape: encoded, maneuvers: [{ instruction: 'Go left.' }] }] } })
    }
    assert.equal(pathname, '/routed-foot/route/v1/foot/2.2945,48.8584;2.295,48.86')
    assert.equal(searchParams.get('steps'), 'true')
    return Response.json({ code: 'Ok', routes: [{ geometry: { type: 'LineString', coordinates: line }, distance: 240, duration: 242,
      legs: [{ steps: [{ maneuver: { type: 'turn', modifier: 'right' }, name: 'A', distance: 45 }] }] }] })
  })
  const [a, b] = await Promise.all([plan({ mode: 'walk', instructions: true }),
    plan({ mode: 'drive', instructions: true, avoid: ['tolls', 'highways'] }, { apiKey: 'secret' })])
  assert.ok(starts[1] - starts[0] >= 1000)
  assert.deepEqual(verify(a, 'OSRM').directions, ['turn right A 45 m'])
  const car = verify(b, 'Valhalla')
  assert.equal(car.distanceMeters, 287)
  assert.deepEqual(car.directions, ['Go left.'])
  await assert.rejects(plan({ mode: 'transit', provider: 'valhalla' }))
  await assert.rejects(plan({ mode: 'walk', avoid: ['tolls'] }))
  await assert.rejects(plan({ mode: 'walk', provider: 'geoapify' }))
  await assert.rejects(plan({ mode: 'bicycle' }, {}, AbortSignal.timeout(10)), { name: 'TimeoutError' })
  assert.equal(fetch.mock.callCount(), 2)
})

test('Transitous and custom MOTIS use v2 and handle missing rail distances, bad tracks and unsupported endpoints', async t => {
  let shape = encoded
  const fetch = t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url)
    assert.ok(pathname.endsWith('/api/v2/plan'))
    assert.equal(searchParams.get('fromPlace'), '48.8584,2.2945')
    assert.equal(searchParams.get('toPlace'), '48.86,2.295')
    return Response.json({ itineraries: [{ duration: 300, legs: [
      { mode: 'RAIL', routeShortName: 'RE', from: { name: 'A' }, to: { name: 'B' }, legGeometry: { points: shape } },
    ] }] })
  })
  const args = { mode: 'transit' }
  const trip = verify(await plan(args), 'Transitous')
  assert.equal(trip.distanceMeters, undefined)
  assert.deepEqual(trip.directions, ['RAIL RE A → B'])
  assert.ok(fetch.mock.calls[0].arguments[0].startsWith('https://api.transitous.org/api/v2/plan?'))
  const config = { apiKey: 'secret', motisUrl: 'https://test.example/motis/' }
  verify(await plan(args, config), 'MOTIS')
  assert.ok(fetch.mock.calls[1].arguments[0].startsWith('https://test.example/motis/api/v2/plan?'))
  assert.ok(!fetch.mock.calls[1].arguments[0].includes('secret'))
  for (const motisUrl of ['http://remote.org', 'https://key@test.example', 'file:///bad', 'https://test.example/?key=x']) {
    await assert.rejects(plan(args, { motisUrl }))
  }
  await assert.rejects(plan({ ...args, waypoints: [...points, points[0]] }))
  assert.equal(fetch.mock.callCount(), 2)
  shape = '~~~~~~~~~~~~~~'
  await assert.rejects(plan(args), /geometry/)
  shape = encoded.slice(0, -1)
  await assert.rejects(plan(args), /geometry/)
})

test('navigation uses verified endpoints in lat,lon order and respects mobile waypoint limits', () => {
  const links = navigationLinks({ waypoints: line, mode: 'bicycle' })
  const google = new URL(links.google)
  const apple = new URL(links.apple)
  assert.equal(google.origin, 'https://www.google.com')
  assert.equal(apple.origin, 'https://maps.apple.com')
  assert.equal(google.searchParams.get('origin'), '48.8584,2.2945')
  assert.equal(apple.searchParams.get('destination'), '48.86,2.295')
  assert.equal(apple.searchParams.get('waypoint'), google.searchParams.get('waypoints'))
  assert.equal(google.searchParams.get('travelmode'), 'bicycling')
  assert.equal(apple.searchParams.get('mode'), 'cycling')
  assert.equal(navigationLinks({ waypoints: [...line, ...line] }).google, undefined)
  assert.equal(new URL(navigationLinks({ waypoints: [points[0]] }).google).searchParams.has('origin'), false)
})
