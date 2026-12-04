// @ts-nocheck
// Road routes and drive times, from an OSRM-compatible routing service.
// Server-side only: no key is ever sent to a browser. Answers are cached by
// Next's data cache, keyed on the request, so many people watching the same
// van cost one lookup, and a slow or failing service just means "no route
// line / no estimate" — never a made-up one.
//
// Default is the public OSRM demo service: free, no key, no live traffic, and
// no guarantee of availability. Set ROUTING_BASE_URL to a paid or self-hosted
// OSRM-compatible service when traffic grows.
const BASE = (process.env.ROUTING_BASE_URL || 'https://router.project-osrm.org').replace(/\/$/, '')
const TIMEOUT_MS = 4500

type LatLng = { lat: number; lng: number }

async function osrm(points: LatLng[], overview: 'full' | 'false', revalidate: number) {
  if (points.length < 2) return null
  const path = points.map(p => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';')
  const url = `${BASE}/route/v1/driving/${path}?overview=${overview}&geometries=geojson&steps=false`
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'FoodTaxi/1.0 (thefoodtaxi.com)' }, next: { revalidate } })
    if (!res.ok) return null
    const data = await res.json()
    const route = data?.code === 'Ok' ? data.routes?.[0] : null
    return route ?? null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// The road line through a day's stops, in order. Changes only when the stops
// do, so it is cached for a day.
export async function routeThrough(points: LatLng[]): Promise<{ coordinates: [number, number][]; legSeconds: number[] } | null> {
  const route = await osrm(points, 'full', 24 * 3600)
  if (!route?.geometry?.coordinates?.length) return null
  return {
    coordinates: route.geometry.coordinates.map(([lng, lat]: [number, number]) => [lat, lng]),
    legSeconds: (route.legs ?? []).map((l: any) => Number(l.duration) || 0),
  }
}

// Driving seconds between two points. The van position is rounded to about
// 100 m and the answer kept for a minute, so a moving van costs at most one
// lookup a minute however many people are watching.
export async function driveSeconds(from: LatLng, to: LatLng, roundFrom = true): Promise<number | null> {
  const f = roundFrom ? { lat: Math.round(from.lat * 1000) / 1000, lng: Math.round(from.lng * 1000) / 1000 } : from
  const route = await osrm([f, to], 'false', roundFrom ? 60 : 24 * 3600)
  const s = Number(route?.duration)
  return Number.isFinite(s) ? s : null
}
