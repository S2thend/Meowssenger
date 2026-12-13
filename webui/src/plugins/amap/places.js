import { coordinates, request, resolvePlace } from './client.js'

// Common broad categories. Free keywords also work across the entire POI catalog.
const categories = {
  restaurant: '050000', attraction: '110000', hotel: '100000', shopping: '060000',
  mall: '060100', supermarket: '060400', convenience_store: '060200',
  recreation: '080000', healthcare: '090000', transportation: '150000',
}
const pageSize = 25

function text(value) {
  return typeof value === 'string' ? value.trim() || undefined : undefined
}

function number(value) {
  const n = typeof value === 'number' ? value : Number(text(value))
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

// Only interpret an unambiguous schedule for today, in mainland China time.
// Do not infer current availability from a weekly description or missing hours.
export function openAt(hours, now) {
  if (!hours) return
  if (/^(?:24小时(?:营业|开放)?|全天(?:营业|开放)?|全天24小时)$/.test(hours)) return true
  if (/^(?:暂停营业|歇业|休息|不营业|闭馆)$/.test(hours)) return false
  const minute = ((now.getUTCHours() + 8) % 24) * 60 + now.getUTCMinutes()
  const ranges = hours.replaceAll('：', ':').replace(/\s*(?:-|~|至|–|—|～)\s*(?:次日)?/g, '-')
    .split(/[,，;；、\s]+/).filter(Boolean)
  let open = false
  for (const range of ranges) {
    const match = /^([01]?\d|2[0-3]):([0-5]\d)-([01]?\d|2[0-4]):([0-5]\d)$/.exec(range)
    if (!match) return
    const [, h1, m1, h2, m2] = match.map(Number)
    const start = h1 * 60 + m1
    const end = h2 * 60 + m2
    if (start === end || end > 1440) return
    open ||= start < end ? minute >= start && minute < end : minute >= start || minute < end
  }
  return ranges.length ? open : undefined
}

async function searchCenter(args, getPosition, apiKey, signal) {
  const center = args.center?.trim()
  if (!center) return
  let gps
  if (center === 'current') {
    if (!getPosition) throw new Error('Current location is disabled. Ask for a nearby landmark or address.')
    const { coords } = await getPosition(signal)
    gps = coordinates(coords.longitude + ',' + coords.latitude)
  } else if (args.coordinate_system === 'WGS84') {
    gps = coordinates(center)
  } else {
    return (await resolvePlace(center, false, apiKey, signal, args.city?.trim())).location
  }
  if (!gps) throw new Error('Expected WGS84 longitude,latitude.')
  const data = await request('/v3/assistant/coordinate/convert', { locations: gps, coordsys: 'gps' }, apiKey, signal)
  const location = coordinates(data.locations)
  if (!location) throw new Error('Amap could not convert GPS coordinates.')
  return location
}

function placeFromPoi(poi, now) {
  const name = text(poi?.name)
  const location = coordinates(poi?.location)
  if (!name || !location) return
  const business = poi.business ?? {}
  const today = text(business.opentime_today)
  const rating = number(business.rating)
  return {
    id: text(poi.id), name, location, type: text(poi.type), city: text(poi.cityname),
    district: text(poi.adname), address: text(poi.address), distanceMeters: number(poi.distance),
    rating: rating > 0 && rating <= 5 ? rating : undefined,
    costCny: number(business.cost) || undefined, hoursToday: today,
    hoursWeek: text(business.opentime_week), openBySchedule: openAt(today, now),
    phone: text(business.tel), features: text(business.tag), businessArea: text(business.business_area),
  }
}

function matches(place, args, radius) {
  if (radius && place.distanceMeters > radius) return false
  if (args.min_rating != null && !(place.rating >= args.min_rating)) return false
  if (args.max_cost != null && !(place.costCny <= args.max_cost)) return false
  return !args.open_now || place.openBySchedule === true
}

async function addWalking(place, origin, apiKey, signal) {
  try {
    const data = await request('/v5/direction/walking', { origin, destination: place.location, show_fields: 'cost' }, apiKey, signal)
    const path = data.route?.paths?.[0]
    place.walkingSeconds = number(path?.cost?.duration ?? path?.duration)
    place.walkingMeters = number(path?.distance)
  } catch {
    // A single missing route should not discard otherwise usable places.
    signal.throwIfAborted()
  }
}

async function search(args, apiKey, getPosition, signal) {
  signal.throwIfAborted()
  const keywords = args.keyword?.trim()
  const types = categories[args.category]
  const city = args.city?.trim()
  if (!keywords && !types) throw new Error('Provide a place keyword or category.')
  if (!args.center?.trim() && !city) throw new Error('Ask for a city, landmark or address before searching.')
  const center = await searchCenter(args, getPosition, apiKey, signal)
  if (!center && (args.radius_m || args.include_walking || args.sort_by === 'distance')) {
    throw new Error('A radius, distance or walking time needs a search center.')
  }
  const radius = center ? args.radius_m ?? 1500 : undefined
  const page = args.page ?? 1
  const params = { show_fields: 'business', page_size: pageSize, page_num: page }
  if (keywords) params.keywords = keywords
  if (types) params.types = types
  if (city) Object.assign(params, { region: city, city_limit: true })
  if (center) Object.assign(params, { location: center, radius, sortrule: args.sort_by === 'distance' ? 'distance' : 'weight' })
  const data = await request(center ? '/v5/place/around' : '/v5/place/text', params, apiKey, signal)
  const pois = Array.isArray(data.pois) ? data.pois : []
  const now = new Date()
  const seen = new Set()
  const matchesOnPage = []
  for (const poi of pois) {
    const place = placeFromPoi(poi, now)
    if (!place || !matches(place, args, radius)) continue
    const id = place.id ?? place.name + '@' + place.location
    if (seen.has(id)) continue
    seen.add(id)
    matchesOnPage.push(place)
  }
  const sortField = { rating: 'rating', cost: 'costCny', distance: 'distanceMeters' }[args.sort_by]
  if (sortField) {
    const rank = place => place[sortField] == null ? Infinity : place[sortField] * (sortField === 'rating' ? -1 : 1)
    matchesOnPage.sort((a, b) => rank(a) - rank(b))
  }
  const places = matchesOnPage.slice(0, args.limit ?? 5)
  if (args.include_walking) {
    await Promise.all(places.slice(0, 3).map(place => addWalking(place, center, apiKey, signal)))
  }
  signal.throwIfAborted()
  const total = number(data.count)
  const hasMore = total == null ? pois.length === pageSize : total > page * pageSize
  return {
    source: 'Amap', coordinateSystem: 'GCJ-02', center, radiusMeters: radius, city,
    searchedAt: now.toISOString(), candidatesChecked: pois.length, matchesOnPage: matchesOnPage.length,
    nextPage: page < 8 && hasMore ? page + 1 : undefined,
    places,
  }
}

export function placeSearchTool(apiKey, getPosition) {
  return {
    name: 'search_places',
    description: 'Search Amap/高德 in China by city or near a specific center. Use a Chinese keyword for ANY place type, brand, landmark or cuisine. Ask for missing location; never invent coordinates. ' +
      (getPosition ? 'For places near the user, use center="current" to obtain and convert GPS in one call.' : 'Location disabled. Ask where to search for “near me”.') +
      ' Filters and sorting apply to each page of 25 candidates. Use nextPage if needed. Missing fields are unknown. Hours are scheduled, prices are reference per-person costs, never live tickets, room rates or availability. Distance is straight-line. Use returned GCJ-02 center and location for plan_route or amap_route. The UI provides map links.',
    parameters: {
      type: 'object', additionalProperties: false,
      properties: {
        keyword: { type: 'string', minLength: 1, maxLength: 80, description: 'One search term, e.g. 火锅, 博物馆, 咖啡, 药店, 充电站, 停车场. Required unless category is provided.' },
        category: { type: 'string', enum: Object.keys(categories), description: 'Optional category restriction. Omit for other types.' },
        city: { type: 'string', minLength: 1, maxLength: 40, description: 'Limit to a Chinese city name, e.g. 杭州市. Required without center.' },
        center: { type: 'string', minLength: 1, maxLength: 160, description: 'City-qualified landmark/address or verified longitude,latitude.' + (getPosition ? ' Use current for the device position.' : '') },
        coordinate_system: { type: 'string', enum: ['GCJ-02', 'WGS84'], description: 'For coordinate pairs only. Default GCJ-02. Use WGS84 for get_current_location results.' },
        radius_m: { type: 'integer', minimum: 1, maximum: 50000, description: 'Around center only, default 1500 meters.' },
        min_rating: { type: 'number', minimum: 0, maximum: 5 },
        max_cost: { type: 'number', minimum: 0, description: 'Maximum reference per-person cost in CNY.' },
        open_now: { type: 'boolean', description: 'Require known hours covering the current time in China.' },
        sort_by: { type: 'string', enum: ['relevance', 'distance', 'rating', 'cost'], description: 'Default relevance. Distance needs center. Highest rating or lowest cost first.' },
        include_walking: { type: 'boolean', description: 'Only for explicit walking comparisons from center. Fetch actual walking routes for the first three results.' },
        limit: { type: 'integer', minimum: 1, maximum: 10, description: 'Default 5.' },
        page: { type: 'integer', minimum: 1, maximum: 8 },
      },
    },
    async execute(_id, args, signal) {
      const result = await search(args, apiKey, getPosition, AbortSignal.any([signal, AbortSignal.timeout(45000)]))
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: {} }
    },
  }
}
