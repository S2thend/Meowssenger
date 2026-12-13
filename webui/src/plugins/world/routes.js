import { browserFetch } from '../../chat/events.js'
import { isTrack } from '../../chat/map.ts'

const profiles = {
  drive: ['car', 'driving', 'auto'],
  bicycle: ['bike', 'bike', 'bicycle'],
  walk: ['foot', 'foot', 'pedestrian'],
}

// Both public servers are operated by FOSSGIS. Space actual starts, including
// concurrent tool calls and timers that wake together after a background tab resumes.
let nextStart = 0
async function publicSlot(signal) {
  while (performance.now() < nextStart) {
    await new Promise((resolve, reject) => {
      function cancel() { clearTimeout(timer); reject(signal.reason) }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', cancel)
        resolve()
      }, nextStart - performance.now())
      signal.addEventListener('abort', cancel, { once: true })
    })
    signal.throwIfAborted()
  }
  nextStart = performance.now() + 1100
}

async function getRoute(source, url, signal) {
  signal.throwIfAborted()
  if (source === 'OSRM' || source === 'Valhalla') await publicSlot(signal)
  signal.throwIfAborted()
  const headers = source === 'Valhalla' ? { 'X-Client-Id': 's2thend.github.io/Meowssenger' } : {}
  // Identify the app without disclosing a conversation URL, query or fragment.
  const referrer = /^https?:$/.test(globalThis.location?.protocol) ? new URL('./', location.href).href : undefined
  const response = await browserFetch(url.href, { headers, signal, referrer, referrerPolicy: referrer ? 'no-referrer-when-downgrade' : 'origin' })
  if (!response.ok) throw new Error(source + ' HTTP ' + response.status + '. Do not retry automatically.')
  return response.json()
}

// Valhalla and MOTIS v2+ encode signed latitude then longitude deltas in millionths.
function decode(shape) {
  const invalid = () => { throw new Error('Invalid encoded route geometry.') }
  if (typeof shape !== 'string' || shape.length > 600000) invalid()
  let offset = 0, lat = 0, lon = 0
  function delta() {
    let value = 0
    for (let shift = 0; shift <= 25; shift += 5) {
      const byte = shape.charCodeAt(offset++) - 63
      if (!(byte >= 0 && byte < 64)) invalid()
      value |= (byte & 31) << shift
      if (byte < 32) return (value >>> 1) ^ -(value & 1)
    }
    invalid()
  }
  const line = []
  while (offset < shape.length) {
    if (line.length >= 50000) invalid()
    lat += delta()
    lon += delta()
    line.push([lon / 1e6, lat / 1e6])
  }
  return line
}

function motisUrl(base) {
  let url
  try { url = new URL(base) } catch { /* Report a configuration error below. */ }
  if (!url || url.username || url.password || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw new Error('Configure an HTTPS MOTIS server root without credentials, query or fragment.')
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/api/v2/plan'
  return url
}

export function makePlanner(key, motis, request) {
  const providers = ['auto', 'osrm', 'valhalla']
  if (key) providers.push('geoapify')
  const transit = motis ? 'motis' : 'transitous'
  providers.push(transit)
  const modes = Object.keys(profiles)
  modes.push('transit')
  function select({ provider = 'auto', mode, avoid = [], waypoints }) {
    if (!providers.includes(provider) || !modes.includes(mode)) throw new Error('Routing provider or mode is unavailable.')
    if (provider === 'auto') {
      if (avoid.length) provider = 'valhalla'
      else if (mode === 'transit' && (motis || !key)) provider = transit
      else provider = key ? 'geoapify' : 'osrm'
    }
    if (avoid.length && (mode !== 'drive' || provider !== 'valhalla')) throw new Error('Avoid preferences need Valhalla driving.')
    if (provider === transit && (mode !== 'transit' || waypoints.length !== 2)) throw new Error('MOTIS needs transit and two endpoints.')
    if (mode === 'transit' && ['osrm', 'valhalla'].includes(provider)) throw new Error('Use auto for transit.')
    return provider
  }

  async function plan(provider, points, { mode, avoid = [], instructions }, signal) {
    const coords = points.map(([lon, lat]) => [lat, lon].join(','))
    let source, lines, distanceMeters, durationSeconds, directions
    if (provider === 'geoapify') {
      source = 'Geoapify'
      const [route] = await request(key, '/v1/routing', {
        waypoints: coords.join('|'), mode, format: 'geojson', units: 'metric',
      }, signal)
      if (route?.geometry?.type === 'MultiLineString') lines = route.geometry.coordinates
      distanceMeters = route?.properties?.distance
      durationSeconds = route?.properties?.time
      if (instructions) directions = route?.properties?.legs?.flatMap(leg => leg.steps?.map(s => s.instruction?.text) ?? [])
    } else if (provider === 'osrm') {
      source = 'OSRM'
      const [path, profile] = profiles[mode]
      const url = new URL('https://routing.openstreetmap.de/routed-' + path + '/route/v1/' + profile + '/' + points.join(';'))
      url.search = new URLSearchParams({ geometries: 'geojson', overview: 'full', generate_hints: 'false', steps: String(!!instructions) })
      const data = await getRoute(source, url, signal)
      const route = data.code === 'Ok' && data.routes?.[0]
      if (route?.geometry?.type === 'LineString') lines = [route.geometry.coordinates]
      distanceMeters = route?.distance
      durationSeconds = route?.duration
      if (instructions) directions = route?.legs?.flatMap(l => l.steps.map(s =>
        [s.maneuver.type, s.maneuver.modifier, s.name, Math.round(s.distance) + ' m'].filter(Boolean).join(' ')))
    } else if (provider === 'valhalla') {
      source = 'Valhalla'
      const url = new URL('https://valhalla1.openstreetmap.de/route')
      url.searchParams.set('json', JSON.stringify({
        locations: points.map(([lon, lat]) => ({ lat, lon })), costing: profiles[mode][2], units: 'kilometers',
        costing_options: avoid.length ? { auto: Object.fromEntries(avoid.map(a => ['use_' + a, 0])) } : undefined,
      }))
      const { trip } = await getRoute(source, url, signal)
      if (trip?.legs?.length === points.length - 1) {
        lines = trip.legs.map(l => decode(l.shape))
        if (trip.units === 'kilometers' && Number.isFinite(trip.summary?.length)) distanceMeters = Math.round(trip.summary.length * 1000)
        durationSeconds = trip.summary?.time
        if (instructions) directions = trip.legs.flatMap(l => l.maneuvers?.map(s => s.instruction) ?? [])
      }
    } else {
      const url = motisUrl(motis || 'https://api.transitous.org')
      source = url.hostname === 'api.transitous.org' ? 'Transitous' : 'MOTIS'
      url.search = new URLSearchParams({ fromPlace: coords[0], toPlace: coords[1], numItineraries: '1', detailedLegs: 'true', directModes: '' })
      const data = await getRoute(source, url, signal)
      const trip = data.itineraries?.find(t => t.legs?.length && t.legs.length <= 12 && !t.legs.some(l => l.cancelled))
      if (trip) {
        lines = trip.legs.map(l => decode(l.legGeometry?.points))
        durationSeconds = trip.duration
        // Some transit operators supply times and tracks but no distance.
        if (trip.legs.every(l => Number.isFinite(l.distance) && l.distance >= 0)) {
          distanceMeters = trip.legs.reduce((n, l) => n + l.distance, 0)
        }
        directions = trip.legs.map(l => [l.mode, l.routeShortName, l.from?.name, l.startTime, '→', l.to?.name, l.endTime].filter(Boolean).join(' '))
      }
    }
    const noTransitDistance = (source === 'Transitous' || source === 'MOTIS') && distanceMeters == null
    if (!isTrack(lines) || (!noTransitDistance && (!Number.isFinite(distanceMeters) || distanceMeters < 0)) ||
        !Number.isFinite(durationSeconds) || durationSeconds < 0) throw new Error('No usable route returned. Show pins only.')
    return { lines, source, distanceMeters, durationSeconds, directions: directions?.filter(d => typeof d === 'string' && d) }
  }
  return { providers, modes, select, plan }
}
