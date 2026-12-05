// @ts-nocheck
// One place that accepts a GPS fix for a van, whichever way it arrived (the
// driver's browser or a background tracking app), and does what follows from
// it: store it, mark the van live, start today's route if it is time, and
// move the route on when the van has clearly reached or left a stop.
import { closureOn } from '@/lib/closures/closures'
import { loadClosures } from '@/lib/closures/store'
import { startRouteSession, getSessionForDate } from '@/lib/routes/sessions'
import { londonNow } from './londonTime'
import { withinOperatingWindow } from './visibility'
import { advanceByGps } from './stops'
import type { Fix } from './ingestFormat'

const MIN_INTERVAL_MS = 3000

import { notifyStopStatus } from '@/lib/stopAlerts/notify'
export async function recordPosition(admin: any, vanId: string, fix: Fix, driverId: string | null = null) {
  const { data: van } = await admin.from('vans').select('*').eq('id', vanId).maybeSingle()
  if (!van) return { ok: false, status: 404, reason: 'van_not_found' }

  const { data: recent } = await admin.from('live_locations')
    .select('latitude, longitude, accuracy, recorded_at').eq('van_id', vanId)
    .order('recorded_at', { ascending: false }).limit(1)
  const previous = recent?.[0] ?? null
  const t = new Date(fix.recordedAt).getTime()
  if (previous) {
    const pt = new Date(previous.recorded_at).getTime()
    // Out-of-order or burst uploads: keep the newest, drop the rest quietly.
    if (t <= pt) return { ok: true, stored: false, reason: 'older_than_latest' }
    if (t - pt < MIN_INTERVAL_MS) return { ok: true, stored: false, reason: 'too_soon' }
  }

  const { error } = await admin.from('live_locations').insert({
    van_id: vanId, driver_id: driverId,
    latitude: fix.latitude, longitude: fix.longitude,
    heading: fix.heading, speed: fix.speed, accuracy: fix.accuracy,
    recorded_at: fix.recordedAt,
  })
  if (error) return { ok: false, status: 500, reason: error.message }

  if (van.tracking_status !== 'live') await admin.from('vans').update({ tracking_status: 'live' }).eq('id', vanId)

  // Route progress is a bonus on top of the position — it must never make a
  // position fail to save.
  try {
    const london = londonNow(new Date(t))
    const { data: schedule } = await admin.from('van_schedule').select('*').eq('van_id', vanId)
    const dayRows = (schedule ?? []).filter((s: any) => s.day_of_week === london.dow)
    let session = await getSessionForDate(admin, vanId, london.date)

    // Start today's route automatically once the van is tracking inside its
    // working hours — but only when the stops have map positions, because
    // without them GPS cannot move the route on and the driver would have to.
    const pinned = dayRows.some((r: any) => r.latitude != null && r.longitude != null)
    // …and never on a date the owner has closed.
    const closedToday = !!closureOn(await loadClosures(admin, vanId), london.date)
    if (!session && pinned && !closedToday) {
      const window = withinOperatingWindow({
        visibility: 'scheduled', nowMinutes: london.minutes,
        todayStops: dayRows.map((r: any) => ({ arrive: r.arrival_time, depart: r.departure_time })),
        hasAnySchedule: true, routeStartedToday: false,
      })
      if (window.open) session = await startRouteSession(admin, van.business_id, vanId, london.date, driverId)
    }

    if (session?.status === 'active' && !session.paused_at && previous) {
      const changes = advanceByGps(session.stops ?? [], schedule ?? [], fix, previous)
      for (const c of changes) {
        const update: any = { status: c.status }
        if (c.status === 'arrived') update.actual_arrival_at = fix.recordedAt
        if (c.status === 'departed') update.actual_departure_at = fix.recordedAt
        await admin.from('route_session_stops').update(update).eq('id', c.id)
      }
      // After every change is saved, so alerts see the route as it now is.
      for (const c of changes) await notifyStopStatus(admin, c.id, c.status)
    }
  } catch (_e) { /* see above */ }

  return { ok: true, stored: true }
}
