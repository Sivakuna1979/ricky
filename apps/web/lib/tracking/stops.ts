// Today's stops as the customer sees them: numbered, in order, each with one
// status. Built from the weekly schedule (the single source of truth for what
// is planned) plus, when the driver's route is running, what has actually
// happened at each stop.
import { hmToMinutes, minutesToHm } from './londonTime'
import { metresBetween, validLatLng } from './geo'

export type PublicStopStatus = 'completed' | 'current' | 'next' | 'upcoming' | 'cancelled'

export type PublicStop = {
  n: number
  key: string
  // The weekly-schedule row this stop comes from (van_schedule.id) — what an
  // order is placed against. Null for a one-off stop added on the day.
  scheduleId: string | null
  name: string
  village: string
  arrive: string | null
  depart: string | null
  lat: number | null
  lng: number | null
  status: PublicStopStatus
  delayMinutes: number
  // Filled in by the ETA step; never invented here.
  etaHm?: string | null
  etaBasis?: 'driving' | 'schedule_plus_delay' | null
}

const num = (v: any) => (v == null || v === '' ? null : Number(v))
const coord = (lat: any, lng: any) => {
  const a = num(lat), b = num(lng)
  return a != null && b != null && validLatLng(a, b) ? { lat: a, lng: b } : { lat: null, lng: null }
}

// Schedule rows for one weekday, in route order. Two rows with the same name
// at different times are two stops — the van really does go back.
export function orderSchedule(rows: any[]): any[] {
  return [...(rows ?? [])].sort((a, b) =>
    (hmToMinutes(a.arrival_time) ?? 0) - (hmToMinutes(b.arrival_time) ?? 0)
    || (a.sort_order ?? 0) - (b.sort_order ?? 0)
    || String(a.location_name).localeCompare(String(b.location_name)))
}

// A planned (not-yet-running) day: every stop is simply "upcoming". Nothing is
// marked completed or current from the clock alone — only real events do that.
export function stopsFromSchedule(rows: any[]): PublicStop[] {
  return orderSchedule(rows).map((r, i) => ({
    n: i + 1,
    key: String(r.id ?? i),
    scheduleId: r.id != null ? String(r.id) : null,
    name: String(r.location_name ?? ''),
    village: String(r.notes ?? '').trim(),
    arrive: r.arrival_time ?? null,
    depart: r.departure_time ?? null,
    ...coord(r.latitude, r.longitude),
    status: 'upcoming' as PublicStopStatus,
    delayMinutes: 0,
  }))
}

// A running route: statuses come from the driver's session stops.
// departed → completed, arrived → current, skipped → cancelled; of the stops
// still to come, the first after the last one visited is "next".
export function stopsFromSession(sessionStops: any[], scheduleRows: any[]): PublicStop[] {
  const byId = new Map((scheduleRows ?? []).map((r: any) => [r.id, r]))
  const ordered = [...(sessionStops ?? [])].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0))
  let lastVisited = -1
  ordered.forEach((s, i) => { if (s.status === 'arrived' || s.status === 'departed') lastVisited = i })
  let nextAssigned = false
  return ordered.map((s, i) => {
    const tpl: any = s.van_schedule_id ? byId.get(s.van_schedule_id) : null
    const own = coord(s.latitude, s.longitude)
    const c = own.lat != null ? own : coord(tpl?.latitude, tpl?.longitude)
    let status: PublicStopStatus
    if (s.status === 'skipped') status = 'cancelled'
    else if (s.status === 'departed') status = 'completed'
    else if (s.status === 'arrived') status = 'current'
    else if (!nextAssigned && i > lastVisited) { status = 'next'; nextAssigned = true }
    else status = 'upcoming'
    return {
      n: i + 1,
      key: String(s.id ?? i),
      scheduleId: s.van_schedule_id != null ? String(s.van_schedule_id) : null,
      name: String(s.location_name ?? ''),
      village: String(tpl?.notes ?? '').trim(),
      arrive: s.scheduled_arrival ?? null,
      depart: s.scheduled_departure ?? null,
      ...c,
      status,
      delayMinutes: Math.max(0, Number(s.delay_minutes ?? 0) || 0),
    }
  })
}

export function routeProgress(stops: PublicStop[]) {
  const active = stops.filter(s => s.status !== 'cancelled')
  const completed = active.filter(s => s.status === 'completed').length
  const current = stops.find(s => s.status === 'current') ?? null
  const next = stops.find(s => s.status === 'next') ?? null
  return {
    total: stops.length,
    cancelled: stops.length - active.length,
    completed,
    currentN: current?.n ?? null,
    nextN: next?.n ?? null,
    remaining: active.filter(s => s.status === 'next' || s.status === 'upcoming').length,
    finished: active.length > 0 && completed === active.length,
  }
}

// ── Automatic progress from GPS ──────────────────────────────────────────────
// Deliberately conservative: two fixes in a row must agree before anything
// changes (one stray GPS jump does nothing), statuses only ever move forward
// (pending → arrived → departed), and a stop the driver cancelled is never
// touched. The driver can always correct it by hand.
export const ARRIVE_RADIUS_M = 75
export const DEPART_RADIUS_M = 160
export const MAX_ACCURACY_M = 60

type Fix = { latitude: number; longitude: number; accuracy?: number | null }
export type StopChange = { id: string; status: 'arrived' | 'departed' }

export function advanceByGps(sessionStops: any[], scheduleRows: any[], latest: Fix, previous: Fix | null): StopChange[] {
  const good = (f: Fix | null) => !!f && validLatLng(f.latitude, f.longitude) && (f.accuracy == null || f.accuracy <= MAX_ACCURACY_M)
  if (!good(latest) || !good(previous)) return []
  const byId = new Map((scheduleRows ?? []).map((r: any) => [r.id, r]))
  const ordered = [...(sessionStops ?? [])].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0))
  const at = (s: any) => {
    const tpl: any = s.van_schedule_id ? byId.get(s.van_schedule_id) : null
    const own = coord(s.latitude, s.longitude)
    return own.lat != null ? own : coord(tpl?.latitude, tpl?.longitude)
  }
  const bothWithin = (c: { lat: number | null; lng: number | null }, r: number) =>
    c.lat != null && metresBetween(latest.latitude, latest.longitude, c.lat, c.lng!) <= r
      && metresBetween(previous!.latitude, previous!.longitude, c.lat, c.lng!) <= r
  const bothBeyond = (c: { lat: number | null; lng: number | null }, r: number) =>
    c.lat != null && metresBetween(latest.latitude, latest.longitude, c.lat, c.lng!) > r
      && metresBetween(previous!.latitude, previous!.longitude, c.lat, c.lng!) > r

  const changes: StopChange[] = []
  const current = ordered.find(s => s.status === 'arrived')
  let lastVisited = -1
  ordered.forEach((s, i) => { if (s.status === 'arrived' || s.status === 'departed') lastVisited = i })

  // Left the current stop?
  if (current && bothBeyond(at(current), DEPART_RADIUS_M)) changes.push({ id: current.id, status: 'departed' })

  // Reached the next stop still to come? (Only the very next one: a van
  // driving past stop 6 on its way to stop 4 must not jump the route.)
  const nextIdx = ordered.findIndex((s, i) => i > lastVisited && s.status === 'pending')
  const next = nextIdx >= 0 ? ordered[nextIdx] : null
  if (next && bothWithin(at(next), ARRIVE_RADIUS_M)) {
    if (current && !changes.some(c => c.id === current.id)) changes.push({ id: current.id, status: 'departed' })
    changes.push({ id: next.id, status: 'arrived' })
  }
  return changes
}

// ── Estimated arrival ────────────────────────────────────────────────────────
// Only ever from real inputs: the van's actual position and a road route. With
// no fresh position there is no estimate — the scheduled time is shown and
// labelled as such.
export function applyEta(stops: PublicStop[], opts: {
  nowMinutes: number
  // Driving seconds from the van's live position to the next stop; null when
  // there is no fresh position or the route service gave no answer.
  driveSecondsToNext: number | null
  // Driving seconds from the current stop to the next (van is parked at a stop).
  driveSecondsCurrentToNext: number | null
}): PublicStop[] {
  const out = stops.map(s => ({ ...s, etaHm: null as string | null, etaBasis: null as PublicStop['etaBasis'] }))
  const current = out.find(s => s.status === 'current')
  const next = out.find(s => s.status === 'next')
  let delay = 0

  if (next) {
    const sched = hmToMinutes(next.arrive)
    let eta: number | null = null
    if (current && opts.driveSecondsCurrentToNext != null) {
      // Parked at a stop: it leaves at the scheduled time (or now, if that has passed).
      const leave = Math.max(opts.nowMinutes, (hmToMinutes(current.depart) ?? opts.nowMinutes) + current.delayMinutes)
      eta = leave + opts.driveSecondsCurrentToNext / 60
    } else if (!current && opts.driveSecondsToNext != null) {
      eta = opts.nowMinutes + opts.driveSecondsToNext / 60
    }
    if (eta != null) {
      // Arriving early doesn't make the stop start early.
      const shown = sched != null ? Math.max(eta, sched + next.delayMinutes) : eta
      next.etaHm = minutesToHm(shown)
      next.etaBasis = 'driving'
      if (sched != null) delay = Math.max(0, Math.round(shown - sched))
    } else if (next.delayMinutes > 0 && sched != null) {
      next.etaHm = minutesToHm(sched + next.delayMinutes)
      next.etaBasis = 'schedule_plus_delay'
      delay = next.delayMinutes
    }
  }

  // Later stops: scheduled time, pushed back by how late the van is running
  // (or by a delay the driver set). Shown only when it is at least 5 minutes.
  for (const s of out) {
    if (s.status !== 'upcoming') continue
    const sched = hmToMinutes(s.arrive)
    const d = Math.max(delay, s.delayMinutes)
    if (sched != null && d >= 5) { s.etaHm = minutesToHm(sched + d); s.etaBasis = 'schedule_plus_delay' }
  }
  return out
}

// Where the timetable says the van should be at this minute — used only when
// no route is running, so there is no real progress to show. It never changes
// a stop's status (only real events do that); it adds a separate, clearly
// "scheduled" hint so the page does not call a 16:30 stop "first" at 18:00.
export function withScheduleClock<T extends { arrive: string | null; depart: string | null; status: string }>(stops: T[], nowMinutes: number): (T & { sched?: 'passed' | 'now' | 'later' })[] {
  return stops.map(s => {
    if (s.status === 'cancelled') return s
    const a = hmToMinutes(s.arrive), d = hmToMinutes(s.depart)
    if (a == null) return s
    const end = d != null && d > a ? d : a
    const sched = nowMinutes < a ? 'later' : nowMinutes < end ? 'now' : 'passed'
    return { ...s, sched }
  })
}
