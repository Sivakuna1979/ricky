// A "use my current location" search carries raw coordinates. Older links and
// some fallbacks put them in the text box as "51.3603,-0.2940", which is not
// a postcode or a town — so the search page has to recognise that shape
// itself instead of sending it to a place-name lookup that can never match.
export const MY_LOCATION_LABEL = 'My location'

export function parseLatLng(text: string | null | undefined): { lat: number; lng: number } | null {
  if (!text) return null
  const m = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text)
  if (!m) return null
  const lat = parseFloat(m[1])
  const lng = parseFloat(m[2])
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null
  return { lat, lng }
}

// True for text that stands for "where I am" rather than a place to look up.
export function isLocationPlaceholder(text: string | null | undefined): boolean {
  if (!text) return false
  return text.trim().toLowerCase() === MY_LOCATION_LABEL.toLowerCase() || parseLatLng(text) !== null
}
