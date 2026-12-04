import { describe, it, expect } from 'vitest'
import { londonNow, dowOfDate, addDays, hmToMinutes, minutesToHm } from '@/lib/tracking/londonTime'
import { decideTracking, withinOperatingWindow, LIVE_MAX_AGE_MS, LAST_KNOWN_MAX_AGE_MS } from '@/lib/tracking/visibility'
import { stopsFromSchedule, stopsFromSession, routeProgress, advanceByGps, applyEta, withScheduleClock } from '@/lib/tracking/stops'
import { parseFix } from '@/lib/tracking/ingestFormat'
import { trackingKeyFor, trackingKeyValid } from '@/lib/tracking/token'

describe('UK time', () => {
  it('uses the London calendar day and weekday, not UTC (BST, just after midnight)', () => {
    // 23:30 UTC on Friday 3 July is 00:30 on Saturday 4 July in London.
    expect(londonNow(new Date('2026-07-03T23:30:00Z'))).toEqual({ date: '2026-07-04', dow: 5, minutes: 30, hm: '00:30' })
  })
  it('is plain GMT in winter', () => {
    expect(londonNow(new Date('2026-12-04T16:30:00Z'))).toEqual({ date: '2026-12-04', dow: 4, minutes: 990, hm: '16:30' })
  })
  it('weekday numbering matches the schedule (0 = Monday … 6 = Sunday)', () => {
    expect(dowOfDate('2026-12-04')).toBe(4) // Friday
    expect(dowOfDate('2026-12-06')).toBe(6) // Sunday
    expect(dowOfDate(addDays('2026-12-06', 1))).toBe(0)
  })
  it('converts clock times both ways', () => {
    expect(hmToMinutes('16:30')).toBe(990)
    expect(hmToMinutes('nonsense')).toBeNull()
    expect(minutesToHm(990.4)).toBe('16:30')
  })
})

const NOW = new Date('2026-12-04T17:00:00Z').getTime()
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const fix = (ageMs: number) => ({ latitude: 51.07, longitude: -0.4, recorded_at: ago(ageMs) })
const fridayStops = [{ arrive: '16:30', depart: '16:45' }, { arrive: '20:15', depart: '20:30' }]
const open = { open: true }

describe('what the public may see of the van position', () => {
  it('a fresh position is LIVE', () => {
    const d = decideTracking({ latest: fix(8000), now: NOW, window: open })
    expect(d.state).toBe('live')
    expect((d as any).ageSeconds).toBe(8)
  })
  it('a position over a minute old is "last known", never LIVE', () => {
    expect(decideTracking({ latest: fix(LIVE_MAX_AGE_MS + 1000), now: NOW, window: open }).state).toBe('last_known')
  })
  it('an old position is not shown at all — this is what published the van at home 13 hours later', () => {
    const d = decideTracking({ latest: fix(13 * 3600 * 1000), now: NOW, window: open })
    expect(d).toEqual({ state: 'off', reason: 'stale' })
    expect(JSON.stringify(d)).not.toContain('51.07')
    expect(decideTracking({ latest: fix(LAST_KNOWN_MAX_AGE_MS + 1000), now: NOW, window: open }).state).toBe('off')
  })
  it('outside working hours nothing is returned even if the tracker is still sending', () => {
    const d = decideTracking({ latest: fix(5000), now: NOW, window: { open: false, reason: 'outside_hours' } })
    expect(d).toEqual({ state: 'off', reason: 'outside_hours' })
    expect(JSON.stringify(d)).not.toContain('51.07')
  })
  it('no position yet, or service paused, shows nothing', () => {
    expect(decideTracking({ latest: null, now: NOW, window: open })).toEqual({ state: 'off', reason: 'no_signal' })
    expect(decideTracking({ latest: fix(5000), now: NOW, window: open, paused: true })).toEqual({ state: 'off', reason: 'paused' })
  })
})

describe('working hours', () => {
  const base = { visibility: 'scheduled' as const, todayStops: fridayStops, hasAnySchedule: true, routeStartedToday: false }
  it('opens 90 minutes before the first stop and closes 45 minutes after the last', () => {
    expect(withinOperatingWindow({ ...base, nowMinutes: hmToMinutes('14:59')! }).open).toBe(false)
    expect(withinOperatingWindow({ ...base, nowMinutes: hmToMinutes('15:00')! }).open).toBe(true)
    expect(withinOperatingWindow({ ...base, nowMinutes: hmToMinutes('21:15')! }).open).toBe(true)
    expect(withinOperatingWindow({ ...base, nowMinutes: hmToMinutes('21:16')! })).toEqual({ open: false, reason: 'outside_hours' })
  })
  it('02:46 at home is outside hours', () => {
    expect(withinOperatingWindow({ ...base, nowMinutes: hmToMinutes('02:46')! }).open).toBe(false)
  })
  it('a day with no stops (Sunday) is closed, unless the driver starts a route by hand', () => {
    expect(withinOperatingWindow({ ...base, todayStops: [], nowMinutes: 720 })).toEqual({ open: false, reason: 'no_service_today' })
    expect(withinOperatingWindow({ ...base, todayStops: [], nowMinutes: 720, routeStartedToday: true }).open).toBe(true)
  })
  it('the owner can hide the van completely or show it at all hours', () => {
    expect(withinOperatingWindow({ ...base, visibility: 'hidden', nowMinutes: 1000 })).toEqual({ open: false, reason: 'hidden' })
    expect(withinOperatingWindow({ ...base, visibility: 'always', nowMinutes: 180 }).open).toBe(true)
  })
  it('a van with no weekly schedule is visible whenever its driver shares', () => {
    expect(withinOperatingWindow({ ...base, todayStops: [], hasAnySchedule: false, nowMinutes: 180 }).open).toBe(true)
  })
})

// Friday as on the live site: nine entries, two villages, one street visited twice.
const friday = [
  ['a', "Lyon's Close", '16:30', '16:45', 'Slinfold'], ['b', 'Streetfield Road', '16:45', '16:50', 'Slinfold'],
  ['c', 'Greenfield Road', '16:50', '17:00', 'Slinfold'], ['d', 'Streetfield Road', '17:00', '17:15', 'Slinfold'],
  ['e', 'Queen Elizabeth Road', '17:30', '18:55', 'Rudgwick'], ['f', 'Cape Copse', '18:55', '19:15', 'Rudgwick'],
  ['g', 'Gaskyns Close', '19:15', '19:45', 'Rudgwick'], ['h', 'Kilnfield Road', '19:45', '20:15', 'Rudgwick'],
  ['i', 'Co-op Food', '20:15', '20:30', 'Rudgwick'],
].map(([id, location_name, arrival_time, departure_time, notes], i) => ({ id, location_name, arrival_time, departure_time, notes, sort_order: 0, latitude: 51.07 + i * 0.003, longitude: -0.40 - i * 0.003 }))

describe('today\'s stops', () => {
  it('Friday shows all nine entries, numbered in time order', () => {
    const stops = stopsFromSchedule([...friday].reverse())
    expect(stops).toHaveLength(9)
    expect(stops.map(s => s.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(stops.map(s => s.name)[0]).toBe("Lyon's Close")
    expect(stops[8].name).toBe('Co-op Food')
  })
  it('an eight-stop day shows exactly eight', () => {
    expect(stopsFromSchedule(friday.slice(0, 8))).toHaveLength(8)
  })
  it('the same street at two times is two separate stops', () => {
    const stops = stopsFromSchedule(friday)
    const twice = stops.filter(s => s.name === 'Streetfield Road')
    expect(twice.map(s => s.n)).toEqual([2, 4])
    expect(twice.map(s => s.arrive)).toEqual(['16:45', '17:00'])
  })
  it('a planned day claims nothing: no stop is completed or current from the clock alone', () => {
    expect(new Set(stopsFromSchedule(friday).map(s => s.status))).toEqual(new Set(['upcoming']))
  })
  it('a stop with no confirmed map position has no coordinates (none are made up)', () => {
    const stops = stopsFromSchedule([{ ...friday[0], latitude: null, longitude: null }])
    expect(stops[0].lat).toBeNull()
    expect(stops[0].lng).toBeNull()
  })
})

const session = (statuses: string[]) => friday.map((r, i) => ({ id: `s${i}`, van_schedule_id: r.id, sequence: i, location_name: r.location_name, scheduled_arrival: r.arrival_time, scheduled_departure: r.departure_time, status: statuses[i] ?? 'pending' }))

describe('route progress from the driver\'s route', () => {
  it('"Stop 3 of 9": two completed, third current, fourth next, rest upcoming', () => {
    const stops = stopsFromSession(session(['departed', 'departed', 'arrived']), friday)
    expect(stops.map(s => s.status)).toEqual(['completed', 'completed', 'current', 'next', 'upcoming', 'upcoming', 'upcoming', 'upcoming', 'upcoming'])
    expect(routeProgress(stops)).toMatchObject({ total: 9, completed: 2, currentN: 3, nextN: 4, remaining: 6, finished: false })
  })
  it('the next stop changes after a stop is completed', () => {
    const before = stopsFromSession(session(['departed', 'arrived']), friday)
    const after = stopsFromSession(session(['departed', 'departed']), friday)
    expect(routeProgress(before).nextN).toBe(3)
    expect(routeProgress(after)).toMatchObject({ currentN: null, nextN: 3, completed: 2 })
  })
  it('a cancelled stop stays in the list as CANCELLED and is never the next destination', () => {
    const stops = stopsFromSession(session(['departed', 'departed', 'skipped']), friday)
    expect(stops[2].status).toBe('cancelled')
    expect(stops).toHaveLength(9)
    expect(routeProgress(stops)).toMatchObject({ nextN: 4, cancelled: 1, remaining: 6 })
  })
  it('cancelling the rest of the route leaves nothing to go to', () => {
    const stops = stopsFromSession(session(['departed', 'departed', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped']), friday)
    expect(routeProgress(stops)).toMatchObject({ nextN: null, remaining: 0, finished: true })
  })
  it('carries a delay the driver set', () => {
    const s = session(['departed']); (s[1] as any).delay_minutes = 15
    expect(stopsFromSession(s, friday)[1].delayMinutes).toBe(15)
  })
})

describe('automatic progress from GPS', () => {
  const at = (i: number, dLat = 0) => ({ latitude: friday[i].latitude + dLat, longitude: friday[i].longitude, accuracy: 10 })
  it('two fixes in a row at the next stop mark it arrived', () => {
    expect(advanceByGps(session([]), friday, at(0), at(0))).toEqual([{ id: 's0', status: 'arrived' }])
  })
  it('a single stray fix does nothing (GPS drift)', () => {
    expect(advanceByGps(session([]), friday, at(0), at(0, 0.01))).toEqual([])
  })
  it('poor-accuracy fixes are ignored', () => {
    expect(advanceByGps(session([]), friday, { ...at(0), accuracy: 120 }, at(0))).toEqual([])
  })
  it('driving away from the current stop marks it departed', () => {
    expect(advanceByGps(session(['arrived']), friday, at(0, 0.01), at(0, 0.009))).toEqual([{ id: 's0', status: 'departed' }])
  })
  it('arriving at the next stop also closes the one before', () => {
    expect(advanceByGps(session(['arrived']), friday, at(1), at(1))).toEqual([{ id: 's0', status: 'departed' }, { id: 's1', status: 'arrived' }])
  })
  it('driving past a LATER stop does not jump the route', () => {
    expect(advanceByGps(session([]), friday, at(5), at(5))).toEqual([])
  })
  it('never touches a stop the driver cancelled, and skips over it', () => {
    expect(advanceByGps(session(['departed', 'skipped']), friday, at(1), at(1))).toEqual([])
    expect(advanceByGps(session(['departed', 'skipped']), friday, at(2), at(2))).toEqual([{ id: 's2', status: 'arrived' }])
  })
  it('off-route driving changes nothing', () => {
    const lost = { latitude: 51.2, longitude: -0.1, accuracy: 10 }
    expect(advanceByGps(session(['departed']), friday, lost, lost)).toEqual([])
  })
  it('stops without a confirmed map position are never auto-marked', () => {
    const noCoords = friday.map(r => ({ ...r, latitude: null, longitude: null }))
    expect(advanceByGps(session([]), noCoords, at(0), at(0))).toEqual([])
  })
})

describe('estimated arrival', () => {
  const now = hmToMinutes('16:55')!
  it('comes from the drive time from the van\'s real position, not from the timetable', () => {
    const stops = applyEta(stopsFromSession(session(['departed', 'departed', 'departed']), friday), { nowMinutes: hmToMinutes('17:05')!, driveSecondsToNext: 8 * 60, driveSecondsCurrentToNext: null })
    const next = stops.find(s => s.status === 'next')!
    expect(next.n).toBe(4)
    expect(next.etaHm).toBe('17:13')          // 17:05 + 8 min, later than the 17:00 timetable
    expect(next.etaBasis).toBe('driving')
  })
  it('with no fresh position there is no estimate at all', () => {
    const stops = applyEta(stopsFromSession(session(['departed']), friday), { nowMinutes: now, driveSecondsToNext: null, driveSecondsCurrentToNext: null })
    expect(stops.every(s => s.etaHm == null)).toBe(true)
  })
  it('arriving early does not promise an early start', () => {
    const stops = applyEta(stopsFromSession(session(['departed', 'departed', 'departed', 'departed']), friday), { nowMinutes: hmToMinutes('17:10')!, driveSecondsToNext: 5 * 60, driveSecondsCurrentToNext: null })
    expect(stops.find(s => s.status === 'next')!.etaHm).toBe('17:30')
  })
  it('while parked at a stop, the estimate is scheduled departure plus the drive', () => {
    const stops = applyEta(stopsFromSession(session(['departed', 'departed', 'departed', 'departed', 'arrived']), friday), { nowMinutes: hmToMinutes('18:00')!, driveSecondsToNext: null, driveSecondsCurrentToNext: 4 * 60 })
    expect(stops.find(s => s.status === 'next')!.etaHm).toBe('18:59')   // leaves 18:55, 4 min drive
  })
  it('running late pushes later stops back by the same amount, labelled as schedule-based', () => {
    const stops = applyEta(stopsFromSession(session(['departed', 'departed', 'departed', 'departed']), friday), { nowMinutes: hmToMinutes('17:40')!, driveSecondsToNext: 10 * 60, driveSecondsCurrentToNext: null })
    expect(stops[4]).toMatchObject({ status: 'next', etaHm: '17:50', etaBasis: 'driving' })      // 20 min late
    expect(stops[5]).toMatchObject({ status: 'upcoming', etaHm: '19:15', etaBasis: 'schedule_plus_delay' })
  })
  it('a delay the driver set shows even without GPS', () => {
    const s = session(['departed']); (s[1] as any).delay_minutes = 10
    const stops = applyEta(stopsFromSession(s, friday), { nowMinutes: now, driveSecondsToNext: null, driveSecondsCurrentToNext: null })
    expect(stops[1]).toMatchObject({ etaHm: '16:55', etaBasis: 'schedule_plus_delay' })
  })
})

describe('reading what a tracking app sends', () => {
  const T = new Date('2026-12-04T17:00:00Z').getTime()
  it('Traccar Client (address with ?lat=…&lon=…, speed in knots)', () => {
    const r = parseFix({ id: 'van', lat: '51.0703', lon: '-0.4037', timestamp: String(T / 1000 - 5), speed: '10', bearing: '90', accuracy: '8' }, null, T) as any
    expect(r.ok).toBe(true)
    expect(r.fix).toMatchObject({ latitude: 51.0703, longitude: -0.4037, heading: 90, accuracy: 8 })
    expect(r.fix.speed).toBeCloseTo(5.14, 1)
    expect(r.fix.recordedAt).toBe(new Date(T - 5000).toISOString())
  })
  it('Traccar Client (JSON body)', () => {
    const r = parseFix({}, { device_id: 'x', location: { timestamp: new Date(T - 2000).toISOString(), coords: { latitude: 51.07, longitude: -0.4, speed: 6, heading: 180, accuracy: 5 } } }, T) as any
    expect(r.fix).toMatchObject({ latitude: 51.07, longitude: -0.4, speed: 6, heading: 180, accuracy: 5 })
  })
  it('OwnTracks (speed in km/h; non-location messages ignored)', () => {
    const r = parseFix({}, { _type: 'location', lat: 51.07, lon: -0.4, tst: T / 1000, acc: 12, vel: 36, cog: 270 }, T) as any
    expect(r.fix).toMatchObject({ latitude: 51.07, longitude: -0.4, accuracy: 12, heading: 270 })
    expect(r.fix.speed).toBeCloseTo(10, 5)
    expect(parseFix({}, { _type: 'status' }, T)).toEqual({ ok: false, reason: 'not_a_location_message' })
  })
  it('rejects junk rather than plotting it', () => {
    expect(parseFix({}, {}, T)).toEqual({ ok: false, reason: 'no_valid_position' })
    expect(parseFix({ lat: '0', lon: '0' }, null, T)).toEqual({ ok: false, reason: 'no_valid_position' })
    expect(parseFix({ lat: '95', lon: '0' }, null, T)).toEqual({ ok: false, reason: 'no_valid_position' })
    expect(parseFix({ lat: '51', lon: '-0.4', accuracy: '900' }, null, T)).toEqual({ ok: false, reason: 'too_inaccurate' })
    expect(parseFix({ lat: '51', lon: '-0.4', timestamp: String((T + 3600e3) / 1000) }, null, T)).toEqual({ ok: false, reason: 'timestamp_in_future' })
    expect(parseFix({ lat: '51', lon: '-0.4', timestamp: String((T - 2 * 86400e3) / 1000) }, null, T)).toEqual({ ok: false, reason: 'too_old' })
  })
})

describe('the van\'s private tracking address', () => {
  it('only the right key for that van is accepted', () => {
    const key = trackingKeyFor('van-1', 'secret')!
    expect(key).toHaveLength(24)
    expect(trackingKeyValid('van-1', key, 'secret')).toBe(true)
    expect(trackingKeyValid('van-2', key, 'secret')).toBe(false)
    expect(trackingKeyValid('van-1', key.slice(0, -1) + 'x', 'secret')).toBe(false)
    expect(trackingKeyValid('van-1', '', 'secret')).toBe(false)
    expect(trackingKeyValid('van-1', key, 'other-secret')).toBe(false)
  })
  it('the key does not contain the secret or the van id', () => {
    const key = trackingKeyFor('van-1', 'secret')!
    expect(key).not.toContain('secret')
    expect(key).not.toContain('van-1')
  })
})

describe('withScheduleClock — timetable hint when no route is running', () => {
  const day = [
    { arrive: '16:30', depart: '16:45', status: 'upcoming' },
    { arrive: '16:45', depart: '17:15', status: 'upcoming' },
    { arrive: '17:30', depart: '18:55', status: 'upcoming' },
    { arrive: '18:55', depart: '19:15', status: 'cancelled' },
  ]
  const at = (hm: string) => withScheduleClock(day, hmToMinutes(hm)!).map(s => s.sched)

  it('before the first stop everything is later', () => {
    expect(at('15:00')).toEqual(['later', 'later', 'later', undefined])
  })
  it('17:57 is the 17:30–18:55 stop, not the first one', () => {
    expect(at('17:57')).toEqual(['passed', 'passed', 'now', undefined])
  })
  it('a stop that ends as the next begins hands over on the minute', () => {
    expect(at('16:45')).toEqual(['passed', 'now', 'later', undefined])
  })
  it('in a gap between stops nothing is "now"', () => {
    expect(at('17:20')).toEqual(['passed', 'passed', 'later', undefined])
  })
  it('never changes a status — the clock alone does not complete a stop', () => {
    expect(withScheduleClock(day, hmToMinutes('23:00')!).map(s => s.status)).toEqual(['upcoming', 'upcoming', 'upcoming', 'cancelled'])
  })
})
