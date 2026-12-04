// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { authorizeVan } from '@/lib/tracking/authorizeVan'
import { parseFix } from '@/lib/tracking/ingestFormat'
import { recordPosition } from '@/lib/tracking/record'
import { publicVanPosition } from '@/lib/tracking/publicPosition'

export const dynamic = 'force-dynamic'

// POST /api/tracking/[vanId]/location — the driver's browser ("GO LIVE") sends
// a GPS fix every few seconds while the page is open. Only someone who owns
// or works on this van may post for it.
export async function POST(req: NextRequest, { params }: { params: { vanId: string } }) {
  const auth = await authorizeVan(params.vanId)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const body = await req.json().catch(() => null)
  const parsed = parseFix({}, body)
  if (!parsed.ok) return NextResponse.json({ error: 'latitude and longitude are required', reason: parsed.reason }, { status: 400 })

  const admin = await createAdminClient()
  const result = await recordPosition(admin, params.vanId, parsed.fix, auth.userId)
  if (!result.ok) return NextResponse.json({ error: result.reason }, { status: result.status ?? 500 })
  return NextResponse.json({ ok: true, stored: result.stored })
}

// GET /api/tracking/[vanId]/location — the van's position for a public map.
// Returns coordinates only when the public may see them: fresh, and inside
// the van's working hours. An old or out-of-hours position is not returned,
// so the place a van is parked overnight is never published.
export async function GET(_req: NextRequest, { params }: { params: { vanId: string } }) {
  try {
    const admin = await createAdminClient()
    const t = await publicVanPosition(admin, params.vanId)
    if (!t || t.state === 'off') return NextResponse.json({ location: null, state: 'off', reason: t?.reason ?? 'no_signal' })
    return NextResponse.json({
      state: t.state, latitude: t.lat, longitude: t.lng, heading: t.heading, speed: t.speed, accuracy: t.accuracy,
      recorded_at: t.updatedAt, age_seconds: t.ageSeconds,
    })
  } catch {
    return NextResponse.json({ location: null, state: 'off', reason: 'no_signal' })
  }
}
