import type { ToolPlugin } from '../types'

export async function currentPosition(signal: AbortSignal) {
  signal.throwIfAborted()
  const geo = navigator.geolocation
  if (!geo) throw new Error('Location requires a supported browser on HTTPS or localhost.')
  let watch: number | undefined
  let abort: (() => void) | undefined
  try {
    return await new Promise<GeolocationPosition>((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      watch = geo.watchPosition(resolve, error => {
        const message = error.code === 1 ? 'Location permission was denied.'
          : error.code === 3 ? 'The location request timed out.' : 'The device could not determine its location.'
        reject(new Error(message))
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 })
    })
  } finally {
    if (watch !== undefined) geo.clearWatch(watch)
    if (abort) signal.removeEventListener('abort', abort)
  }
}

export const locationPlugin: ToolPlugin = {
  id: 'location',
  title: 'Current location',
  description: 'When you ask about your location or nearby places, your device coordinates are shared with the chat model after browser permission is granted.',
  enableLabel: 'Enable current location',
  fields: [],
  async createTools() {
    return [{
      name: 'get_current_location',
      description: 'Get the device location once when the user requests their position or nearby information. Coordinates are WGS84; convert before using APIs that require GCJ-02.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      async execute(_id, _args, signal) {
        const { coords, timestamp } = await currentPosition(signal)
        signal.throwIfAborted()
        const result = { longitude: coords.longitude, latitude: coords.latitude, coordinateSystem: 'WGS84',
          accuracyMeters: coords.accuracy, measuredAt: new Date(timestamp).toISOString() }
        return { content: [{ type: 'text', text: JSON.stringify(result) }], details: {} }
      },
    }]
  },
}
