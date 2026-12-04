// The private address a van's tracking app sends its position to contains a
// key derived from the van id and a server-only secret. Nothing is stored:
// the server can re-derive and check it, nobody else can produce it, and it
// reveals nothing about the secret. Changing TRACKING_INGEST_SECRET (or the
// service key it falls back to) invalidates every address at once.
import { createHmac, timingSafeEqual } from 'crypto'

function secret(): string | null {
  return process.env.TRACKING_INGEST_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || null
}

export function trackingKeyFor(vanId: string, secretOverride?: string): string | null {
  const s = secretOverride ?? secret()
  if (!s || !vanId) return null
  return createHmac('sha256', s).update(`foodtaxi-tracking:${vanId}`).digest('base64url').slice(0, 24)
}

export function trackingKeyValid(vanId: string, key: string | null | undefined, secretOverride?: string): boolean {
  const expected = trackingKeyFor(vanId, secretOverride)
  if (!expected || !key) return false
  const a = Buffer.from(expected), b = Buffer.from(String(key))
  return a.length === b.length && timingSafeEqual(a, b)
}
