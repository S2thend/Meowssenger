import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pluginTools, plugins } from '../src/plugins/index.ts'
import { createWorldTools } from '../src/plugins/world/tools.js'
import { artifactTools, readArtifacts } from '../src/chat/artifacts.ts'
import { MapSources, resolveMap } from '../src/chat/map.ts'
import { runAgent } from '../src/chat/browser-agent.js'
import { recordMessage, replayMessages } from '../src/chat/transcript.ts'
import { validateToolArguments } from '../src/chat/pi/support.js'
import { placePreviewUrl } from '../src/chat/amap-places.ts'
import { transcriptRows } from '../src/chat/transcriptRows.ts'

const signal = new AbortController().signal
const settings = { world: { enabled: true, apiKey: '' } }
const geoKey = 'test-geo-only'
const paris = [2.2945, 48.8584]
const nearby = [2.295, 48.86]
const lines = [[paris, [2.29458, 48.859], nearby]]
function feature(name, coordinates) {
  return { geometry: { type: 'Point', coordinates }, properties: { name, city: 'Paris', osm_value: 'restaurant' } }
}
const route = {
  geometry: { type: 'MultiLineString', coordinates: lines },
  properties: { distance: 235, time: 200, legs: [{ steps: [{ instruction: { text: 'Turn left.' } }] }] },
}
function mockMap(t, get) {
  return t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    assert.equal(options.referrerPolicy, 'no-referrer')
    const { origin, searchParams, pathname } = new URL(url)
    const response = get(origin, pathname, Object.fromEntries(searchParams))
    return response instanceof Response ? response : Response.json({ features: response })
  })
}
async function call(tool, args) {
  const result = await tool.execute('c1', validateToolArguments(tool, { arguments: args }), signal)
  assert.ok(!JSON.stringify(result).includes(geoKey))
  return JSON.parse(result.content[0].text)
}
function resultMessage(name, data) {
  return { type: 'tool', parts: [{ type: 'tool_output', payload: {
    tool_name: name, tool_call_id: 'c1', is_error: false, content: [{ type: 'text', text: JSON.stringify(data) }],
  } }] }
}

test('keyless Photon resolves names and nearby categories with a WGS84 ref and filters outliers', async t => {
  const sources = new MapSources()
  const tools = await pluginTools(settings, sources)
  assert.deepEqual(tools.map(t => t.name), ['search_world_places', 'plan_world_route'])
  const [search] = tools
  const request = mockMap(t, (origin, path, params) => {
    assert.equal(origin, 'https://photon.komoot.io')
    assert.equal(params.apiKey, undefined)
    if (path === '/api/') {
      assert.equal(params.q, 'Eiffel Tower, Paris')
      return [feature('Tour Eiffel', paris)]
    }
    assert.equal(path, '/reverse')
    assert.equal(params.lon, String(paris[0]))
    assert.equal(params.lat, String(paris[1]))
    assert.equal(params.radius, '1.5')
    assert.equal(params.osm_tag, 'amenity:restaurant')
    return [feature('Too far', [12, 48]), feature('Cafe', nearby), feature('Bad', [2, 92])]
  })
  const found = await call(search, { query: 'Eiffel Tower, Paris' })
  assert.equal(found.source, 'Photon')
  sources.add(resultMessage(search.name, found))
  const { places } = await call(search, { center: found.places[0].ref, category: 'restaurant' })
  assert.deepEqual(places.map(p => p.name), ['Cafe'])
  assert.equal(places[0].address, 'Paris')
  assert.ok(places[0].distanceMeters > 100 && places[0].distanceMeters < 200)
  await assert.rejects(call(search, { category: 'hotel', center: 'current' }), /disabled/)
  await assert.rejects(call(search, { category: 'hotel', center: [20, 110] }))
  await assert.rejects(call(search, { query: 'Paris', center: paris }))
  await assert.rejects(search.execute('x', { query: 'Paris' }, AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(request.mock.callCount(), 2)
})

test('optional key picks Geoapify, current position is opt-in and an HTTP failure never discloses a key or falls back', async t => {
  const [search, plan] = createWorldTools({ apiKey: geoKey }, async () => ({ coords: { longitude: 2.2945, latitude: 48.8584 } }))
  assert.equal(plan.name, 'plan_world_route')
  const request = mockMap(t, (origin, path, params) => {
    assert.equal(origin, 'https://api.geoapify.com')
    assert.equal(params.apiKey, geoKey)
    if (path === '/v1/geocode/search') return new Response(geoKey, { status: 401 })
    assert.equal(path, '/v2/places')
    assert.equal(params.categories, 'commercial.supermarket')
    assert.equal(params.filter, 'circle:2.2945,48.8584,800')
    assert.equal(params.bias, 'proximity:2.2945,48.8584')
    return [feature('Store', nearby)]
  })
  assert.equal((await call(search, { category: 'supermarket', center: 'current', radius_m: 800 })).places[0].name, 'Store')
  await assert.rejects(call(search, { query: 'Paris' }), e => e.message.includes('401') && !e.message.includes(geoKey))
  assert.equal(request.mock.callCount(), 2)
})

test('settings can test Photon with public coordinates even without GPS permission', async t => {
  mockMap(t, (origin, path, params) => {
    assert.equal(path, '/reverse')
    assert.equal(params.limit, '1')
    return [feature('Cafe', nearby)]
  })
  assert.match(await plugins.find(p => p.id === 'world').test.run({}, signal), /Photon/)
})

test('Amap refs only work for GCJ-02, allow coordinate-only previews and support multiple switchable routes', () => {
  const sources = new MapSources()
  sources.add(resultMessage('search_places', { source: 'Amap', coordinateSystem: 'GCJ-02',
    places: [{ id: 'B001', name: 'A;B', location: '120,30' }] }))
  const markers = [{ ref: 'B001' }, { name: 'B', lng: 120.1, lat: 30.02 }]
  const routes = ['walk', 'car'].map(mode => ({ name: mode, from: 1, to: 2, mode }))
  const input = { coordinateSystem: 'GCJ-02', markers, routes }
  const resolved = resolveMap(input, sources)
  assert.equal(resolved.routes[1].directions.mode, 'car')
  assert.deepEqual(resolved.routes[0].directions.from, { lng: 120, lat: 30, name: 'A B' })
  const preview = new URL(placePreviewUrl({ name: 'A', location: '120,30' }))
  assert.equal(preview.pathname, '/ssr/embed/place')
  assert.equal(preview.searchParams.has('id'), false)
  assert.throws(() => resolveMap({ coordinateSystem: 'WGS84', markers }, sources))
  assert.throws(() => resolveMap({ ...input, markers: Array(11).fill(markers[1]) }, sources))
  assert.throws(() => resolveMap({ ...input, routes: [{ ...routes[0], to: 3 }] }, sources))
  assert.throws(() => resolveMap({ ...input, routes: [{ name: 'X', path: lines[0] }] }, sources))
})

test('map tool accepts grouped routes and pins and rejects empty, injected, ambiguous and invalid data', async () => {
  const [create, update] = artifactTools([])
  for (const tool of [create, update]) {
    assert.match(tool.description, /GCJ-02/)
    assert.match(tool.description, /WGS84/)
    assert.match(tool.description, /simultaneous/)
  }
  const markers = [{ name: 'A', lng: 2, lat: 48, current: true }]
  const routes = [{ name: 'Loop', group: 'Day 1', path: lines[0] }, { name: 'Return', group: 'Day 2', path: lines[0].toReversed() }]
  const args = content => ({ title: 'Test map', type: 'map', content: { coordinateSystem: 'WGS84', ...content } })
  const valid = args({ markers, routes })
  validateToolArguments(create, { arguments: valid })
  const id = (await create.execute('create', valid, signal)).content[0].text
  await update.execute('update', { ...args({ markers }), id }, signal)
  for (const data of [{}, { markers: [] }, { markers, url: 'https://invalid.example' },
    { markers: [{ ref: 'p_123', ...markers[0] }] }, { markers: [{ ...markers[0], lat: 95 }] },
    { routes: [{ name: 'x', from: 1, to: 2, mode: 'car' }] },
    { routes: [{ name: 'x', path: [[48, 2], [48, 99]] }] }, { markers, coordinateSystem: 'unknown' }]) {
    await assert.rejects(create.execute('invalid', args(data), signal))
  }
})

test('route uses lat,lon on the wire and keeps GeoJSON local across history replay, edits and forks', async t => {
  const [, plan] = createWorldTools({ apiKey: geoKey })
  mockMap(t, (_origin, path, params) => {
    assert.equal(path, '/v1/routing')
    assert.equal(params.waypoints, '48.8584,2.2945|48.86,2.295')
    return [route]
  })
  const result = await plan.execute('r1', { waypoints: [paris, nearby], mode: 'walk', instructions: true }, signal)
  const { ref, directions } = JSON.parse(result.content[0].text)
  assert.deepEqual(directions, ['Turn left.'])
  const tool = recordMessage({ role: 'toolResult', toolCallId: 'r1', toolName: plan.name, ...result, isError: false }, {})
  const bot = (id, name, args) => ({ type: 'bot', parts: [{ type: 'tool_call', payload: { tool_call_id: id, tool_name: name, arguments: args } }] })
  const original = [bot('r1', plan.name, {}), tool]
  assert.ok(!JSON.stringify(replayMessages(original, {})).includes('2.29458'))
  const args = { title: 'Paris', type: 'map', content: { coordinateSystem: 'WGS84', routes: [{ ref, name: 'Walk' }] } }
  const [create] = artifactTools(original)
  const id = (await create.execute('m1', args, signal)).content[0].text
  const output = recordMessage({ role: 'toolResult', toolCallId: 'm1', toolName: create.name, isError: false, content: [{ type: 'text', text: id }] }, {})
  const mapHistory = [bot('m1', create.name, args), output]
  const history = JSON.parse(JSON.stringify([...original, ...mapHistory]))
  assert.deepEqual(readArtifacts(history).get(id).content.routes[0].lines, lines)
  assert.deepEqual(transcriptRows(history)[0].sources, ['Geoapify'])
  assert.equal(readArtifacts(mapHistory).size, 0)
  await assert.rejects(artifactTools([])[0].execute('orphan', args, signal))
  history[1].parts[0].payload.routeGeometry = [[[0, 100], [2, 0]]]
  assert.equal(readArtifacts(history).size, 0)
})

test('the agent resolves place and route refs in a single reply without sending geometry or map keys to the model', async t => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k =>
    k === 'meow-settings-v1-tools' ? JSON.stringify({ world: { enabled: true, apiKey: geoKey } }) : null } })
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'localStorage', saved); else delete globalThis.localStorage })
  let turn = 0, markers
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.startsWith('https://api.geoapify.com/')) {
      return Response.json({ features: url.includes('/routing?') ? [route] : [feature('A', paris), feature('B', nearby)] })
    }
    const body = JSON.parse(options.body)
    assert.ok(!options.body.includes(geoKey) && !options.body.includes('2.29458'))
    const last = body.messages.at(-1).content
    let name, args
    if (++turn === 1) {
      name = 'search_world_places'
      args = { category: 'restaurant', center: paris }
    } else if (turn === 2) {
      markers = JSON.parse(last).places.map(({ ref }) => ({ ref }))
      name = 'plan_world_route'
      args = { waypoints: markers.map(p => p.ref), mode: 'walk' }
    } else if (turn === 3) {
      name = 'create_artifact'
      args = { type: 'map', title: 'Paris', content: { coordinateSystem: 'WGS84', markers, routes: [{ name: 'Walk', ref: JSON.parse(last).ref }] } }
    }
    const delta = name ? { tool_calls: [{ index: 0, id: 'c' + turn, function: { name, arguments: JSON.stringify(args) } }] } : { content: 'Done' }
    const frame = JSON.stringify({ choices: [{ index: 0, delta, finish_reason: name ? 'tool_calls' : 'stop' }] })
    return new Response('data: ' + frame + '\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
  })
  const user = { type: 'user', parts: [{ type: 'text', payload: { text: 'Paris' } }] }
  const model = { api: 'openai-completions', id: 'test', apiKey: 'fixture', baseUrl: 'https://model.example/v1' }
  const events = await Array.fromAsync(runAgent([user], model, { mcpServers: {} }, signal))
  const history = events.filter(e => e.type === 'message').map(e => e.message)
  assert.equal(turn, 4)
  assert.ok(history.every(m => !m.parts[0].payload.is_error))
  const [artifact] = readArtifacts(history).values()
  assert.deepEqual(artifact.content.markers.map(p => p.name), ['A', 'B'])
  assert.deepEqual(artifact.content.routes[0].lines, lines)
})
