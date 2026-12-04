// @ts-nocheck
// POST /api/routes/sessions/<id>/stops — add a one-off stop to today's route.
// Body: { location_name, scheduled_arrival?, scheduled_departure? }
import { NextRequest, NextResponse } from 'next/server'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { getStaffContext } from '@/lib/staffContext'
import { addTemporaryStop } from '@/lib/routes/sessions'
import { hmToMinutes } from '@/lib/tracking/londonTime'

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const ctx = await getStaffContext(supabase, user.id)
  if (!ctx) return NextResponse.json({ error: 'No business found for this account' }, { status: 404 })

  const admin = await createAdminClient()
  const { data: session } = await admin.from('route_sessions').select('id, business_id').eq('id', params.id).maybeSingle()
  if (!session || session.business_id !== ctx.businessId) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const body = await req.json().catch(() => ({}))
  const name = String(body.location_name ?? '').trim().slice(0, 120)
  if (!name) return NextResponse.json({ error: 'Give the stop a name' }, { status: 400 })
  const time = (v: any) => (hmToMinutes(v) != null ? String(v).slice(0, 5) : null)
  try {
    const stop = await addTemporaryStop(admin, params.id, { location_name: name, scheduled_arrival: time(body.scheduled_arrival), scheduled_departure: time(body.scheduled_departure) })
    return NextResponse.json(stop, { status: 201 })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? 'Could not add the stop' }, { status: 500 })
  }
}
