import { lazy, Suspense, useState } from 'react'
import { amapRouteUrl } from '../chat/amap-route'
import { placePreviewUrl, placesMapUrl } from '../chat/amap-places'
import type { MapContent } from '../chat/map'
import { useI18n } from '../i18n/useI18n'
import MapCredit from './MapCredit'

const WorldMap = lazy(() => import('./WorldMap'))

function Amap({ data }: { data: Extract<MapContent, { coordinateSystem: 'GCJ-02' }> }) {
  const { t } = useI18n()
  const [active, setActive] = useState(0)
  const places = data.markers.map(p => ({ ...p, location: [p.lng, p.lat].join(',') }))
  const options = [
    ...data.routes.map(r => ({ ...r, url: amapRouteUrl(r.directions) })),
    ...places.map(p => ({ ...p, url: placePreviewUrl(p) })),
  ]
  const selected = options[active]
  return <>
    <div className="artifact-controls">
      {places.length > 1 && <a className="config-button" target="_blank" rel="noopener noreferrer"
        href={placesMapUrl(places)}>{t('All {count} places in Amap ↗', { count: places.length })}</a>}
      <a className="config-button" target="_blank" rel="noopener noreferrer" href={selected.url}>{t('Open in Amap ↗')}</a>
    </div>
    <iframe title={selected.name} src={selected.url} sandbox="allow-scripts allow-same-origin" referrerPolicy="strict-origin-when-cross-origin" />
    <div className="map-list">
      {options.map((item, i) => <button key={i} aria-pressed={active === i} onClick={() => setActive(i)}>
        <b>{i < data.routes.length ? '↝' : i - data.routes.length + 1}</b>
        <span>{item.group && item.group + ' · '}{item.name}{item.detail && <small>{item.detail}</small>}</span>
      </button>)}
    </div>
  </>
}

export default function MapArtifact({ content }: { content: MapContent }) {
  // ArtifactPanel is keyed by revision. Keep the camera steady when more chat messages arrive.
  const [data] = useState(content)
  const { t } = useI18n()
  if (data.coordinateSystem === 'GCJ-02') return <Amap data={data} />
  return <Suspense fallback={<p role="status">{t('Loading map…')}</p>}>
    <WorldMap data={data} />
    <MapCredit sources={data.sources} />
  </Suspense>
}
