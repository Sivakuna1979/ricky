// @ts-nocheck
import { withCollections, collectionText } from '@/lib/ordering/collection'
import { NextRequest, NextResponse } from 'next/server'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { isSuperAdmin } from '@/lib/isSuperAdmin'

// GET /api/orders/[id] — public, no-login. Backs the customer's own order
// status page (/order/[id]); the id itself (an unguessable UUID) is the only
// credential, same trust model as the public receipt page. Deliberately
// excludes guest_phone/guest_email — those aren't needed there.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  // Not an order id at all (a mistyped or truncated link): plain "not found".
  if (!UUID_RE.test(params.id)) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  const admin = await createAdminClient()
  const { data: order, error } = await admin
    .from('orders')
    .select('id, order_number, status, pickup_location, pickup_time, checked_in_at, total, created_at, guest_name, van_id, order_items(name, quantity), vans(name, business_id)')
    .eq('id', params.id)
    .maybeSingle()
  // A real query error (e.g. a column from a migration that hasn't been run
  // yet) must never be reported as "not found" — that hides the actual
  // cause and makes a perfectly real order look like it doesn't exist.
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 })
  // The collection stop's date and scheduled time, read separately and
  // forgivingly so a missing column can never make a real order unreadable.
  let collection: any = null
  try {
    const { data: extra } = await admin.from('orders').select('id, service_date, pickup_stop_id').eq('id', params.id).maybeSingle()
    if (extra) collection = (await withCollections(admin, [extra]))[0]?.collection ?? null
  } catch {}
  return NextResponse.json({ ...order, collection, collection_text: collectionText(collection) })
}

// DELETE /api/orders/[id] — permanently removes an order (and its items,
// via ON DELETE CASCADE). Super-admin only, for wiping test/junk data
// before a real launch. Not exposed to ordinary business owners: real
// order history should be cancelled, never hard-deleted, so accounting/
// dispute records stay intact.
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!(await isSuperAdmin(supabase, user))) {
    return NextResponse.json({ error: 'Not authorized.' }, { status: 403 })
  }

  const admin = await createAdminClient()
  const { error } = await admin.from('orders').delete().eq('id', params.id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({ ok: true })
}
