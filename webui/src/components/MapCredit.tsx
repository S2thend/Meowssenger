export default function MapCredit({ sources }: { sources: string[] }) {
  if (!sources.length) return null
  return <small className="map-credit">
    {sources.includes('Geoapify') && <>Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a> · </>}
    {sources.includes('Photon') && <><a href="https://photon.komoot.io/" target="_blank" rel="noopener noreferrer">Photon</a> · </>}
    {sources.includes('Transitous') && <><a href="https://transitous.org/sources/" target="_blank" rel="noopener noreferrer">Transitous</a> · </>}
    {sources.includes('MOTIS') && <>MOTIS · </>}
    {sources.includes('OSRM') && <>OSRM · </>}
    {sources.includes('Valhalla') && <>Valhalla · </>}
    {(sources.includes('OSRM') || sources.includes('Valhalla')) && <>
      <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener noreferrer">FOSSGIS</a> · <a
        href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer">Fix the map</a> · </>}
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
  </small>
}
