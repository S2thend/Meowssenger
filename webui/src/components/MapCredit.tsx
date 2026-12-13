export default function MapCredit({ sources }: { sources: string[] }) {
  if (!sources.length) return null
  return <small className="map-credit">
    {sources.includes('Geoapify') && <>Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a> · </>}
    {sources.includes('Photon') && <><a href="https://photon.komoot.io/" target="_blank" rel="noopener noreferrer">Photon</a> · </>}
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
  </small>
}
