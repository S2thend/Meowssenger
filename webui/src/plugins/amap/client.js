import { browserFetch } from '../../chat/events.js'

export async function request(path, params, apiKey, signal) {
  signal.throwIfAborted()
  const url = new URL(path, 'https://restapi.amap.com')
  url.search = new URLSearchParams({ ...params, key: apiKey }).toString()
  const response = await browserFetch(url.href, { signal, referrerPolicy: 'no-referrer' })
  if (!response.ok) throw new Error('Amap HTTP ' + response.status)
  const data = await response.json()
  if (data.status !== '1') {
    const error = String(data.info ?? 'Request failed') + ' (' + data.infocode + ')'
    throw new Error('Amap: ' + error.replaceAll(apiKey, '[redacted]'))
  }
  return data
}

export function coordinates(input) {
  if (typeof input !== 'string' || !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(input)) return
  const [lng, lat] = input.split(',').map(Number)
  if (Math.abs(lng) > 180 || Math.abs(lat) > 90) throw new Error('Invalid longitude or latitude')
  return [lng.toFixed(6), lat.toFixed(6)].join(',')
}

export async function convertToAmap(points, system, apiKey, signal) {
  const normalized = points.map(coordinates)
  if (normalized.some(p => !p) || !['WGS84', 'BD-09'].includes(system)) throw new Error('Expected WGS84 or BD-09 longitude,latitude.')
  const data = await request('/v3/assistant/coordinate/convert', {
    locations: normalized.join('|'), coordsys: system === 'WGS84' ? 'gps' : 'baidu',
  }, apiKey, signal)
  const converted = typeof data.locations === 'string' ? data.locations.split(';').map(coordinates) : []
  if (converted.length !== points.length || converted.some(p => !p)) throw new Error('Amap could not convert all coordinates.')
  return converted
}

export async function resolvePlace(input, needsCity, apiKey, signal, city) {
  const name = input.trim()
  const location = coordinates(name)
  if (location) {
    if (!needsCity) return { name, location }
    const data = await request('/v3/geocode/regeo', { location }, apiKey, signal)
    return { name, location, citycode: data.regeocode?.addressComponent?.citycode }
  }
  const data = await request('/v3/geocode/geo', { address: name, ...(city && { city }) }, apiKey, signal)
  const [match] = data.geocodes ?? []
  if (data.geocodes?.length !== 1 || !coordinates(match?.location) || ['国家', '省', '市', '区县'].includes(match.level)) {
    throw new Error('Amap needs a more specific address or confirmed GCJ-02 coordinates for ' + name)
  }
  return { name: match.formatted_address || name, location: match.location, citycode: match.citycode }
}
