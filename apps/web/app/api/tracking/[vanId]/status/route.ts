// @ts-nocheck
// GET /api/tracking/[vanId]/status — for the van's owner/driver only.
// The truth about tracking right now: when the last position arrived, whether
// customers can currently see the van and (if not) why, the private address
// for the background tracking app, and whether the database update that
// stop pins, delays and the privacy setting depend on has been run.
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { authorizeVan } from '@/lib/tracking/authorizeVan'
import { publicVanPosition } from '@/lib/tracking/publicPosition'
import { trackingKeyFor } from '@/lib/tracking/token'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: { vanId: string } }) {
  const auth = await authorizeVan(params.vanId)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const admin = await createAdminClient()

  const { data: van } = await admin.from('vans').select('*').eq('id', params.vanId).maybeSingle()
  if (!van) return NextResponse.json({ error: 'Van not found' }, { status: 404 })
  const { data: latest } = await admin.from('live_locations')
    .select('latitude, longitude, accuracy, recorded_at').eq('van_id', params.vanId)
    .order('recorded_at', { ascending: false }).limit(1).maybeSingle()
  const pub = await publicVanPosition(admin, params.vanId)
  const { data: stops } = await admin.from('van_schedule').select('*').eq('van_id', params.vanId)
  const key = trackingKeyFor(params.vanId)
  const origin = req.nextUrl.origin.replace('://thefoodtaxi.com', '://www.thefoodtaxi.com')

  return NextResponse.json({
    lastFix: latest ? { at: latest.recorded_at, ageSeconds: Math.round((Date.now() - new Date(latest.recorded_at).getTime()) / 1000), accuracy: latest.accuracy, latitude: latest.latitude, longitude: latest.longitude } : null,
    publicState: pub?.state ?? 'off',
    publicReason: pub?.state === 'off' ? pub.reason : null,
    visibility: van.tracking_visibility ?? 'scheduled',
    appAddress: key ? `${origin}/api/tracking/ingest/${params.vanId}/${key}` : null,
    databaseReady: 'tracking_visibility' in van,
    stops: { total: (stops ?? []).length, pinned: (stops ?? []).filter((s: any) => s.latitude != null && s.longitude != null).length },
  })
}

// PATCH { visibility: 'scheduled' | 'always' | 'hidden' } — who can see the van and when.
export async function PATCH(req: NextRequest, { params }: { params: { vanId: string } }) {
  const auth = await authorizeVan(params.vanId)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const body = await req.json().catch(() => ({}))
  if (!['scheduled', 'always', 'hidden'].includes(body.visibility)) return NextResponse.json({ error: 'Unknown setting' }, { status: 400 })
  const admin = await createAdminClient()
  const { error } = await admin.from('vans').update({ tracking_visibility: body.visibility }).eq('id', params.vanId)
  if (error) return NextResponse.json({ error: 'This setting needs the tracking database update to be run first.', needs_database_update: true }, { status: 409 })
  return NextResponse.json({ ok: true, visibility: body.visibility })
}
