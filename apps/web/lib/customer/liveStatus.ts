// @ts-nocheck
// J29/J30/J32 — derives a customer-safe live status from real schedule/
// session/tracking data only. Never fabricates an ETA, never claims
// "LIVE NOW" just because a schedule exists for today, and always keeps
// SCHEDULED (van_schedule template) separate from ACTUAL (route_session_stops
// arrival/departure) — mirroring the business-side CurrentStopBanner logic
// (components/routes/CurrentStopBanner.tsx) rather than inventing a second
// notion of "current stop".
import { getSessionForDate } from '@/lib/routes/sessions'

// A van only reporting tracking_status='live' from the driver's last GPS
// ping could have a dead/closed phone and never explicitly go offline
// (the /stop endpoint is the only other way tracking_status flips) — so a
// stale ping must not keep showing LIVE_NOW forever. Matches the
// homepage map's own staleness window (app/api/foodtaxi-businesses's
// LIVE_STALE_MS) so the "live" claim means the same thing everywhere.
const LIVE_STALE_MS = 5 * 60 * 1000

function currentAndNextStop(session: any) {
  const stops = session?.stops ?? []
  return {
    current: stops.find((s: any) => s.status === 'arrived') ?? null,
    next: stops.find((s: any) => s.status === 'pending') ?? null,
  }
}

// Public, customer-safe shape for "today's route" — every stop already
// visited, the current one, and what's left — never exposing internal
// session/stop ids or staff-only fields.
function publicRouteFromSession(session: any) {
  return (session?.stops ?? []).map((s: any) => ({
    location_name: s.location_name,
    scheduled_arrival: s.scheduled_arrival,
    visited: s.status === 'departed' || s.status === 'arrived',
    current: s.status === 'arrived',
  }))
}

export async function getVanLiveStatus(admin: any, van: { id: string; tracking_status?: string; accepts_online_orders?: boolean }) {
  const todayIso = new Date().toISOString().slice(0, 10)
  const dow = (new Date().getDay() + 6) % 7

  let tradingStatus: 'LIVE_NOW' | 'SCHEDULED_TODAY' | 'NOT_TRADING' = 'NOT_TRADING'
  let currentStop: any = null
  let nextStop: any = null
  let stopSource: 'actual' | 'scheduled' | 'none' = 'none'
  let routeStops: any[] = []

  if (van.tracking_status === 'live') {
    tradingStatus = 'LIVE_NOW'
    try {
      const { data: loc } = await admin.from('live_locations')
        .select('recorded_at').eq('van_id', van.id)
        .order('recorded_at', { ascending: false }).limit(1).maybeSingle()
      const recordedAt = loc?.recorded_at
      if (!recordedAt || Date.now() - new Date(recordedAt).getTime() > LIVE_STALE_MS) {
        tradingStatus = 'NOT_TRADING'
      }
    } catch { /* staleness check is an enhancement over the raw flag — never break on it */ }
  }

  try {
    const session = await getSessionForDate(admin, van.id, todayIso)
    if (session && session.status === 'active') {
      const { current, next } = currentAndNextStop(session)
      if (current) {
        currentStop = { location_name: current.location_name, scheduled_arrival: current.scheduled_arrival, actual_arrival_at: current.actual_arrival_at }
        tradingStatus = 'LIVE_NOW'
        stopSource = 'actual'
      }
      if (next) {
        nextStop = { location_name: next.location_name, scheduled_arrival: next.scheduled_arrival }
        stopSource = 'actual'
      }
      if (stopSource === 'actual') routeStops = publicRouteFromSession(session)
    }
  } catch { /* route sessions are optional infrastructure (G9) — never break the van page */ }

  // No active session — fall back to the plain schedule template, always
  // labelled as SCHEDULED, never ACTUAL.
  if (!currentStop && !nextStop) {
    try {
      const { data: scheduleStops } = await admin.from('van_schedule').select('location_name, arrival_time, departure_time').eq('van_id', van.id).eq('day_of_week', dow).order('arrival_time')
      if (scheduleStops?.length) {
        const nowHm = new Date().toTimeString().slice(0, 5)
        const upcoming = scheduleStops.find((s: any) => s.departure_time >= nowHm) ?? scheduleStops[0]
        nextStop = { location_name: upcoming.location_name, scheduled_arrival: upcoming.arrival_time }
        stopSource = 'scheduled'
        if (tradingStatus === 'NOT_TRADING') tradingStatus = 'SCHEDULED_TODAY'
        routeStops = scheduleStops.map((s: any) => ({ location_name: s.location_name, scheduled_arrival: s.arrival_time, visited: false, current: false }))
      }
    } catch { /* schedule read failing must never break the van page */ }
  }

  return {
    tradingStatus,
    orderingOpen: van.accepts_online_orders !== false,
    currentStop,
    nextStop,
    stopSource,
    routeStops,
  }
}
