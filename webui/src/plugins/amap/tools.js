import { request, resolvePlace } from './client.js'
import { placeSearchTool } from './places.js'

const endpoints = {
  transit: 'transit/integrated', driving: 'driving', walking: 'walking', cycling: 'bicycling', ebike: 'electrobike',
}
const strategies = { recommended: '0', fewest_transfers: '2', least_walking: '3', fastest: '8' }
const place = { type: 'string', minLength: 1, description: 'City-qualified place/address, or confirmed GCJ-02 longitude,latitude. Never guess coordinates.' }

export async function testPlaceSearch(apiKey, signal) {
  const data = await request('/v5/place/around', {
    location: '116.397428,39.909230', radius: 3000, keywords: '公园', show_fields: 'business', page_size: 1,
  }, apiKey, AbortSignal.any([signal, AbortSignal.timeout(12000)]))
  if (!data.pois?.[0]?.name) throw new Error('Amap returned no places for the test search.')
}

function transitLegs(segments = []) {
  return segments.map(segment => {
    const walk = segment.walking
    const rail = segment.railway
    const lines = segment.bus?.buslines
    return {
      walkMeters: walk?.distance,
      walkPath: walk?.steps?.map(step => step.polyline).filter(Boolean).join(';') || undefined,
      lines: Array.isArray(lines) && lines.length ? lines.map(line => ({
        name: line.name, board: line.departure_stop?.name, alight: line.arrival_stop?.name, path: line.polyline,
      })) : undefined,
      train: rail?.name ? { name: rail.name, board: rail.departure_stop?.name, alight: rail.arrival_stop?.name } : undefined,
      taxiMeters: segment.taxi?.distance,
    }
  })
}

export function createTools({ apiKey }, getPosition) {
  return [{
    name: 'plan_route',
    description: 'Look up actual Amap routes in China and compare travel times, directions and transit transfers. Returns GCJ-02 endpoints for an amap_route artifact. Ask for the city if ambiguous.',
    parameters: { type: 'object', additionalProperties: false, required: ['origin', 'destination', 'modes'],
      properties: { origin: place, destination: place,
        modes: { type: 'array', minItems: 1, maxItems: 5, uniqueItems: true, items: { type: 'string', enum: Object.keys(endpoints) } },
        include_geometry: { type: 'boolean', description: 'Include route polylines only when exact map geometry is needed.' },
        transit_preference: { type: 'string', enum: Object.keys(strategies) },
      },
    },
    async execute(_id, args, signal) {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(30000)])
      const needsCity = args.modes.includes('transit')
      const [origin, destination] = await Promise.all([args.origin, args.destination].map(name => resolvePlace(name, needsCity, apiKey, deadline)))
      const routes = await Promise.all(args.modes.map(async mode => {
        const params = { origin: origin.location, destination: destination.location, show_fields: args.include_geometry ? 'cost,polyline' : 'cost' }
        try {
          if (mode === 'transit') {
            if (![origin, destination].every(point => typeof point.citycode === 'string' && point.citycode)) {
              throw new Error('Missing Amap city code for public transit')
            }
            Object.assign(params, { city1: origin.citycode, city2: destination.citycode,
              strategy: strategies[args.transit_preference ?? 'recommended'], AlternativeRoute: '3' })
          }
          const data = await request('/v5/direction/' + endpoints[mode], params, apiKey, deadline)
          const paths = (mode === 'transit' ? data.route?.transits : data.route?.paths) ?? []
          return { mode, options: paths.slice(0, 3).map(path => ({
            distanceMeters: path.distance, durationSeconds: path.cost?.duration ?? path.duration,
            legs: mode === 'transit' ? transitLegs(path.segments) : undefined,
            path: args.include_geometry ? path.steps?.map(step => step.polyline).filter(Boolean).join(';') : undefined,
            directions: path.steps?.map(step => step.instruction).filter(Boolean),
          })) }
        } catch (error) {
          deadline.throwIfAborted()
          return { mode, error: error.message }
        }
      }))
      if (routes.every(route => route.error)) throw new Error(routes.map(route => route.mode + ': ' + route.error).join('\n'))
      return { content: [{ type: 'text', text: JSON.stringify({ origin, destination, routes }) }], details: {} }
    },
  }, placeSearchTool(apiKey, getPosition)]
}
