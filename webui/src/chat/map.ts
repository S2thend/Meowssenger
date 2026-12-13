import Ajv from 'ajv'
import type { Message } from './types.ts'
import { readPlaceList } from './amap-places.ts'
import type { AmapRoute } from './amap-route.ts'

export type Position = [number, number]
type System = 'GCJ-02' | 'WGS84'
const routingSources = ['Geoapify', 'OSRM', 'Valhalla', 'Transitous', 'MOTIS'] as const
export const worldSources: readonly string[] = ['Photon', ...routingSources]
type RouteSource = typeof routingSources[number]
type Source = RouteSource | 'Photon' | 'Amap'
const travelModes = { drive: 'driving', walk: 'walking', bicycle: 'bicycling', transit: 'transit' }
type Navigation = { waypoints: Position[]; mode?: keyof typeof travelModes }

export function navigationLinks({ waypoints, mode }: Navigation) {
  const points = waypoints.map(([lng, lat]) => lat + ',' + lng)
  const destination = points.at(-1)!
  const stops = points.slice(1, -1)
  const google = new URL('https://www.google.com/maps/dir/')
  const apple = new URL('https://maps.apple.com/directions')
  google.search = new URLSearchParams({ api: '1', destination, dir_action: 'navigate' }).toString()
  apple.searchParams.set('destination', destination)
  if (points.length > 1) {
    google.searchParams.set('origin', points[0])
    apple.searchParams.set('source', points[0])
  }
  if (mode) {
    google.searchParams.set('travelmode', travelModes[mode])
    apple.searchParams.set('mode', mode === 'bicycle' ? 'cycling' : travelModes[mode])
  }
  if (stops.length) google.searchParams.set('waypoints', stops.join('|'))
  for (const stop of stops) apple.searchParams.append('waypoint', stop)
  // Mobile Google Maps supports up to three intermediate stops.
  return { google: stops.length <= 3 ? google.href : undefined, apple: apple.href }
}
type Label = { name: string; detail?: string; group?: string }
export type Pin = Label & { lng: number; lat: number; current?: boolean }
type StoredPin = Pin & { coordinateSystem: System; source: Source }
type Track = { source: RouteSource; lines: Position[][]; distanceMeters?: number; durationSeconds: number; navigation?: Navigation }
export type MapContent = {
  markers: Pin[]
  sources: Source[]
} & (
  | { coordinateSystem: 'WGS84'; routes: (Label & Partial<Track> & { lines: Position[][] })[] }
  | { coordinateSystem: 'GCJ-02'; routes: (Label & { directions: AmapRoute })[] }
)

const text = { type: 'string', minLength: 1, maxLength: 160, pattern: '\\S' }
const lng = { type: 'number', minimum: -180, maximum: 180 }
const lat = { type: 'number', minimum: -90, maximum: 90 }
export const positionSchema = { type: 'array', minItems: 2, maxItems: 2, items: lng, description: '[longitude,latitude] in degrees, latitude within ±90' }
const label = { name: text, detail: { type: 'string', maxLength: 500 }, group: text }
const line = { type: 'array', items: positionSchema, minItems: 2, maxItems: 50000 }
const index = { type: 'integer', minimum: 1, maximum: 10 }
const modes = ['car', 'walk', 'ride', 'bus', 'motor']
export const mapSchema = {
  type: 'object', additionalProperties: false, required: ['coordinateSystem'],
  anyOf: [{ required: ['markers'] }, { required: ['routes'] }],
  properties: {
    coordinateSystem: { type: 'string', enum: ['GCJ-02', 'WGS84'] },
    markers: { type: 'array', minItems: 1, maxItems: 50, items: {
      type: 'object', additionalProperties: false, properties: { ...label, ref: text, lng, lat, current: { type: 'boolean' } },
      oneOf: [{ required: ['ref'] }, { required: ['lng', 'lat', 'name'] }],
    } },
    routes: { type: 'array', minItems: 1, maxItems: 12, items: {
      type: 'object', additionalProperties: false, required: ['name'],
      properties: { ...label, ref: text, path: line, from: index, to: index, mode: { type: 'string', enum: modes } },
      oneOf: [{ required: ['ref'] }, { required: ['path'] }, { required: ['from', 'to', 'mode'] }],
    } },
  },
}

type MapInput = {
  coordinateSystem: System
  markers?: (Partial<Pin> & { ref?: string })[]
  routes?: (Label & { ref?: string; path?: Position[]; from?: number; to?: number; mode?: AmapRoute['mode'] })[]
}
const ajv = new Ajv()
const validate = ajv.compile(mapSchema)
export function isPosition(value: unknown): value is Position {
  return Array.isArray(value) && value.length === 2 && Number.isFinite(value[0]) && Math.abs(value[0]) <= 180 &&
    Number.isFinite(value[1]) && Math.abs(value[1]) <= 90
}

export function isTrack(value: unknown): value is Position[][] {
  return Array.isArray(value) && value.length > 0 && value.length <= 12 &&
    value.every(points => Array.isArray(points) && points.length >= 2 && points.length <= 50000 && points.every(isPosition))
}

export class MapSources {
  pins = new Map<string, StoredPin>()
  tracks = new Map<string, Track>()

  // Only index results already present on this conversation branch. Treat imported data as untrusted.
  add(message: Message) {
    if (message.type !== 'tool') return
    const part = message.parts[0]
    if (part?.type !== 'tool_output' || part.payload.is_error) return
    const { tool_name, content, routeGeometry } = part.payload
    if (tool_name === 'search_places') {
      for (const p of readPlaceList(message)?.places ?? []) {
        const [lng, lat] = p.location.split(',').map(Number)
        if (p.id) this.pins.set(p.id, { lng, lat, name: p.name, detail: p.address, coordinateSystem: 'GCJ-02', source: 'Amap' })
      }
      return
    }
    if (tool_name !== 'search_world_places' && tool_name !== 'plan_world_route') return
    try {
      const data = JSON.parse(content[0].text)
      if (data.coordinateSystem !== 'WGS84') return
      if (tool_name === 'plan_world_route') {
        const { ref, source, distanceMeters, durationSeconds, waypoints, mode } = data
        const omitted = (source === 'Transitous' || source === 'MOTIS') && distanceMeters === undefined
        if (routingSources.includes(source) && typeof ref === 'string' && (omitted || (Number.isFinite(distanceMeters) && distanceMeters >= 0))
          && Number.isFinite(durationSeconds) && durationSeconds >= 0 && isTrack(routeGeometry)) {
          const navigation = Array.isArray(waypoints) && waypoints.length >= 2 && waypoints.length <= 10 && waypoints.every(isPosition)
            && typeof mode === 'string' && Object.hasOwn(travelModes, mode) ? { waypoints, mode: mode as keyof typeof travelModes } : undefined
          this.tracks.set(ref, { source, lines: routeGeometry, distanceMeters, durationSeconds, navigation })
        }
      } else if (['Geoapify', 'Photon'].includes(data.source) && Array.isArray(data.places)) {
        for (const p of data.places.slice(0, 10)) {
          if (typeof p?.ref === 'string' && typeof p.name === 'string' && p.name.trim() && isPosition([p.lng, p.lat])) {
            this.pins.set(p.ref, { name: p.name, lng: p.lng, lat: p.lat, coordinateSystem: 'WGS84', source: data.source,
              detail: typeof p.address === 'string' ? p.address : undefined })
          }
        }
      }
    } catch { /* Ignore incomplete tool output. */ }
  }

  point(ref: string, system: System) {
    const p = this.pins.get(ref)
    if (!p || p.coordinateSystem !== system) throw new Error('Unknown place ref or wrong coordinateSystem. Use a matching place from this branch.')
    return p
  }
}

export function resolveMap(value: unknown, sources: MapSources): MapContent {
  if (!validate(value)) throw new Error('Supply a map with coordinateSystem and nonempty markers or routes.')
  const { coordinateSystem, markers = [], routes = [] } = value as MapInput
  const used = new Set<Source>()
  const pins = markers.map(({ ref, ...pin }): Pin => {
    if (ref) {
      if (pin.lng != null || pin.lat != null) throw new Error('Use ref alone to reuse a place location.')
      const { source, ...point } = sources.point(ref, coordinateSystem)
      used.add(source)
      return { ...point, ...pin }
    }
    return pin as Pin
  })
  if (coordinateSystem === 'GCJ-02') {
    if (pins.length > 10) throw new Error('Amap supports up to 10 markers. Split into separate maps.')
    const endpoint = (index: number) => {
      const p = pins[index - 1]
      if (!p) throw new Error('Use 1-based marker numbers for Amap routes.')
      return { lng: p.lng, lat: p.lat, name: p.name.replace(/[,;]/g, ' ') }
    }
    const directions = routes.map(({ from, to, mode, path, ref, ...info }) => {
      if (!from || !to || !mode || from === to || path || ref) throw new Error('Amap routes need distinct from and to marker numbers and mode.')
      return { ...info, directions: { from: endpoint(from), to: endpoint(to), mode } }
    })
    return { markers: pins, coordinateSystem, routes: directions, sources: [...used] }
  }
  const tracks = routes.map(({ ref, path, from, to, mode, ...info }) => {
    if (from || to || mode) throw new Error('World routes need a route ref or verified path. Never connect endpoints as directions.')
    if (path) {
      if (!path.every(isPosition)) throw new Error('Invalid route geometry. Use WGS84 [longitude,latitude].')
      return { ...info, lines: [path] }
    }
    const track = ref && sources.tracks.get(ref)
    if (!track) throw new Error('Use a plan_world_route ref from this branch or omit routes.')
    used.add(track.source)
    return { ...info, ...track }
  })
  return { markers: pins, coordinateSystem, routes: tracks, sources: [...used] }
}

export function mapToolInstructions(tools: { name: string }[]) {
  const names = new Set(tools.map(tool => tool.name))
  const mainland = names.has('plan_route')
  const world = names.has('plan_world_route')
  if (!mainland && !world) return ''
  return '\nFor requested place searches and directions, choose tools by the actual places and route endpoints in the question and conversation, regardless of language or UI locale. ' +
    'Ask for the city only if ambiguous. Never ask the user to choose a provider. ' +
    (names.has('get_current_location') ? 'For an unspecified “near me” request, use get_current_location first to identify the region. ' : '') +
    (mainland ? 'Mainland China: use search_places and plan_route (Amap, GCJ-02). ' :
      'Mainland China: Amap lookup is unavailable. Only preview verified GCJ-02 coordinates. ') +
    (world ? 'Everywhere else, including Hong Kong, Macao and Taiwan: use search_world_places and plan_world_route (WGS84). ' :
      'Outside mainland China live lookup is unavailable. Only preview verified WGS84 coordinates. ') +
    'Keep regions and coordinate systems separate. Never send a lookup to the other region as a fallback.'
}

export const mapInstructions = ' For map requests, nearby recommendations or route comparisons, create or update a type map artifact when coordinates are available. Choose automatically, never ask for a map provider or key. Use only confirmed coordinates or result refs. ' +
  'Mainland China GCJ-02 → Amap, up to 10 markers (ref = search_places id), combined external link and individual previews. Routes switch one at a time by 1-based from/to marker numbers and mode. Use amap_route for a single route with driving via points. ' +
  'Elsewhere WGS84 → world map, up to 50 markers and 12 simultaneous routes. Use markers [{ref}] from search_world_places or {name,lng,lat}. Each route needs name plus plan_world_route ref or a verified path of [lng,lat] pairs. If geometry is unavailable show pins only. Never invent tracks, times or coordinates. Optional group labels filter days, detail shows notes, current marks a verified user position.'
