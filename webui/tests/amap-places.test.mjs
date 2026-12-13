import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plugins, pluginTools } from '../src/plugins/index.ts'
import { openAt, placeSearchTool } from '../src/plugins/amap/places.js'
import { readPlaceList, placePreviewUrl, placesMapUrl } from '../src/chat/amap-places.ts'
import { validateToolArguments } from '../src/chat/pi/support.js'

const key = 'amap-fixture-only'
const signal = new AbortController().signal
const poi = { id: 'B001', name: '湖滨店', location: '120.16,30.25', adname: '上城区', address: '湖滨路',
  business: { rating: '4.6', cost: '85', opentime_today: '00:00-24:00', tel: '1234', tag: '杭帮菜' } }
function mockAmap(t, handle) {
  return t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const endpoint = new URL(url)
    assert.equal(endpoint.origin, 'https://restapi.amap.com')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.referrerPolicy, 'no-referrer')
    assert.equal(endpoint.searchParams.get('key'), key)
    return Response.json({ status: '1', ...handle(endpoint.pathname, Object.fromEntries(endpoint.searchParams)) })
  })
}
async function search(args, tool = placeSearchTool(key), abort = signal) {
  const { content } = await tool.execute('search', validateToolArguments(tool, { arguments: args }), abort)
  assert.ok(!JSON.stringify(content).includes(key))
  return JSON.parse(content[0].text)
}

test('testing a draft key uses a public example without device location and redacts failed credentials', async t => {
  const { run } = plugins.find(p => p.id === 'amap').test
  let reply = { pois: [poi] }
  const fetch = mockAmap(t, (path, params) => {
    assert.equal(path, '/v5/place/around')
    assert.equal(params.keywords, '公园')
    assert.equal(params.page_size, '1')
    return reply
  })
  await assert.rejects(run({ apiKey: ' ' }, signal), /Amap Web Service API key/)
  assert.equal(fetch.mock.callCount(), 0)
  assert.match(await run({ apiKey: ' ' + key + ' ' }, signal), /is available/)
  reply = { status: '0', info: 'INVALID_USER_KEY ' + key, infocode: '10001' }
  await assert.rejects(run({ apiKey: key }, signal), error => error.message.includes('10001') && !error.message.includes(key))
})

test('city search supports broad categories, any keyword, paging and a shared opt-in key', async t => {
  const tools = await pluginTools({ amap: { apiKey: key, enabled: true } })
  const tool = tools.find(tool => tool.name === 'search_places')
  let query
  mockAmap(t, (path, params) => {
    assert.equal(path, '/v5/place/text')
    assert.equal(params.region, '杭州市')
    assert.equal(params.city_limit, 'true')
    assert.equal(params.show_fields, 'business')
    assert.equal(params.page_size, '25')
    query = params
    return { count: '88', pois: [poi] }
  })
  for (const [category, code] of Object.entries({ restaurant: '050000', hotel: '100000', mall: '060100', supermarket: '060400', attraction: '110000' })) {
    const result = await search({ city: '杭州市', category }, tool)
    assert.equal(query.types, code)
    assert.equal(query.keywords, undefined)
    assert.equal(result.nextPage, 2)
    assert.equal(result.places[0].phone, '1234')
  }
  await search({ city: '杭州市', keyword: '充电站 & 停车', page: 2 }, tool)
  assert.equal(query.keywords, '充电站 & 停车')
  assert.equal(query.types, undefined)
  assert.equal(query.page_num, '2')
})

test('nearby search geocodes an address and respects price, rating, radius, opening hours and missing data', async t => {
  const fetch = mockAmap(t, (path, params) => {
    if (path === '/v3/geocode/geo') {
      assert.equal(params.address, '杭州湖滨')
      return { geocodes: [{ level: '兴趣点', location: '120.1523,30.25' }] }
    }
    assert.equal(path, '/v5/place/around')
    assert.equal(params.location, '120.1523,30.25')
    assert.equal(params.radius, '1000')
    assert.equal(params.keywords, '烤肉')
    assert.equal(params.types, '050000')
    const variant = (id, extra) => ({ ...poi, id, business: { ...poi.business, ...extra } })
    return { pois: [poi, poi, variant('B2', { cost: '101' }), variant('B3', { rating: '4.4' }),
      variant('B4', { cost: [] }), variant('B5', { rating: '4.9', cost: '100' }),
      variant('B6', { opentime_today: '暂停营业' }), variant('B7', { rating: [] }),
      variant('B8', { opentime_today: '节假日另行通知' }), { ...poi, id: 'B9', distance: '1250' }] }
  })
  const result = await search({ center: '杭州湖滨', radius_m: 1000, category: 'restaurant', keyword: '烤肉',
    min_rating: 4.5, max_cost: 100, open_now: true, sort_by: 'rating' })
  assert.equal(fetch.mock.callCount(), 2)
  assert.deepEqual(result.places.map(p => p.id), ['B5', 'B001'])
  assert.equal(result.places[0].costCny, 100)
  assert.equal(result.places[0].openBySchedule, true)
})

test('current location requires the enabled location tool and converts device WGS84 to GCJ-02', async t => {
  const args = { center: 'current', keyword: '咖啡', sort_by: 'distance' }
  const fetch = mockAmap(t, (path, params) => {
    if (path.endsWith('/convert')) {
      assert.equal(params.coordsys, 'gps')
      assert.equal(params.locations, '120.123457,30.100000')
      return { locations: '120.127001,30.099' }
    }
    assert.equal(params.location, '120.127001,30.099000')
    assert.equal(params.sortrule, 'distance')
    return { pois: [{ ...poi, distance: '200' }, { ...poi, id: 'B002', distance: '15', business: [] }] }
  })
  const amap = { apiKey: key, enabled: true }
  const disabled = await pluginTools({ amap, location: { enabled: false } })
  await assert.rejects(search(args, disabled[1]), /location is disabled/)
  assert.equal(fetch.mock.callCount(), 0)
  const geo = { watchPosition(success) { success({ coords: { longitude: 120.1234568, latitude: 30.1 } }); return 1 }, clearWatch() {} }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { geolocation: geo } })
  t.after(() => { if (previous) Object.defineProperty(globalThis, 'navigator', previous); else delete globalThis.navigator })
  const enabled = await pluginTools({ amap, location: { enabled: true } })
  const result = await search(args, enabled[1])
  assert.equal(fetch.mock.callCount(), 2)
  assert.equal(result.coordinateSystem, 'GCJ-02')
  assert.equal(result.center, '120.127001,30.099000')
  assert.equal(result.places[0].distanceMeters, 15)
  assert.equal(result.places[0].costCny, undefined)
  assert.equal(result.places[0].rating, undefined)
})

test('business hours use China time with lunch breaks, overnight hours and unknown schedules', () => {
  const at = clock => new Date('2026-12-12T' + clock + ':00+08:00')
  const split = '10:00-14:00, 17:30-22:00'
  assert.equal(openAt(split, at('10:00')), true)
  assert.equal(openAt(split, at('14:00')), false)
  assert.equal(openAt(split, at('17:30')), true)
  assert.equal(openAt('21:00-次日02:00', at('00:45')), true)
  assert.equal(openAt('21:00-02:00', at('16:30')), false)
  assert.equal(openAt('全天开放', at('23:59')), true)
  assert.equal(openAt('仅周末 09:00-16:00', at('10:00')), undefined)
  assert.equal(openAt('00:00-00:00', at('10:00')), undefined)
  assert.equal(openAt('09:00-24:30', at('10:00')), undefined)
})

test('walking comparisons request only the first three routes, keeping candidates when a route fails', async t => {
  const fetch = mockAmap(t, (path, params) => {
    if (path.endsWith('around')) return { pois: Array.from({ length: 5 }, (_, i) => ({ ...poi, id: 'B' + i, location: '120.' + (10 + i) + ',30.25' })) }
    assert.equal(path, '/v5/direction/walking')
    assert.equal(params.origin, '120.100000,30.200000')
    if (params.destination === '120.110000,30.250000') return { status: '0', info: 'NO_ROUTE' }
    return { route: { paths: [{ distance: '430', cost: { duration: '333' } }] } }
  })
  const result = await search({ keyword: '博物馆', center: '120.1,30.2', include_walking: true })
  assert.equal(fetch.mock.callCount(), 4)
  assert.equal(result.places.length, 5)
  assert.deepEqual(result.places.map(p => p.walkingSeconds), [333, undefined, 333, undefined, undefined])
  assert.equal(result.places[2].walkingMeters, 430)
})

test('empty results, invalid queries, ambiguous centers and cancellation do not trigger broad retries', async t => {
  const fetch = mockAmap(t, path => path.endsWith('geo') ? { geocodes: [{ level: '市', location: '120,30' }] } : { pois: [] })
  for (const args of [{ city: '杭州', keyword: ' ' }, {}, { center: '181,30' }, { city: '杭州', radius_m: 22 },
    { city: '杭州', limit: 11 }, { center: '120,30', radius_m: 50001 }, { city: '杭州', min_rating: 6 }]) {
    await assert.rejects(search({ keyword: '超市', ...args }))
  }
  await assert.rejects(search({ city: '杭州', keyword: '景点' }, placeSearchTool(key), AbortSignal.abort()), { name: 'AbortError' })
  assert.equal(fetch.mock.callCount(), 0)
  await assert.rejects(search({ center: '杭州', keyword: '酒店' }), /specific address/)
  const result = await search({ keyword: '商场', city: '杭州市' })
  assert.deepEqual(result.places, [])
  assert.equal(fetch.mock.callCount(), 2)
})

test('map previews use only verified fields, fixed origins, and the saved search center for walking', () => {
  const read = data => readPlaceList({ type: 'tool', parts: [{ type: 'tool_output', payload: {
    tool_name: 'search_places', is_error: false, content: [{ text: JSON.stringify(data) }],
  } }] })
  const data = { source: 'Amap', coordinateSystem: 'GCJ-02', center: '120,30', places: [poi, { ...poi, id: 'B002' }] }
  const list = read(data)
  const url = new URL(placesMapUrl(list.places))
  assert.equal(url.origin + url.pathname, 'https://uri.amap.com/marker')
  assert.equal(url.searchParams.get('markers'), 'B001|B002')
  assert.equal(url.searchParams.get('callnative'), '0')
  assert.equal(new URL(placePreviewUrl(poi)).searchParams.get('id'), 'B001')
  const route = new URL(placePreviewUrl(poi, list.center))
  assert.equal(route.searchParams.get('type'), 'walk')
  assert.equal(route.searchParams.get('from'), '120,30,')
  assert.equal(route.searchParams.get('to'), '120.16,30.25,湖滨店')
  for (const invalid of [{ address: {} }, { location: 'not a coordinate' }, { id: 'X|B' }, { rating: [] }]) {
    assert.equal(read({ ...data, places: [{ ...poi, ...invalid }] }), undefined)
  }
})

test('batch conversion preserves the order of GPS and Baidu points and rejects incomplete results', async t => {
  const tool = (await pluginTools({ amap: { apiKey: key, enabled: true } })).find(item => item.name === 'convert_to_amap')
  const points = ['116.1,39.9', '116.2,39.8']
  let missing = false
  const fetch = mockAmap(t, (path, params) => {
    assert.equal(path, '/v3/assistant/coordinate/convert')
    assert.equal(params.locations, '116.100000,39.900000|116.200000,39.800000')
    return { locations: missing ? '116.1,39.9' : '116.11,39.91;116.21,39.81' }
  })
  for (const [source, sys] of [['BD-09', 'baidu'], ['WGS84', 'gps']]) {
    assert.deepEqual(await search({ source, points }, tool), {
      coordinateSystem: 'GCJ-02', locations: ['116.110000,39.910000', '116.210000,39.810000'],
    })
    assert.equal(new URL(fetch.mock.calls.at(-1).arguments[0]).searchParams.get('coordsys'), sys)
  }
  missing = true
  await assert.rejects(search({ source: 'WGS84', points }, tool), /convert all/)
  await assert.rejects(search({ source: 'GCJ-02', points }, tool))
  assert.equal(fetch.mock.callCount(), 3)
})
