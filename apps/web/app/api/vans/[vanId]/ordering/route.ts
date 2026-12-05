// @ts-nocheck
// One-tap "Busy — pause online orders" for a van.
//   GET  → { paused, resumeAt }
//   POST { paused: true, minutes?: 15|30|60 }  pause (no minutes = until turned back on)
//   POST { paused: false }                     take orders again
import { NextRequest, NextResponse } from 'next/server'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { isSuperAdmin } from '@/lib/isSuperAdmin'
import { orderingPause, resumeIfExpired, RESUME_KEY, PAUSE_CHOICES } from '@/lib/ordering/pause'

export const dynamic = 'force-dynamic'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function authorise(vanId: string) {
  if (!UUID_RE.test(vanId ?? '')) return { error: NextResponse.json({ error: 'Van not found' }, { status: 404 }) }
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: NextResponse.json({ error: 'Please sign in.' }, { status: 401 }) }
  if (!(await isSuperAdmin(supabase, user))) {
    const { data: myVans } = await supabase.rpc('my_van_ids')
    const ids = (myVans ?? []).map((v: any) => (typeof v === 'string' ? v : v.my_van_ids ?? v.id))
    if (!ids.includes(vanId)) return { error: NextResponse.json({ error: 'You do not have permission to change this van.' }, { status: 403 }) }
  }
  const admin = await createAdminClient()
  const { data: van } = await admin.from('vans').select('id, name, accepts_online_orders, is_active, brand').eq('id', vanId).maybeSingle()
  if (!van) return { error: NextResponse.json({ error: 'Van not found' }, { status: 404 }) }
  return { admin, van }
}

export async function GET(_req: NextRequest, { params }: { params: { vanId: string } }) {
  const a = await authorise(params.vanId); if (a.error) return a.error
  await resumeIfExpired(a.admin, a.van)
  const s = orderingPause(a.van)
  return NextResponse.json({ paused: s.paused, resumeAt: s.resumeAt }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest, { params }: { params: { vanId: string } }) {
  const a = await authorise(params.vanId); if (a.error) return a.error
  const body = await req.json().catch(() => ({}))
  const pause = body?.paused === true
  const minutes = body?.minutes == null ? null : Number(body.minutes)
  if (pause && minutes != null && !PAUSE_CHOICES.includes(minutes as any)) {
    return NextResponse.json({ error: 'Choose 15, 30 or 60 minutes, or until you turn it back on.' }, { status: 400 })
  }
  const brand = { ...(a.van.brand ?? {}) }
  delete brand[RESUME_KEY]
  const resumeAt = pause && minutes ? new Date(Date.now() + minutes * 60000).toISOString() : null
  if (resumeAt) brand[RESUME_KEY] = resumeAt
  const { error } = await a.admin.from('vans').update({ accepts_online_orders: !pause, brand }).eq('id', a.van.id)
  if (error) return NextResponse.json({ error: 'Could not change ordering — please try again.' }, { status: 500 })
  return NextResponse.json({ paused: pause, resumeAt })
}
