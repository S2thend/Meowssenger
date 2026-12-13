import { useState } from 'react'
import { placePreviewUrl, placesMapUrl, type PlaceList } from '../chat/amap-places'
import { useI18n } from '../i18n/useI18n'
import Icon from './Icon'

export default function PlaceResults({ list }: { list: PlaceList }) {
  const { t } = useI18n()
  const [expanded, setExpanded] = useState(false)
  const [preview, setPreview] = useState<string>()
  const toggle = (url: string) => setPreview(preview === url ? undefined : url)
  return <section className="place-results">
    <div className="place-toolbar">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        <Icon name="pin" size={17} />
        {list.places.length === 1 ? t('Amap · 1 place') : t('Amap · {count} places', { count: list.places.length })}
        <Icon name="right" size={14} />
      </button>
      <a href={placesMapUrl(list.places)} target="_blank" rel="noopener noreferrer">{t('View on map ↗')}</a>
    </div>
    {expanded && <ol>{list.places.map((place, index) => {
      const map = placePreviewUrl(place)
      const walk = list.center && placePreviewUrl(place, list.center)
      const stats = [
        place.rating && '★ ' + place.rating,
        place.costCny && t('¥{price} per person', { price: place.costCny }),
        place.distanceMeters != null && t('{meters} m straight line', { meters: place.distanceMeters }),
        place.walkingSeconds != null && t('{minutes} min walk', { minutes: Math.ceil(place.walkingSeconds / 60) }),
      ].filter(Boolean)
      const hours = place.hoursToday || place.hoursWeek
      return <li key={place.id ?? index}>
        <h3><span>{index + 1}</span><a href={placesMapUrl([place])} target="_blank" rel="noopener noreferrer">{place.name} ↗</a></h3>
        {stats.length > 0 && <p className="place-stats">{stats.join(' · ')}</p>}
        <p>{[place.city, place.district, place.address].filter(Boolean).join(' ')}</p>
        {place.features && <p>{place.features}</p>}
        {hours && <p>{hours}</p>}
        {place.phone && <p>{place.phone}</p>}
        <div className="place-actions">
          {map && <button type="button" aria-pressed={preview === map} onClick={() => toggle(map)}>{t('Map')}</button>}
          {walk && <button type="button" aria-pressed={preview === walk} onClick={() => toggle(walk)}>{t('Walking route')}</button>}
        </div>
        {preview && (preview === map || preview === walk) && <iframe src={preview} title={place.name}
          sandbox="allow-scripts allow-same-origin" referrerPolicy="strict-origin-when-cross-origin" />}
      </li>
    })}</ol>}
  </section>
}
