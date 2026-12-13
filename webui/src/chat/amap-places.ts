import type { Message } from './types.ts'
import { amapRouteUrl } from './amap-route.ts'

interface Place {
  id?: string
  name: string
  location: string
  address?: string
  city?: string
  district?: string
  phone?: string
  features?: string
  distanceMeters?: number
  walkingSeconds?: number
  rating?: number
  costCny?: number
  hoursToday?: string
  hoursWeek?: string
}

export interface PlaceList {
  center?: string
  places: Place[]
}

function validPoint(value: unknown): value is string {
  if (typeof value !== 'string' || !/^-?\d{1,3}(\.\d+)?,\s*-?\d{1,2}(\.\d+)?$/.test(value)) return false
  const [lng, lat] = value.split(',').map(Number)
  return Math.abs(lng) <= 180 && Math.abs(lat) <= 90
}

// Imported transcripts can contain arbitrary tool output. Only render known fields,
// and construct every link locally on an Amap origin.
export function readPlaceList(message: Message): PlaceList | undefined {
  if (message.type !== 'tool') return
  const part = message.parts[0]
  if (part?.type !== 'tool_output' || part.payload.tool_name !== 'search_places' || part.payload.is_error) return
  try {
    const data = JSON.parse(part.payload.content[0].text)
    if (data.source !== 'Amap' || data.coordinateSystem !== 'GCJ-02' || !Array.isArray(data.places)
      || !data.places.length || data.places.length > 10 || (data.center && !validPoint(data.center))) return
    for (const place of data.places) {
      if (!validPoint(place.location) || typeof place.name !== 'string' || !place.name.trim()) return
      if (place.id != null && (typeof place.id !== 'string' || !/^[a-z0-9]+$/i.test(place.id))) return
      for (const key of ['address', 'city', 'district', 'phone', 'features', 'hoursToday', 'hoursWeek']) {
        if (place[key] != null && typeof place[key] !== 'string') return
      }
      for (const key of ['distanceMeters', 'walkingSeconds', 'rating', 'costCny']) {
        if (place[key] != null && (!Number.isFinite(place[key]) || place[key] < 0)) return
      }
    }
    return { center: data.center, places: data.places }
  } catch { return }
}

const label = (name: string) => name.replace(/[,;|]/g, ' ')

export function placesMapUrl(places: Place[]) {
  const url = new URL('https://uri.amap.com/marker')
  url.searchParams.set('markers', places.map(p => p.id || p.location + ',' + label(p.name)).join('|'))
  url.searchParams.set('src', 'Meowssenger')
  url.searchParams.set('callnative', '0')
  return url.href
}

export function placePreviewUrl(place: Place, origin?: string) {
  const [lng, lat] = place.location.split(',').map(Number)
  if (origin) {
    const [fromLng, fromLat] = origin.split(',').map(Number)
    return amapRouteUrl({ mode: 'walk', from: { lng: fromLng, lat: fromLat }, to: { lng, lat, name: label(place.name) } })
  }
  if (!place.id) return
  const url = new URL('https://www.amap.com/ssr/embed/place')
  url.search = new URLSearchParams({ id: place.id, name: place.name, lng: String(lng), lat: String(lat), platform: 'pc' }).toString()
  return url.href
}
