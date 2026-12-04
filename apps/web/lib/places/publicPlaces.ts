// Public view of the Google-listed food businesses already saved in
// discovered_businesses. That table also holds private outreach data
// (emails, phone numbers, invitation tokens, notes), so nothing reaches a
// visitor except through the explicit field list below. Reads only what is
// stored — it never calls Google, so a visitor can never cost the platform
// money by loading the map.

export const PUBLIC_PLACE_COLUMNS = 'google_place_id, name, address, postcode, lat, lng, business_type, rating, claimed_at'

// Search rings, in miles: widen only until there is something to show.
export const PUBLIC_PLACE_RADII_MILES = [5, 10, 25]
// Nearest first; more than this turns a phone-sized map into a wall of pins.
export const PUBLIC_PLACE_LIMIT = 80

export type PublicPlace = {
  place_id: string
  name: string
  address: string
  postcode: string | null
  lat: number
  lng: number
  rating: number | null
  total_ratings: number
  open_now: null
  food_type: string
  source: 'google_places'
  claimed: boolean
  foodtaxi_slug: string | null
  distance_miles: number
}

export function validCoords(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
}

export function milesBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return R * 2 * Math.asin(Math.sqrt(a))
}

// A square that contains the search circle — a cheap first filter in the database.
export function boundingBox(lat: number, lng: number, miles: number) {
  const dLat = miles / 69
  const dLng = miles / (69 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)))
  return { latMin: lat - dLat, latMax: lat + dLat, lngMin: lng - dLng, lngMax: lng + dLng }
}

// "Howe & Co" and "Howe and Co" are the same business.
const norm = (s: string) => (s ?? '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '')

// Which registered FoodTaxi business (if any) a Google listing is, so the
// same business is not shown twice. Matched on the name only: a shared
// postcode is not enough, because neighbouring businesses share one (on the
// live data that rule hid a different chip shop next door to a FoodTaxi van).
export function matchFoodTaxiSlug(
  place: { name?: string | null; postcode?: string | null },
  registered: { slug?: string | null; name?: string | null; postcode?: string | null }[],
): string | null {
  const gKey = norm(place.name ?? '')
  for (const b of registered) {
    if (!b?.slug) continue
    const key = norm(b.name ?? '')
    if (key.length < 6 || gKey.length < 6) continue
    if (gKey.includes(key) || key.includes(gKey)) return b.slug
    const prefix = Math.min(8, key.length, gKey.length)
    if (prefix >= 6 && gKey.slice(0, prefix) === key.slice(0, prefix)) return b.slug
  }
  return null
}

// One stored row → the only fields a visitor may see. Returns null for rows
// that cannot be placed on a map.
export function toPublicPlace(row: any, origin: { lat: number; lng: number }): PublicPlace | null {
  const lat = Number(row?.lat)
  const lng = Number(row?.lng)
  if (!row?.google_place_id || !row?.name || row?.lat == null || row?.lng == null || !validCoords(lat, lng)) return null
  const rating = row.rating == null ? null : Number(row.rating)
  return {
    place_id: String(row.google_place_id),
    name: String(row.name),
    address: String(row.address ?? ''),
    postcode: row.postcode ? String(row.postcode) : null,
    lat,
    lng,
    rating: Number.isFinite(rating as number) ? rating : null,
    total_ratings: 0,
    open_now: null, // stored data cannot know whether somewhere is open right now
    food_type: String(row.business_type ?? 'fast_food'),
    source: 'google_places',
    claimed: !!row.claimed_at,
    foodtaxi_slug: null,
    distance_miles: milesBetween(origin.lat, origin.lng, lat, lng),
  }
}

// Rows → what the public map shows for one search ring.
export function selectPublicPlaces(
  rows: any[],
  origin: { lat: number; lng: number },
  miles: number,
  registered: { slug?: string | null; name?: string | null; postcode?: string | null }[] = [],
): PublicPlace[] {
  const seen = new Set<string>()
  const out: PublicPlace[] = []
  for (const row of rows ?? []) {
    const p = toPublicPlace(row, origin)
    if (!p || p.distance_miles > miles || seen.has(p.place_id)) continue
    seen.add(p.place_id)
    p.foodtaxi_slug = matchFoodTaxiSlug(p, registered)
    out.push(p)
  }
  return out.sort((a, b) => a.distance_miles - b.distance_miles).slice(0, PUBLIC_PLACE_LIMIT)
}
