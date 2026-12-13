import { browserFetch } from '../../chat/events.js'
import { isPosition, isTrack, positionSchema } from '../../chat/map.ts'
import { newChatId } from '../../chat/types.ts'

const categories = {
  restaurant: ['amenity:restaurant', 'catering.restaurant'],
  cafe: ['amenity:cafe', 'catering.cafe'],
  bar: ['amenity:bar', 'catering.bar'],
  supermarket: ['shop:supermarket', 'commercial.supermarket'],
  convenience_store: ['shop:convenience', 'commercial.convenience'],
  mall: ['shop:mall', 'commercial.shopping_mall'],
  shopping: ['shop', 'commercial'],
  hotel: ['tourism:hotel', 'accommodation.hotel'],
  attraction: ['tourism:attraction', 'tourism.attraction'],
  museum: ['tourism:museum', 'entertainment.museum'],
  park: ['leisure:park', 'leisure.park'],
  pharmacy: ['amenity:pharmacy', 'healthcare.pharmacy'],
  hospital: ['amenity:hospital', 'healthcare.hospital'],
  parking: ['amenity:parking', 'parking'],
  station: ['railway:station', 'public_transport.train'],
}
const point = { anyOf: [positionSchema, { type: 'string', minLength: 1, maxLength: 80 }],
  description: 'Place ref, verified WGS84 [longitude,latitude], or current if location is enabled.' }

async function request(key, path, params, signal) {
  const url = new URL(path, key ? 'https://api.geoapify.com' : 'https://photon.komoot.io')
  url.search = new URLSearchParams(params).toString()
  if (key) url.searchParams.set('apiKey', key)
  const response = await browserFetch(url.href, { signal, referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error((key ? 'Geoapify' : 'Photon') + ' HTTP ' + response.status)
  const data = await response.json()
  if (!Array.isArray(data?.features)) throw new Error('Invalid map service response.')
  return data.features
}

function distance([x1, y1], [x2, y2]) {
  const rad = Math.PI / 180
  const h = Math.sin((y2 - y1) * rad / 2) ** 2 +
    Math.cos(y1 * rad) * Math.cos(y2 * rad) * Math.sin((x2 - x1) * rad / 2) ** 2
  return Math.round(12742000 * Math.asin(Math.min(1, Math.sqrt(h))))
}

function toPlace(feature, center) {
  const { geometry, properties: p } = feature ?? {}
  if (geometry?.type !== 'Point' || !isPosition(geometry.coordinates) || !p) return
  const [lng, lat] = geometry.coordinates
  const address = p.formatted || [...new Set([p.housenumber, p.street, p.district, p.city, p.state, p.country].filter(Boolean))].join(', ')
  const name = p.name || p.address_line1 || address
  if (typeof name !== 'string' || !name.trim()) return
  return { ref: 'p_' + newChatId().slice(0, 12), name, lng, lat, address: address || undefined,
    type: p.osm_value ?? p.categories?.[0] ?? p.result_type,
    distanceMeters: center ? distance(center, [lng, lat]) : undefined }
}

export function createWorldTools({ apiKey }, getPosition, sources) {
  const key = String(apiKey || '').trim()
  const source = key ? 'Geoapify' : 'Photon'
  const resolve = async (input, signal) => {
    if (isPosition(input)) return input
    if (Array.isArray(input)) throw new Error('Invalid WGS84 coordinates.')
    if (input === 'current') {
      if (!getPosition) throw new Error('Current location is disabled. Ask for a nearby landmark or address.')
      const { coords } = await getPosition(signal)
      const gps = [coords.longitude, coords.latitude]
      if (!isPosition(gps)) throw new Error('Invalid GPS location.')
      return gps
    }
    const pin = sources?.point(input, 'WGS84')
    if (!pin) throw new Error('Unknown world place ref.')
    return [pin.lng, pin.lat]
  }
  const result = (data, details = {}) => ({
    content: [{ type: 'text', text: JSON.stringify({ source, coordinateSystem: 'WGS84', ...data }) }], details,
  })
  const search = {
    name: 'search_world_places',
    description: 'Find places outside mainland China. For a named landmark, address or city use query including city and country. For nearby POIs use category and center (a previous ref or WGS84 pair). Check ambiguous matches. ' +
      (getPosition ? 'Use current only on user request. ' : 'Location disabled. Ask for a landmark for near me. ') +
      (key ? 'Geoapify. Use refs for plan_world_route. ' : 'Photon public demo for occasional explicit searches only. No bulk queries, retries or routing. ') +
      'Distance is straight-line. Never infer ratings, prices or hours. For maps use create_artifact type map with coordinateSystem WGS84 and markers [{ref}].',
    parameters: { type: 'object', additionalProperties: false,
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 240, pattern: '\\S' },
        category: { type: 'string', enum: Object.keys(categories) },
        center: point, radius_m: { type: 'integer', minimum: 50, maximum: 10000, description: 'Nearby only, default 1500 m.' },
        limit: { type: 'integer', minimum: 1, maximum: 10 },
      },
    },
    async execute(_id, { query, center, category, radius_m, limit = 5 }, signal) {
      signal.throwIfAborted()
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(30000)])
      let features, origin
      if (query?.trim() && !category && !center && !radius_m) {
        features = key
          ? await request(key, '/v1/geocode/search', { text: query.trim(), limit }, timeout)
          : await request(key, '/api/', { q: query.trim(), limit }, timeout)
      } else if (!query && center && Object.hasOwn(categories, category)) {
        origin = await resolve(center, timeout)
        const [lon, lat] = origin
        const radius = radius_m ?? 1500
        const [tag, kind] = categories[category]
        features = key
          ? await request(key, '/v2/places', { categories: kind, filter: 'circle:' + [lon, lat, radius], bias: 'proximity:' + origin, limit }, timeout)
          : await request(key, '/reverse', { lon, lat, radius: radius / 1000, osm_tag: tag, limit }, timeout)
      } else throw new Error('Supply query alone, or center and category for nearby places.')
      const places = features.map(f => toPlace(f, origin)).filter(p => p && (!origin || p.distanceMeters <= (radius_m ?? 1500)))
      if (origin) places.sort((a, b) => a.distanceMeters - b.distanceMeters)
      return result({ center: origin, places: places.slice(0, limit) })
    },
  }
  if (!key) return [search]
  return [search, {
    name: 'plan_world_route',
    description: 'Geoapify routing outside mainland China. Supply ordered search_world_places refs or verified WGS84 pairs. Time is estimated, no live navigation. Compare routes with separate calls. Use each returned ref and a name in one WGS84 map artifact routes array. Include instructions only when requested.',
    parameters: { type: 'object', additionalProperties: false, required: ['waypoints', 'mode'], properties: {
      waypoints: { type: 'array', minItems: 2, maxItems: 10, items: point },
      mode: { type: 'string', enum: ['walk', 'bicycle', 'drive', 'transit'] },
      instructions: { type: 'boolean' },
    } },
    async execute(_id, { waypoints, mode, instructions }, signal) {
      signal.throwIfAborted()
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(40000)])
      const points = []
      let current
      for (const item of waypoints) {
        if (item === 'current') current ??= await resolve(item, timeout)
        points.push(item === 'current' ? current : await resolve(item, timeout))
      }
      // Geoapify's request uses lat,lon. Its GeoJSON response uses lon,lat.
      const [route] = await request(key, '/v1/routing', {
        waypoints: points.map(([lng, lat]) => [lat, lng].join(',')).join('|'), mode, format: 'geojson', units: 'metric',
      }, timeout)
      const lines = route?.geometry?.coordinates
      const { time, distance: meters, legs } = route?.properties ?? {}
      if (route?.geometry?.type !== 'MultiLineString' || !isTrack(lines) ||
          !Number.isFinite(time) || time < 0 || !Number.isFinite(meters) || meters < 0) throw new Error('No usable route returned.')
      const directions = instructions ? legs?.flatMap(leg => leg.steps?.map(s => s.instruction?.text) ?? []).filter(Boolean) : undefined
      return result({ ref: 'r_' + newChatId().slice(0, 12), mode, waypoints: points, distanceMeters: meters,
        durationSeconds: time, directions }, { routeGeometry: lines })
    },
  }]
}
