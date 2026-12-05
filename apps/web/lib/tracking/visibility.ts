// What the public is allowed to see of a van's position, and what to call it.
//
// Three rules, all of which the old map broke:
//  1. A position is only "LIVE" while it is genuinely fresh. The old map
//     labelled a 13-hour-old position LIVE.
//  2. An old position is not shown at all. "Last known position" is only for
//     a short gap (a tunnel, a dropped signal) — after that the pin goes,
//     because the last place a parked van reported is where it is kept.
//  3. Outside the hours the van is working, nothing is shown even if a
//     tracker is still sending — so leaving the tracking app on overnight
//     never publishes the owner's home.
import { hmToMinutes } from './londonTime'

export const LIVE_MAX_AGE_MS = 60 * 1000            // fresher than this = LIVE
export const LAST_KNOWN_MAX_AGE_MS = 15 * 60 * 1000 // older than this = not shown
export const WINDOW_BEFORE_MIN = 90                 // tracking opens this long before the first stop
export const WINDOW_AFTER_MIN = 45                  // and closes this long after the last

export type Visibility = 'scheduled' | 'always' | 'hidden'
export type TrackingState = 'live' | 'last_known' | 'off'
export type OffReason = 'hidden' | 'outside_hours' | 'no_service_today' | 'no_signal' | 'stale' | 'future_date' | 'paused'

export type TrackingDecision =
  | { state: 'live' | 'last_known'; lat: number; lng: number; heading: number | null; speed: number | null; accuracy: number | null; updatedAt: string; ageSeconds: number }
  | { state: 'off'; reason: OffReason }

type Stop = { arrive: string | null; depart: string | null }

// Is the van inside its working hours right now?
//  - 'always': yes.  - 'hidden': never.
//  - 'scheduled' (default): from 90 min before today's first stop to 45 min
//    after the last; or whenever the driver has started today's route by hand.
//    A van with no weekly schedule at all can't have "hours", so it is
//    visible whenever its driver chooses to share.
export function withinOperatingWindow(opts: {
  visibility: Visibility
  nowMinutes: number
  todayStops: Stop[]
  hasAnySchedule: boolean
  routeStartedToday: boolean
}): { open: boolean; reason?: OffReason } {
  if (opts.visibility === 'hidden') return { open: false, reason: 'hidden' }
  if (opts.visibility === 'always') return { open: true }
  if (opts.routeStartedToday) return { open: true }
  if (!opts.hasAnySchedule) return { open: true }
  const times = opts.todayStops.flatMap(s => [hmToMinutes(s.arrive), hmToMinutes(s.depart)]).filter((v): v is number => v != null)
  if (!times.length) return { open: false, reason: 'no_service_today' }
  const from = Math.min(...times) - WINDOW_BEFORE_MIN
  const to = Math.max(...times) + WINDOW_AFTER_MIN
  return opts.nowMinutes >= from && opts.nowMinutes <= to ? { open: true } : { open: false, reason: 'outside_hours' }
}

export function decideTracking(opts: {
  latest: { latitude: number; longitude: number; heading?: number | null; speed?: number | null; accuracy?: number | null; recorded_at: string } | null
  now: number
  window: { open: boolean; reason?: OffReason }
  paused?: boolean
}): TrackingDecision {
  if (!opts.window.open) return { state: 'off', reason: opts.window.reason ?? 'outside_hours' }
  if (opts.paused) return { state: 'off', reason: 'paused' }
  if (!opts.latest) return { state: 'off', reason: 'no_signal' }
  const age = opts.now - new Date(opts.latest.recorded_at).getTime()
  if (!Number.isFinite(age) || age > LAST_KNOWN_MAX_AGE_MS) return { state: 'off', reason: 'stale' }
  return {
    state: age <= LIVE_MAX_AGE_MS ? 'live' : 'last_known',
    lat: opts.latest.latitude,
    lng: opts.latest.longitude,
    heading: opts.latest.heading ?? null,
    speed: opts.latest.speed ?? null,
    accuracy: opts.latest.accuracy ?? null,
    updatedAt: opts.latest.recorded_at,
    ageSeconds: Math.max(0, Math.round(age / 1000)),
  }
}

/**
 * The owner pressed GO LIVE on their phone (and hasn't pressed STOP): show the
 * van where the phone is, whatever the timetable or a closure says. Only
 * positions sent from a signed-in phone count (they carry driver_id); a fitted
 * tracker box (no driver) still follows the timetable, so where the van is
 * parked overnight is never published. "Never show" (hidden) always wins.
 */
export function ownerIsLive(van: { tracking_status?: string | null; tracking_visibility?: string | null } | null, latest: { driver_id?: string | null } | null): boolean {
  return !!van && van.tracking_status === 'live' && (van.tracking_visibility ?? 'scheduled') !== 'hidden' && !!latest?.driver_id
}
