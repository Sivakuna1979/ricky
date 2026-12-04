// @ts-nocheck
// Looks a stop up on the map by name. This only ever SUGGESTS a position:
// the owner checks it on a map and confirms (or drags the pin) before it is
// saved, because a street name can exist in more than one village.
const BASE = (process.env.GEOCODE_BASE_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '')

export type GeocodeCandidate = { lat: number; lng: number; label: string; kind: string }

export async function suggestStopPosition(name: string, village: string, near?: { lat: number; lng: number } | null): Promise<GeocodeCandidate[]> {
  const clean = (s: string) => String(s ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
  const queries = [...new Set([[clean(name), clean(village)].filter(Boolean).join(', '), clean(name)].filter(Boolean))]
  for (const q of queries) {
    const url = new URL(`${BASE}/search`)
    url.searchParams.set('q', q)
    url.searchParams.set('format', 'jsonv2')
    url.searchParams.set('limit', '5')
    url.searchParams.set('countrycodes', 'gb')
    url.searchParams.set('addressdetails', '0')
    // Prefer matches near the stops already pinned (same round, same area).
    if (near) url.searchParams.set('viewbox', `${near.lng - 0.35},${near.lat + 0.25},${near.lng + 0.35},${near.lat - 0.25}`)
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 6000)
    try {
      const res = await fetch(url.toString(), { signal: ctl.signal, headers: { 'User-Agent': 'FoodTaxi/1.0 (thefoodtaxi.com)', 'Accept-Language': 'en-GB' }, next: { revalidate: 7 * 24 * 3600 } })
      if (!res.ok) continue
      const rows = await res.json()
      const out = (Array.isArray(rows) ? rows : [])
        .map((r: any) => ({ lat: Number(r.lat), lng: Number(r.lon), label: String(r.display_name ?? ''), kind: String(r.type ?? r.category ?? '') }))
        .filter((r: any) => Number.isFinite(r.lat) && Number.isFinite(r.lng))
      if (out.length) return out
    } catch { /* try the next query */ } finally { clearTimeout(timer) }
  }
  return []
}
