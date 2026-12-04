// @ts-nocheck
// Closures & holidays for one van.
//   GET  /api/closures?van_id=…   → every closure for the van, with any orders still booked on those dates
//   POST /api/closures            → close a date or a range, published immediately
// Only the van's owner, its staff, or a platform admin may read or change them.
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { authorizeVan } from '@/lib/tracking/authorizeVan'
import { londonNow } from '@/lib/tracking/londonTime'
import { CLOSURE_REASONS, rangesOverlap, rangeText, validateClosureInput } from '@/lib/closures/closures'
import { loadClosures, closuresReady, openOrdersInRange } from '@/lib/closures/store'

export const dynamic = 'force-dynamic'

const NEEDS_UPDATE = { error: 'Closures need a small database update before they can be saved.', needs_database_update: true }

export async function GET(req: NextRequest) {
  const vanId = req.nextUrl.searchParams.get('van_id') ?? ''
  if (!vanId) return NextResponse.json({ error: 'van_id required' }, { status: 400 })
  const auth = await authorizeVan(vanId)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const admin = await createAdminClient()
  const today = londonNow().date
  const ready = await closuresReady(admin)
  const closures = ready ? await loadClosures(admin, vanId) : []
  // For closures that are not over yet: orders already booked on those dates.
  // They are never cancelled by a closure — the owner deals with each one.
  const withOrders = await Promise.all(closures.map(async (c: any) => ({
    ...c,
    openOrders: c.end_date >= today ? await openOrdersInRange(admin, vanId, c.start_date < today ? today : c.start_date, c.end_date) : [],
  })))
  return NextResponse.json({ ready, today, reasons: CLOSURE_REASONS, closures: withOrders })
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  if (!body?.van_id) return NextResponse.json({ error: 'van_id required' }, { status: 400 })
  const auth = await authorizeVan(body.van_id)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const today = londonNow().date
  const checked = validateClosureInput(body, today)
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })

  const admin = await createAdminClient()
  if (!(await closuresReady(admin))) return NextResponse.json(NEEDS_UPDATE, { status: 409 })
  const { data: van } = await admin.from('vans').select('id, business_id').eq('id', body.van_id).maybeSingle()
  if (!van) return NextResponse.json({ error: 'Van not found' }, { status: 404 })

  const clash = (await loadClosures(admin, van.id)).find((c: any) => rangesOverlap(c, checked.value))
  if (clash) return NextResponse.json({ error: `The van is already closed ${clash.start_date === clash.end_date ? 'on' : 'from'} ${rangeText(clash.start_date, clash.end_date)}. Edit that closure instead.`, clash_id: clash.id }, { status: 409 })

  const { data: created, error } = await admin.from('van_closures')
    .insert({ ...checked.value, van_id: van.id, business_id: van.business_id, created_by: auth.userId })
    .select().single()
  if (error) return NextResponse.json({ error: 'Could not save the closure. Please try again.' }, { status: 500 })

  const openOrders = await openOrdersInRange(admin, van.id, created.start_date < today ? today : created.start_date, created.end_date)
  return NextResponse.json({ ok: true, closure: { ...created, openOrders } }, { status: 201 })
}
