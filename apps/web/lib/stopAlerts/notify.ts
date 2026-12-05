// @ts-nocheck
// Stop alerts: tell customers who asked (🔔 on a stop) when the van is
//   • on its way  — it has just left the stop before theirs
//   • here        — it has arrived at their stop
//   • not coming  — the stop was skipped today
// by phone notification (web push) and/or text message (Twilio SMS).
//
// Called after a route stop changes status (GPS or the driver's tap). Always
// best effort: an alert failing must never stop the route moving on.
import { sendPushToSubscription, pushConfigured } from '@/lib/push/send'
import { sendAutomationSms } from '@/lib/notify/channels'

const SITE = 'https://www.thefoodtaxi.com'
export const smsConfigured = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER)
const hm = (t: any) => (t ? String(t).slice(0, 5) : '')

export type AlertEvent = 'next' | 'arrived' | 'skipped'

export function alertText(event: AlertEvent, v: { vanName: string; stopName: string; arrive?: string; depart?: string }) {
  if (event === 'next') return { title: `🚐 ${v.vanName} is on the way!`, body: `Next stop: ${v.stopName}${v.arrive ? ` — due about ${hm(v.arrive)}` : ''}. Order ahead so it's ready.` }
  if (event === 'arrived') return { title: `📍 ${v.vanName} is here!`, body: `Now at ${v.stopName}${v.depart ? ` until ${hm(v.depart)}` : ''}. Come and get it!` }
  return { title: `😔 ${v.vanName} can't stop today`, body: `Sorry — no stop at ${v.stopName} today. See the van page for the other stops.` }
}

/** Which stop's subscribers hear about this change, and what. */
export function alertTarget(stops: any[], changed: { id: string; status: string }): { stop: any; event: AlertEvent } | null {
  const me = stops.find(s => s.id === changed.id); if (!me) return null
  if (changed.status === 'arrived') return { stop: me, event: 'arrived' }
  if (changed.status === 'skipped') return { stop: me, event: 'skipped' }
  if (changed.status === 'departed') {
    // The next stop still to visit. If the van is already there (GPS saw both
    // at once), the "here" alert covers it — no "on the way" as well.
    const next = stops.filter(s => s.sequence > me.sequence && s.status !== 'skipped' && s.status !== 'departed').sort((a, b) => a.sequence - b.sequence)[0]
    return next && next.status === 'pending' ? { stop: next, event: 'next' } : null
  }
  return null
}

export async function notifyStopStatus(admin: any, stopId: string, status: string) {
  try {
    const { data: me } = await admin.from('route_session_stops').select('id, route_session_id').eq('id', stopId).maybeSingle()
    if (!me) return
    const { data: session } = await admin.from('route_sessions').select('id, van_id, service_date').eq('id', me.route_session_id).maybeSingle()
    if (!session) return
    const { data: stops } = await admin.from('route_session_stops')
      .select('id, van_schedule_id, sequence, status, location_name, scheduled_arrival, scheduled_departure')
      .eq('route_session_id', session.id)
    const target = alertTarget(stops ?? [], { id: stopId, status })
    if (!target?.stop?.van_schedule_id) return

    const { data: alerts, error } = await admin.from('stop_alerts')
      .select('id, phone, push_subscription_id').eq('schedule_id', target.stop.van_schedule_id).is('cancelled_at', null)
    if (error || !alerts?.length) return

    const { data: van } = await admin.from('vans').select('id, name, business_id').eq('id', session.van_id).maybeSingle()
    const { data: biz } = van ? await admin.from('businesses').select('name, slug').eq('id', van.business_id).maybeSingle() : { data: null }
    const vanName = biz?.name || van?.name || 'The van'
    const text = alertText(target.event, { vanName, stopName: target.stop.location_name, arrive: target.stop.scheduled_arrival, depart: target.stop.scheduled_departure })
    const pageUrl = biz?.slug ? `/van/${biz.slug}${target.event === 'skipped' ? '#track' : `?stop=${target.stop.van_schedule_id}`}` : '/'
    const key = `${target.event}:${session.service_date}`

    const usePush = pushConfigured(), useSms = smsConfigured()
    for (const a of alerts) {
      // Claim first: the same alert is never sent twice for one day.
      const { error: claimErr } = await admin.from('stop_alert_sends').insert({ alert_id: a.id, trigger_key: key })
      if (claimErr) continue
      if (a.push_subscription_id && usePush) {
        const { data: sub } = await admin.from('push_subscriptions').select('id, endpoint, p256dh, auth_key').eq('id', a.push_subscription_id).is('disabled_at', null).maybeSingle()
        if (sub) await sendPushToSubscription(admin, sub, { ...text, url: pageUrl, tag: `stop-${target.stop.van_schedule_id}` }, `stop_alert:${a.id}:${key}`).catch(() => {})
      }
      if (a.phone && useSms) {
        await sendAutomationSms(a.phone, `${text.title} ${text.body} ${SITE}${pageUrl}\nStop alerts: ${SITE}/alerts/${a.id}`).catch(() => {})
      }
    }
  } catch { /* never block the route */ }
}
