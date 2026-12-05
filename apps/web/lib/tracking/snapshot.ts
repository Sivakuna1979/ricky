// @ts-nocheck
// Everything the public tracking map needs for one van on one day, with the
// privacy rules already applied — the browser is never sent a position it is
// not meant to show.
import { getSessionForDate } from '@/lib/routes/sessions'
import { londonNow, dowOfDate, addDays, DAY_NAMES } from './londonTime'
import { decideTracking, withinOperatingWindow, ownerIsLive } from './visibility'
import { stopsFromSchedule, stopsFromSession, routeProgress, applyEta, withScheduleClock } from './stops'
import { routeThrough, driveSeconds } from './routing'
import { closureOn, publicClosure } from '@/lib/closures/closures'
import { loadClosures } from '@/lib/closures/store'
import { stopOrderState } from '@/lib/ordering/stopAvailability'

import { acceptsOnline } from '@/lib/ordering/pause'
export async function buildTrackingSnapshot(admin: any, slug: string, opts: { date?: string | null; lite?: boolean; now?: Date } = {}) {
  const nowDate = opts.now ?? new Date()
  const london = londonNow(nowDate)

  const { data: business } = await admin.from('businesses').select('id, name, slug, status').eq('slug', slug).maybeSingle()
  if (!business) return null
  // `select('*')` on purpose: the tracking columns (tracking_visibility, stop
  // coordinates, delays) arrive with a database update the owner runs. Until
  // then they are simply absent and everything below falls back safely.
  const { data: vans } = await admin.from('vans').select('*').eq('business_id', business.id).order('created_at')
  const van = (vans ?? [])[0]
  if (!van) return { business: { name: business.name, slug: business.slug }, van: null }

  const { data: scheduleAll } = await admin.from('van_schedule').select('*').eq('van_id', van.id)
  const schedule = scheduleAll ?? []
  const serviceDays = [...new Set(schedule.map((s: any) => s.day_of_week))].sort()

  // Which day is being looked at. Anything unparseable or in the past is today.
  const requested = /^\d{4}-\d{2}-\d{2}$/.test(opts.date ?? '') ? (opts.date as string) : london.date
  const date = requested < london.date || requested > addDays(london.date, 13) ? london.date : requested
  const isToday = date === london.date
  const dow = dowOfDate(date)
  const dayRows = schedule.filter((s: any) => s.day_of_week === dow)

  // A date the owner has closed: the round is not running, whatever the
  // weekly schedule says. The schedule itself is untouched.
  const closures = await loadClosures(admin, van.id)
  const closure = closureOn(closures, date)

  const session = isToday ? await getSessionForDate(admin, van.id, date).catch(() => null) : null
  const sessionRunning = !closure && !!session && session.status === 'active'
  const paused = sessionRunning && !!session.paused_at

  let stops = sessionRunning && session.stops?.length ? stopsFromSession(session.stops, schedule) : stopsFromSchedule(dayRows)
  // Closed: show the planned stops as not happening — no "upcoming", no times to wait for.
  if (closure) stops = stops.map(s => ({ ...s, status: 'cancelled' as const }))

  // Position — today only, and only inside working hours.
  let tracking: any = { state: 'off', reason: 'future_date' }
  // GO LIVE on the owner's phone: the van shows where the phone is, even
  // outside the timetable or on a closed day (e.g. trading at a market).
  const { data: newestFix } = isToday
    ? await admin.from('live_locations').select('latitude, longitude, heading, speed, accuracy, recorded_at, driver_id')
        .eq('van_id', van.id).order('recorded_at', { ascending: false }).limit(1).maybeSingle()
    : { data: null }
  if (isToday && ownerIsLive(van, newestFix)) tracking = decideTracking({ latest: newestFix, now: nowDate.getTime(), window: { open: true }, paused })
  else if (closure) tracking = { state: 'off', reason: 'closed' }
  else if (isToday) {
    const window = withinOperatingWindow({
      visibility: (van.tracking_visibility ?? 'scheduled'),
      nowMinutes: london.minutes,
      todayStops: dayRows.map((r: any) => ({ arrive: r.arrival_time, depart: r.departure_time })),
      hasAnySchedule: schedule.length > 0,
      routeStartedToday: sessionRunning,
    })
    const latest = window.open ? (newestFix ?? null) : null
    tracking = decideTracking({ latest, now: nowDate.getTime(), window, paused })
  }

  // Estimated arrival at the next stop, from the van's real position.
  const current = stops.find(s => s.status === 'current')
  const next = stops.find(s => s.status === 'next')
  let toNext: number | null = null, currentToNext: number | null = null
  if (isToday && sessionRunning && next?.lat != null) {
    if (current?.lat != null) currentToNext = await driveSeconds({ lat: current.lat, lng: current.lng! }, { lat: next.lat, lng: next.lng! }, false)
    else if (tracking.state === 'live') toNext = await driveSeconds({ lat: tracking.lat, lng: tracking.lng }, { lat: next.lat, lng: next.lng! })
  }
  stops = applyEta(stops, { nowMinutes: london.minutes, driveSecondsToNext: toNext, driveSecondsCurrentToNext: currentToNext })

  // No route running today: say where the timetable puts the van right now.
  if (isToday && !sessionRunning && !closure) stops = withScheduleClock(stops, london.minutes)

  // Can each stop take an order? The same rule checkout applies on the server.
  const accepts = acceptsOnline(van)
  stops = stops.map(s => ({
    ...s,
    order: s.scheduleId
      ? stopOrderState({ accepts, closed: !!closure, date, today: london.date, nowMinutes: london.minutes, arrive: s.arrive, depart: s.depart, liveStatus: isToday && sessionRunning ? s.status : null })
      : null,
  }))

  // Road line through the stops that are still happening.
  let route = undefined
  if (!opts.lite) {
    const pts = stops.filter(s => s.status !== 'cancelled' && s.lat != null).map(s => ({ lat: s.lat!, lng: s.lng! }))
    route = pts.length >= 2 ? await routeThrough(pts) : null
  }

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(london.date, i)
    const w = dowOfDate(d)
    return { date: d, dow: w, label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : DAY_NAMES[w].slice(0, 3), dayName: DAY_NAMES[w], hasService: serviceDays.includes(w), closed: serviceDays.includes(w) && !!closureOn(closures, d) }
  })

  return {
    business: { name: business.name, slug: business.slug },
    van: { id: van.id, name: van.name },
    date, dayName: DAY_NAMES[dow], isToday, now: nowDate.toISOString(), londonTime: london.hm,
    tracking,
    closure: closure ? publicClosure(closure, date, london.date) : null,
    // Every closure touching the next seven days, soonest first — for the notice at the top of the van page.
    closures: closures.filter((c: any) => c.end_date >= london.date && c.start_date <= addDays(london.date, 6))
      .map((c: any) => publicClosure(c, c.start_date < london.date ? london.date : c.start_date, london.date)),
    routeRunning: sessionRunning,
    paused,
    stops,
    progress: routeProgress(stops),
    pinnedStops: stops.filter(s => s.lat != null).length,
    route: route === undefined ? undefined : route ? { coordinates: route.coordinates } : null,
    etaNote: 'Estimated from driving time on the road network. It does not include live traffic.',
    days,
  }
}
