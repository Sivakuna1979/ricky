// @ts-nocheck
// GET /api/track/<business slug>[?date=YYYY-MM-DD][&lite=1]
//
// Public feed for the live tracking map: the van's position (only when it may
// be shown — see lib/tracking/visibility.ts), today's numbered stops with
// their status, route progress and the estimated arrival at the next stop.
// `lite=1` leaves out the road line, which the map already has.
//
// The short shared cache means a crowd watching one van is a handful of
// requests to the database, not one each every few seconds.
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { buildTrackingSnapshot } from '@/lib/tracking/snapshot'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const admin = await createAdminClient()
    const snapshot = await buildTrackingSnapshot(admin, params.slug, {
      date: req.nextUrl.searchParams.get('date'),
      lite: req.nextUrl.searchParams.get('lite') === '1',
    })
    if (!snapshot) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json(snapshot, { headers: { 'Cache-Control': 'public, s-maxage=4, stale-while-revalidate=4' } })
  } catch (err: any) {
    console.error('[track]', err?.message)
    return NextResponse.json({ error: 'Tracking is temporarily unavailable' }, { status: 503 })
  }
}
