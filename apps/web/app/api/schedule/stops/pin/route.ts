// @ts-nocheck
// Map positions for schedule stops.
//   POST { van_id, stop_id }                      → suggested positions (nothing saved)
//   PUT  { van_id, stop_id, latitude, longitude } → save the position the owner confirmed
//   PUT  { van_id, stop_id, clear: true }         → remove it
// Positions are only ever saved by the owner confirming them on a map.
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { authorizeVan } from '@/lib/tracking/authorizeVan'
import { suggestStopPosition } from '@/lib/tracking/geocode'
import { validLatLng } from '@/lib/tracking/geo'

const NEEDS_UPDATE = { error: 'Map pins need the tracking database update to be run first.', needs_database_update: true }

async function load(body: any) {
  if (!body?.van_id || !body?.stop_id) return { error: NextResponse.json({ error: 'van_id and stop_id required' }, { status: 400 }) }
  const auth = await authorizeVan(body.van_id)
  if (!auth.ok) return { error: NextResponse.json({ error: auth.error }, { status: auth.status }) }
  const admin = await createAdminClient()
  const { data: stop } = await admin.from('van_schedule').select('*').eq('id', body.stop_id).eq('van_id', body.van_id).maybeSingle()
  if (!stop) return { error: NextResponse.json({ error: 'Stop not found on this van' }, { status: 404 }) }
  return { admin, stop }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const { admin, stop, error } = await load(body)
  if (error) return error
  // Bias the search towards stops already pinned on this van.
  const { data: others } = await admin.from('van_schedule').select('*').eq('van_id', body.van_id)
  const pinned = (others ?? []).filter((s: any) => s.latitude != null && s.longitude != null)
  const near = pinned.length ? { lat: pinned.reduce((a: number, s: any) => a + s.latitude, 0) / pinned.length, lng: pinned.reduce((a: number, s: any) => a + s.longitude, 0) / pinned.length } : null
  const candidates = await suggestStopPosition(stop.location_name, stop.notes ?? '', near)
  return NextResponse.json({ candidates })
}

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const { admin, stop, error } = await load(body)
  if (error) return error
  const update = body.clear
    ? { latitude: null, longitude: null, coords_confirmed_at: null }
    : { latitude: Number(body.latitude), longitude: Number(body.longitude), coords_confirmed_at: new Date().toISOString() }
  if (!body.clear && !validLatLng(update.latitude, update.longitude)) return NextResponse.json({ error: 'That is not a valid map position' }, { status: 400 })
  const { error: upErr } = await admin.from('van_schedule').update(update).eq('id', stop.id)
  if (upErr) return NextResponse.json(NEEDS_UPDATE, { status: 409 })
  return NextResponse.json({ ok: true, stop: { ...stop, ...update } })
}
