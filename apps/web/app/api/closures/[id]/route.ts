// @ts-nocheck
// One closure.
//   PATCH  { start_date?, end_date?, reason?, reason_text?, show_reason?, announcement? } → edit it
//   PATCH  { action: 'reopen_date', date }  → open one day inside it again (the other days stay closed)
//   DELETE → remove it: the van is open on those dates again
// The weekly schedule is never touched by any of these.
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { authorizeVan } from '@/lib/tracking/authorizeVan'
import { londonNow } from '@/lib/tracking/londonTime'
import { isIsoDate, rangesOverlap, rangeText, splitOnReopen, validateClosureInput } from '@/lib/closures/closures'
import { loadClosures } from '@/lib/closures/store'

export const dynamic = 'force-dynamic'

// Find the closure first, then check the caller may act for ITS van — the id
// in the address is never enough by itself.
async function load(id: string) {
  const admin = await createAdminClient()
  let closure: any = null
  try { const { data } = await admin.from('van_closures').select('*').eq('id', id).maybeSingle(); closure = data ?? null } catch {}
  if (!closure) return { error: NextResponse.json({ error: 'Closure not found' }, { status: 404 }) }
  const auth = await authorizeVan(closure.van_id)
  if (!auth.ok) return { error: NextResponse.json({ error: auth.error }, { status: auth.status }) }
  return { admin, closure, auth }
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const { admin, closure, error } = await load(params.id)
  if (error) return error
  const body = await req.json().catch(() => ({}))
  const today = londonNow().date

  if (body.action === 'reopen_date') {
    if (!isIsoDate(body.date) || body.date < closure.start_date || body.date > closure.end_date) return NextResponse.json({ error: 'That date is not part of this closure.' }, { status: 400 })
    const keep = splitOnReopen(closure, body.date)
    if (keep.length === 0) {
      await admin.from('van_closures').delete().eq('id', closure.id)
    } else {
      await admin.from('van_closures').update({ ...keep[0], updated_at: new Date().toISOString() }).eq('id', closure.id)
      if (keep[1]) {
        const { id: _id, created_at: _c, updated_at: _u, ...rest } = closure
        await admin.from('van_closures').insert({ ...rest, ...keep[1] })
      }
    }
    return NextResponse.json({ ok: true })
  }

  const checked = validateClosureInput({ ...closure, ...body }, today)
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })
  const clash = (await loadClosures(admin, closure.van_id)).find((c: any) => c.id !== closure.id && rangesOverlap(c, checked.value))
  if (clash) return NextResponse.json({ error: `That overlaps another closure (${rangeText(clash.start_date, clash.end_date)}).` }, { status: 409 })
  const { data: updated, error: upErr } = await admin.from('van_closures').update({ ...checked.value, updated_at: new Date().toISOString() }).eq('id', closure.id).select().single()
  if (upErr) return NextResponse.json({ error: 'Could not save the change. Please try again.' }, { status: 500 })
  return NextResponse.json({ ok: true, closure: updated })
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const { admin, closure, error } = await load(params.id)
  if (error) return error
  await admin.from('van_closures').delete().eq('id', closure.id)
  return NextResponse.json({ ok: true })
}
