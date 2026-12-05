// @ts-nocheck
// 🔔 Stop alerts — a customer asks to hear when the van is on its way to,
// and arrives at, one stop.
//   GET                      → which channels work: { push, sms }
//   GET ?ids=a,b             → which of these alerts are still on
//   POST { schedule_id, endpoint }  phone notification (after /api/push/subscribe)
//   POST { schedule_id, phone }     text message (UK mobile)
//   DELETE ?id=<alert id>    → turn an alert off (the id is the customer's own handle)
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { pushConfigured } from '@/lib/push/send'
import { sendAutomationSms } from '@/lib/notify/channels'
import { normalizePhone } from '@/lib/phone'
import { rateLimitResponse } from '@/lib/rateLimit'
import { smsConfigured } from '@/lib/stopAlerts/notify'

export const dynamic = 'force-dynamic'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const UK_MOBILE = /^\+447\d{9}$/
const NOT_READY = 'Stop alerts are being switched on — please try again later.'

export async function GET(req: NextRequest) {
  const ids = (new URL(req.url).searchParams.get('ids') ?? '').split(',').filter(i => UUID_RE.test(i)).slice(0, 50)
  if (!ids.length) return NextResponse.json({ push: pushConfigured(), sms: smsConfigured() })
  const admin = await createAdminClient()
  const { data } = await admin.from('stop_alerts').select('id, schedule_id').in('id', ids).is('cancelled_at', null)
  return NextResponse.json({ active: data ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(req: NextRequest) {
  const limited = rateLimitResponse('stop-alerts', req, 12, 10 * 60_000); if (limited) return limited
  const body = await req.json().catch(() => ({}))
  if (!UUID_RE.test(body?.schedule_id ?? '')) return NextResponse.json({ error: 'Stop not found' }, { status: 404 })
  const admin = await createAdminClient()
  const { data: stop } = await admin.from('van_schedule').select('id, van_id, location_name, day_of_week').eq('id', body.schedule_id).maybeSingle()
  if (!stop) return NextResponse.json({ error: 'Stop not found' }, { status: 404 })
  const { data: van } = await admin.from('vans').select('id, name, business_id, is_active').eq('id', stop.van_id).maybeSingle()
  if (!van || van.is_active === false) return NextResponse.json({ error: 'This van is not taking alerts right now.' }, { status: 409 })
  const { data: biz } = await admin.from('businesses').select('name').eq('id', van.business_id).maybeSingle()
  const vanName = biz?.name || van.name

  let row: any = { schedule_id: stop.id, van_id: van.id }
  let channel = ''
  if (body.endpoint) {
    if (!pushConfigured()) return NextResponse.json({ error: NOT_READY }, { status: 503 })
    const { data: sub } = await admin.from('push_subscriptions').select('id').eq('endpoint', String(body.endpoint)).is('disabled_at', null).maybeSingle()
    if (!sub) return NextResponse.json({ error: 'Please allow notifications first, then try again.' }, { status: 400 })
    row.push_subscription_id = sub.id; channel = 'push'
  } else if (body.phone) {
    if (!smsConfigured()) return NextResponse.json({ error: 'Text alerts are not available yet.' }, { status: 503 })
    const phone = normalizePhone(String(body.phone).replace(/[\s()-]/g, ''))
    if (!phone || !UK_MOBILE.test(phone)) return NextResponse.json({ error: 'Please enter a UK mobile number, e.g. 07700 900123.' }, { status: 400 })
    row.phone = phone; channel = 'sms'
  } else {
    return NextResponse.json({ error: 'Choose a notification or a text message.' }, { status: 400 })
  }

  // Already on? Hand back the same alert.
  let q = admin.from('stop_alerts').select('id').eq('schedule_id', stop.id).is('cancelled_at', null)
  q = row.phone ? q.eq('phone', row.phone) : q.eq('push_subscription_id', row.push_subscription_id)
  const { data: existing, error: readErr } = await q.maybeSingle()
  if (readErr) return NextResponse.json({ error: NOT_READY }, { status: 503 }) // table not created yet
  if (existing) return NextResponse.json({ id: existing.id, channel, already: true })

  const { data: created, error } = await admin.from('stop_alerts').insert(row).select('id').single()
  if (error || !created) return NextResponse.json({ error: NOT_READY }, { status: 503 })

  if (channel === 'sms') {
    await sendAutomationSms(row.phone, `FoodTaxi: you'll get a text when ${vanName} is on its way to ${stop.location_name} and when it arrives. To stop these texts: https://www.thefoodtaxi.com/alerts/${created.id}`).catch(() => {})
  }
  return NextResponse.json({ id: created.id, channel })
}

export async function DELETE(req: NextRequest) {
  const id = new URL(req.url).searchParams.get('id') ?? ''
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'Alert not found' }, { status: 404 })
  const admin = await createAdminClient()
  await admin.from('stop_alerts').update({ cancelled_at: new Date().toISOString() }).eq('id', id).is('cancelled_at', null)
  return NextResponse.json({ ok: true })
}
