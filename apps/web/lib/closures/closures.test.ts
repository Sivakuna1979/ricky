import { describe, it, expect } from 'vitest'
import { closureOn, rangesOverlap, reasonLabel, splitOnReopen, publicClosure, validateClosureInput, isIsoDate, longDate } from '@/lib/closures/closures'
import { stopOrderState, ORDER_WINDOW_DAYS } from '@/lib/ordering/stopAvailability'
import { buildOrderingDays, liveStatusBySchedule } from '@/lib/ordering/orderingDays'

const sat = { id: 'c1', van_id: 'van45', start_date: '2026-12-05', end_date: '2026-12-05', reason: 'staff_unavailable', reason_text: null, show_reason: false, announcement: null }
const hols = { id: 'c2', van_id: 'van45', start_date: '2026-12-24', end_date: '2026-12-28', reason: 'holiday', reason_text: null, show_reason: true, announcement: 'Merry Christmas! Back on the 29th.' }

describe('closures — which dates are closed', () => {
  it('a one-day closure closes that day only', () => {
    expect(closureOn([sat], '2026-12-05')?.id).toBe('c1')
    expect(closureOn([sat], '2026-12-04')).toBeNull()
    expect(closureOn([sat], '2026-12-06')).toBeNull()
  })
  it('normal service resumes the same weekday a week later — the schedule is untouched', () => {
    expect(closureOn([sat], '2026-12-12')).toBeNull()
  })
  it('a range closes every day in it, ends included', () => {
    for (const d of ['2026-12-24', '2026-12-26', '2026-12-28']) expect(closureOn([hols], d)?.id).toBe('c2')
    expect(closureOn([hols], '2026-12-23')).toBeNull()
    expect(closureOn([hols], '2026-12-29')).toBeNull()
  })
  it('one van closing does not close another — closures are looked up per van', () => {
    const byVan: Record<string, any[]> = { van45: [sat], van7: [] }
    expect(closureOn(byVan.van45, '2026-12-05')).not.toBeNull()
    expect(closureOn(byVan.van7, '2026-12-05')).toBeNull()
  })
  it('no closures, or no table yet, means open', () => {
    expect(closureOn([], '2026-12-05')).toBeNull()
    expect(closureOn(null, '2026-12-05')).toBeNull()
  })
  it('spots overlapping ranges', () => {
    expect(rangesOverlap(hols, { start_date: '2026-12-28', end_date: '2026-12-30' })).toBe(true)
    expect(rangesOverlap(hols, { start_date: '2026-12-29', end_date: '2026-12-30' })).toBe(false)
  })
})

describe('closures — reopening a date', () => {
  it('reopening a one-day closure leaves nothing closed', () => {
    expect(splitOnReopen(sat, '2026-12-05')).toEqual([])
  })
  it('reopening the first or last day trims the range', () => {
    expect(splitOnReopen(hols, '2026-12-24')).toEqual([{ start_date: '2026-12-25', end_date: '2026-12-28' }])
    expect(splitOnReopen(hols, '2026-12-28')).toEqual([{ start_date: '2026-12-24', end_date: '2026-12-27' }])
  })
  it('reopening a day in the middle leaves the days either side closed', () => {
    expect(splitOnReopen(hols, '2026-12-26')).toEqual([{ start_date: '2026-12-24', end_date: '2026-12-25' }, { start_date: '2026-12-27', end_date: '2026-12-28' }])
  })
  it('a date outside the closure changes nothing', () => {
    expect(splitOnReopen(hols, '2026-12-30')).toEqual([{ start_date: '2026-12-24', end_date: '2026-12-28' }])
  })
})

describe('closures — what customers are shown', () => {
  it('the standard announcement says "tomorrow" the day before', () => {
    const p = publicClosure(sat, '2026-12-05', '2026-12-04')
    expect(p.title).toBe('CLOSED — SATURDAY 5 DECEMBER')
    expect(p.message).toBe('We will not be operating tomorrow. We apologise for any inconvenience and look forward to seeing you on our next scheduled visit.')
  })
  it('…and "today" on the day (an urgent same-day closure)', () => {
    expect(publicClosure(sat, '2026-12-05', '2026-12-05').message).toMatch(/^We will not be operating today\./)
  })
  it('…and the date when it is further off', () => {
    expect(publicClosure(sat, '2026-12-05', '2026-12-01').message).toMatch(/operating on Saturday 5 December\./)
  })
  it('the private reason is not sent unless the owner chose to show it', () => {
    expect(publicClosure(sat, '2026-12-05', '2026-12-04').reason).toBeNull()
    expect(JSON.stringify(publicClosure(sat, '2026-12-05', '2026-12-04'))).not.toMatch(/staff/i)
    expect(publicClosure(hols, '2026-12-25', '2026-12-04').reason).toBe('Holiday')
  })
  it('the owner\'s own announcement replaces the standard one', () => {
    expect(publicClosure(hols, '2026-12-25', '2026-12-04').message).toBe('Merry Christmas! Back on the 29th.')
  })
  it('a custom reason wins over the standard label', () => {
    expect(reasonLabel({ reason: 'other', reason_text: 'Village fete' })).toBe('Village fete')
    expect(reasonLabel({ reason: 'vehicle_maintenance' })).toBe('Vehicle maintenance')
    expect(reasonLabel({ reason: 'made-up' })).toBe('Other')
  })
})

describe('closures — checking what the owner entered', () => {
  const today = '2026-12-04'
  it('accepts tomorrow, and today (same-day closure)', () => {
    expect(validateClosureInput({ start_date: '2026-12-05' }, today).ok).toBe(true)
    expect(validateClosureInput({ start_date: today }, today).ok).toBe(true)
  })
  it('a single date becomes a one-day range', () => {
    const r: any = validateClosureInput({ start_date: '2026-12-05' }, today)
    expect(r.value).toMatchObject({ start_date: '2026-12-05', end_date: '2026-12-05', reason: 'other', show_reason: false })
  })
  it('refuses dates that have passed, backwards ranges, nonsense and over a year', () => {
    expect(validateClosureInput({ start_date: '2026-12-01' }, today).ok).toBe(false)
    expect(validateClosureInput({ start_date: '2026-12-10', end_date: '2026-12-08' }, today).ok).toBe(false)
    expect(validateClosureInput({ start_date: 'tomorrow' }, today).ok).toBe(false)
    expect(validateClosureInput({ start_date: '2026-02-30' }, today).ok).toBe(false)
    expect(validateClosureInput({ start_date: '2026-12-05', end_date: '2028-01-01' }, today).ok).toBe(false)
  })
  it('an unknown reason becomes "other"; long text is cut, not rejected', () => {
    const r: any = validateClosureInput({ start_date: '2026-12-05', reason: '<script>', announcement: 'x'.repeat(900), reason_text: 'y'.repeat(200) }, today)
    expect(r.value.reason).toBe('other')
    expect(r.value.announcement.length).toBe(500)
    expect(r.value.reason_text.length).toBe(80)
  })
  it('recognises real calendar dates only', () => {
    expect(isIsoDate('2026-12-05')).toBe(true)
    expect(isIsoDate('2026-13-01')).toBe(false)
    expect(isIsoDate(null)).toBe(false)
    expect(longDate('2026-12-05')).toBe('Saturday 5 December')
  })
})

describe('ordering — can this stop take an order?', () => {
  const base = { accepts: true, closed: false, date: '2026-12-04', today: '2026-12-04', nowMinutes: 17 * 60, arrive: '17:30', depart: '18:55' }
  it('an upcoming stop today can', () => {
    expect(stopOrderState(base)).toMatchObject({ can: true, label: 'Order' })
  })
  it('a closed date cannot, whatever the stop', () => {
    expect(stopOrderState({ ...base, date: '2026-12-05', closed: true })).toMatchObject({ can: false, block: 'closed_day', label: 'Closed' })
  })
  it('the van\'s own "not accepting online orders" switch is respected', () => {
    expect(stopOrderState({ ...base, accepts: false })).toMatchObject({ can: false, block: 'ordering_off', label: 'Ordering Closed' })
  })
  it('a stop whose collection time has passed cannot', () => {
    expect(stopOrderState({ ...base, nowMinutes: 18 * 60 + 55 })).toMatchObject({ can: false, block: 'stop_passed', label: 'Ordering Closed' })
    expect(stopOrderState({ ...base, nowMinutes: 18 * 60 + 54 }).can).toBe(true)
  })
  it('the same stop tomorrow can, at any time today', () => {
    expect(stopOrderState({ ...base, date: '2026-12-05', nowMinutes: 23 * 60 }).can).toBe(true)
  })
  it('a past date cannot', () => {
    expect(stopOrderState({ ...base, date: '2026-12-03' })).toMatchObject({ can: false, block: 'date_passed' })
  })
  it('only the existing 7-day window is offered — beyond it says when ordering opens', () => {
    expect(ORDER_WINDOW_DAYS).toBe(7)
    expect(stopOrderState({ ...base, date: '2026-12-10' }).can).toBe(true)
    const far = stopOrderState({ ...base, date: '2026-12-11' })
    expect(far).toMatchObject({ can: false, block: 'not_open_yet' })
    expect(far.message).toMatch(/opens on Saturday 5 December/)
  })
  it('a stop the driver cancelled today cannot', () => {
    expect(stopOrderState({ ...base, liveStatus: 'cancelled' })).toMatchObject({ can: false, block: 'stop_cancelled', label: 'Cancelled' })
  })
  it('a stop the van has already left today cannot', () => {
    expect(stopOrderState({ ...base, liveStatus: 'completed' })).toMatchObject({ can: false, block: 'stop_passed' })
  })
  it('a van running late: a stop it has not reached yet can still take orders', () => {
    expect(stopOrderState({ ...base, nowMinutes: 19 * 60 + 30, liveStatus: 'next' }).can).toBe(true)
    expect(stopOrderState({ ...base, nowMinutes: 19 * 60 + 30, liveStatus: 'current' }).can).toBe(true)
  })
  it('live status from today is never applied to another day', () => {
    // callers pass liveStatus only for today; a closed/cancelled state for a future date comes from `closed`
    expect(stopOrderState({ ...base, date: '2026-12-05', liveStatus: null }).can).toBe(true)
  })
})

describe('ordering — the seven days, with two stops that share a name', () => {
  const schedule = [
    { id: 'fri-1', day_of_week: 4, location_name: 'Streetfield Road', arrival_time: '16:45', departure_time: '16:50' },
    { id: 'fri-2', day_of_week: 4, location_name: 'Streetfield Road', arrival_time: '17:00', departure_time: '17:15' },
    { id: 'sat-1', day_of_week: 5, location_name: 'Streetfield Road', arrival_time: '16:45', departure_time: '17:00' },
  ]
  const van = { accepts_online_orders: true, is_active: true }
  const london = { date: '2026-12-04', minutes: 16 * 60 + 55 } // Friday 16:55

  it('each stop is judged by its own id, not its name', () => {
    const days = buildOrderingDays({ van, schedule, closures: [], london })
    expect(days[0].stops['fri-1'].can).toBe(false)   // 16:45–16:50 has gone
    expect(days[0].stops['fri-2'].can).toBe(true)    // 17:00–17:15 has not
  })
  it('closing Saturday disables Saturday only, and says so', () => {
    const days = buildOrderingDays({ van, schedule, closures: [sat], london })
    expect(days[1]).toMatchObject({ date: '2026-12-05', label: 'Tomorrow' })
    expect(days[1].closure?.title).toBe('CLOSED — SATURDAY 5 DECEMBER')
    expect(days[1].stops['sat-1']).toMatchObject({ can: false, block: 'closed_day' })
    expect(days[0].closure).toBeNull()
    expect(days[0].stops['fri-2'].can).toBe(true)
  })
  it('removing the closure makes Saturday orderable again', () => {
    expect(buildOrderingDays({ van, schedule, closures: [], london })[1].stops['sat-1'].can).toBe(true)
  })
  it('a cancelled stop today is blocked while its namesake is not', () => {
    const live = liveStatusBySchedule({ status: 'active', stops: [
      { van_schedule_id: 'fri-1', sequence: 0, status: 'departed' },
      { van_schedule_id: 'fri-2', sequence: 1, status: 'skipped' },
    ] })
    expect(live).toEqual({ 'fri-1': 'completed', 'fri-2': 'cancelled' })
    const days = buildOrderingDays({ van, schedule, closures: [], london, liveByScheduleId: live })
    expect(days[0].stops['fri-2']).toMatchObject({ can: false, block: 'stop_cancelled' })
  })
  it('a route that is not running gives no live statuses', () => {
    expect(liveStatusBySchedule(null)).toBeNull()
    expect(liveStatusBySchedule({ status: 'completed', stops: [] })).toBeNull()
  })
})
