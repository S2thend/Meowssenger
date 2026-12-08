import Ajv from 'ajv'

interface Place { lng: number; lat: number; name?: string }
export interface AmapRoute {
  from: Place
  to: Place
  mode: 'car' | 'walk' | 'ride' | 'bus' | 'motor'
  via?: Place[]
}

const place = {
  type: 'object', additionalProperties: false, required: ['lng', 'lat'],
  properties: {
    lng: { type: 'number', minimum: -180, maximum: 180 },
    lat: { type: 'number', minimum: -90, maximum: 90 },
    name: { type: 'string', pattern: '^[^,;]*$' },
  },
}

export const routeSchema = {
  type: 'object', additionalProperties: false, required: ['from', 'to', 'mode'],
  description: 'Amap route. Use verified GCJ-02 coordinates. Driving supports optional via points.',
  properties: {
    from: place, to: place,
    mode: { type: 'string', enum: ['car', 'walk', 'ride', 'bus', 'motor'] },
    via: { type: 'array', items: place, minItems: 1 },
  },
  if: { required: ['via'] }, then: { properties: { mode: { const: 'car' } } },
}

const validateRoute = new Ajv().compile(routeSchema)
export function isAmapRoute(value: unknown): value is AmapRoute {
  return Boolean(validateRoute(value))
}

export function amapRouteUrl(route: AmapRoute) {
  const point = (place: Place) => [place.lng, place.lat, place.name ?? ''].join(',')
  const url = new URL('https://www.amap.com/ssr/embed/dir')
  url.searchParams.set('from', point(route.from))
  url.searchParams.set('to', point(route.to))
  url.searchParams.set('type', route.mode)
  if (route.via) url.searchParams.set('via', route.via.map(point).join(';'))
  url.searchParams.set('platform', 'pc')
  return url.href
}
