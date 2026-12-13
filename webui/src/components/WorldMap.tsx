import { useEffect, useRef, useState } from 'react'
import { Map as MapView, Marker, LngLatBounds, NavigationControl, type GeoJSONSource } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { navigationLinks, type MapContent, type Position } from '../chat/map'
import { useI18n } from '../i18n/useI18n'

type Data = Extract<MapContent, { coordinateSystem: 'WGS84' }>
const colors = ['#235fc7', '#008562', '#d85516', '#8c42bb', '#b93264', '#007a99', '#75582b', '#465bc3', '#286f35', '#ae6012', '#5e45a3', '#92344a']

export default function WorldMap({ data }: { data: Data }) {
  const { t } = useI18n()
  const container = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<MapView>()
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [group, setGroup] = useState('')
  const [route, setRoute] = useState<number>()
  const [pin, setPin] = useState<number>()
  const navigation = pin != null ? navigationLinks({ waypoints: [[data.markers[pin].lng, data.markers[pin].lat]] })
    : route != null && data.routes[route]?.navigation ? navigationLinks(data.routes[route].navigation) : undefined
  const groups = [...new Set([...data.markers, ...data.routes].flatMap(item => item.group ? [item.group] : []))]

  useEffect(() => {
    let map: MapView
    try {
      map = new MapView({ container: container.current!, style: 'https://tiles.openfreemap.org/styles/liberty',
        center: [data.markers[0]?.lng ?? data.routes[0].lines[0][0][0], data.markers[0]?.lat ?? data.routes[0].lines[0][0][1]],
        zoom: 13, attributionControl: { compact: true } })
    } catch {
      setFailed(true)
      return
    }
    map.addControl(new NavigationControl({ showCompass: false }))
    const timer = window.setTimeout(() => setFailed(true), 20000)
    map.once('load', () => {
      window.clearTimeout(timer)
      map.addSource('tracks', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      const layout = { 'line-join': 'round', 'line-cap': 'round' } as const
      map.addLayer({ id: 'outline', type: 'line', source: 'tracks', layout, paint: { 'line-color': '#ffffff', 'line-width': 8 } })
      map.addLayer({ id: 'routes', type: 'line', source: 'tracks', layout, paint: { 'line-color': ['get', 'color'], 'line-width': 5 } })
      map.on('click', 'routes', e => {
        const index = e.features?.[0]?.properties.index
        if (Number.isInteger(index)) { setPin(undefined); setRoute(prev => prev === index ? undefined : index) }
      })
      map.on('mouseenter', 'routes', () => { map.getCanvas().style.cursor = 'pointer' })
      map.on('mouseleave', 'routes', () => { map.getCanvas().style.cursor = '' })
      setView(map)
      setFailed(false)
    })
    map.on('error', e => { if (!('sourceId' in e) && !map.getStyle()) setFailed(true) })
    return () => { window.clearTimeout(timer); map.remove() }
  }, [data, revision])

  useEffect(() => {
    if (!view) return
    const visible = (item: { group?: string }) => !group || !item.group || item.group === group
    const bounds = new LngLatBounds()
    const features = data.routes.flatMap((item, i) => {
      if (!visible(item) || (route != null && route !== i)) return []
      for (const line of item.lines) for (const p of line) bounds.extend(p)
      return [{ type: 'Feature' as const, properties: { index: i, color: colors[i] },
        geometry: { type: 'MultiLineString' as const, coordinates: item.lines } }]
    })
    view.getSource<GeoJSONSource>('tracks')?.setData({ type: 'FeatureCollection', features })
    const markers = data.markers.flatMap((item, i) => {
      if (!visible(item)) return []
      const xy: Position = [item.lng, item.lat]
      if (route == null) bounds.extend(xy)
      const element = document.createElement('button')
      element.className = 'map-pin' + (item.current ? ' current' : '')
      element.textContent = String(i + 1)
      element.setAttribute('aria-label', item.name)
      element.setAttribute('aria-pressed', String(pin === i))
      element.onclick = () => setPin(i)
      return [new Marker({ element }).setLngLat(xy).addTo(view)]
    })
    const selected = pin != null ? data.markers[pin] : undefined
    if (selected) view.easeTo({ center: [selected.lng, selected.lat], zoom: Math.max(view.getZoom(), 15), duration: 250 })
    else if (!bounds.isEmpty()) view.fitBounds(bounds, { padding: 48, maxZoom: 15, duration: 0 })
    return () => { for (const marker of markers) marker.remove() }
  }, [data, view, route, group, pin])

  function reset(nextGroup = '') {
    setGroup(nextGroup)
    setRoute(undefined)
    setPin(undefined)
  }

  return <>
    <div className="artifact-controls">
      <button className="config-button" aria-pressed={!group && route == null && pin == null} onClick={() => reset()}>{t('Show all')}</button>
      {groups.map(g => <button key={g} className="config-button" aria-pressed={group === g} onClick={() => reset(g)}>{g}</button>)}
      <span>{t('{places} places · {routes} routes', { places: data.markers.length, routes: data.routes.length })}</span>
    </div>
    <div className="world-map" ref={container} hidden={failed} aria-label={t('Map')} />
    {failed ? <p className="artifact-controls" role="alert">{t('Map unavailable. Check WebGL and your connection.')}
      <button className="config-button" onClick={() => { setView(undefined); setFailed(false); setRevision(n => n + 1) }}>{t('Retry')}</button>
    </p> : !view && <p role="status">{t('Loading map…')}</p>}
    {pin != null && <div className="map-selection" aria-live="polite"><strong>{data.markers[pin].name}</strong>
      <span>{data.markers[pin].detail}</span></div>}
    {navigation && <div className="artifact-controls">
      <span>{t('Open directions in')}</span>
      {navigation.google && <a className="config-button" target="_blank" rel="noopener noreferrer" href={navigation.google}>Google Maps ↗</a>}
      <a className="config-button" target="_blank" rel="noopener noreferrer" href={navigation.apple}>Apple Maps ↗</a>
    </div>}
    <div className="map-list">
      {data.routes.map((r, i) => group && r.group && r.group !== group ? null :
        <button key={'r' + i} aria-pressed={route === i} onClick={() => { setRoute(route === i ? undefined : i); setPin(undefined) }}>
          <b style={{ background: colors[i] }}>↝</b><span>{r.name}
            <small>{[r.group, r.source, r.distanceMeters != null && (r.distanceMeters / 1000).toFixed(2) + ' km',
              r.durationSeconds != null && t('{minutes} min', { minutes: Math.ceil(r.durationSeconds / 60) }), r.detail].filter(Boolean).join(' · ')}</small>
          </span>
        </button>)}
      {data.markers.map((p, i) => group && p.group && p.group !== group ? null :
        <button key={i} aria-pressed={pin === i} onClick={() => setPin(pin === i ? undefined : i)}>
          <b className={p.current ? 'current' : ''}>{i + 1}</b>
          <span>{p.name}<small>{[p.group, p.detail, failed && [p.lng, p.lat].join(', ')].filter(Boolean).join(' · ')}</small></span>
        </button>)}
    </div>
  </>
}
