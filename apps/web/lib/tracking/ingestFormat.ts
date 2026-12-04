// Turns whatever a phone tracking app sends into one clean GPS fix, or a
// reason to ignore it. Understands the formats of the two free apps the
// dashboard recommends (Traccar Client and OwnTracks) plus a plain
// {latitude, longitude} body, so a hardware tracker that can post JSON works too.
import { validLatLng } from './geo'

export type Fix = { latitude: number; longitude: number; heading: number | null; speed: number | null; accuracy: number | null; recordedAt: string }
export type ParseResult = { ok: true; fix: Fix } | { ok: false; reason: string }

export const MAX_INGEST_ACCURACY_M = 150   // coarser than this is a Wi-Fi/cell guess, not GPS
const MAX_AGE_MS = 12 * 60 * 60 * 1000     // apps upload buffered points after a signal gap
const MAX_FUTURE_MS = 2 * 60 * 1000

const n = (v: any): number | null => {
  if (v == null || v === '') return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}

function toIso(ts: any, now: number): string | null {
  if (ts == null || ts === '') return new Date(now).toISOString()
  let ms: number
  if (typeof ts === 'number' || /^\d+(\.\d+)?$/.test(String(ts))) {
    const v = Number(ts)
    ms = v > 1e12 ? v : v * 1000           // milliseconds or seconds since 1970
  } else {
    ms = Date.parse(String(ts))
  }
  if (!Number.isFinite(ms)) return null
  return new Date(ms).toISOString()
}

export function parseFix(query: Record<string, any>, body: any, now: number = Date.now()): ParseResult {
  const b = body && typeof body === 'object' ? body : {}
  // OwnTracks sends other message types (status, transitions) to the same address.
  if (b._type && b._type !== 'location') return { ok: false, reason: 'not_a_location_message' }

  const coords = b.location?.coords ?? b.coords ?? null   // Traccar Client's JSON shape
  const src = coords ?? b
  const lat = n(src.latitude ?? src.lat ?? query.lat ?? query.latitude)
  const lng = n(src.longitude ?? src.lon ?? src.lng ?? query.lon ?? query.lng ?? query.longitude)
  if (lat == null || lng == null || !validLatLng(lat, lng)) return { ok: false, reason: 'no_valid_position' }

  const accuracy = n(src.accuracy ?? src.acc ?? query.accuracy ?? query.hdop)
  if (accuracy != null && accuracy > MAX_INGEST_ACCURACY_M) return { ok: false, reason: 'too_inaccurate' }

  const recordedAt = toIso(b.location?.timestamp ?? b.timestamp ?? b.tst ?? query.timestamp, now)
  if (!recordedAt) return { ok: false, reason: 'bad_timestamp' }
  const t = new Date(recordedAt).getTime()
  if (t > now + MAX_FUTURE_MS) return { ok: false, reason: 'timestamp_in_future' }
  if (t < now - MAX_AGE_MS) return { ok: false, reason: 'too_old' }

  let speed = n(src.speed ?? query.speed)                 // m/s (Traccar JSON, browser)
  if (speed == null && n(b.vel) != null) speed = n(b.vel)! / 3.6   // OwnTracks: km/h
  else if (coords == null && query.speed != null && b.latitude == null) speed = n(query.speed)! * 0.514444 // Traccar query string: knots
  if (speed != null && speed < 0) speed = null            // "-1" means unknown

  let heading = n(src.heading ?? src.bearing ?? b.cog ?? query.bearing ?? query.heading)
  if (heading != null && (heading < 0 || heading > 360)) heading = null

  return { ok: true, fix: { latitude: lat, longitude: lng, heading, speed, accuracy, recordedAt } }
}
