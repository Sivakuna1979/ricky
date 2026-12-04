// @ts-nocheck
// The next seven days as the order screen shows them: which are closed, and
// for every scheduled stop whether it can take an order. Built on the server
// from UK time so a phone with the wrong clock (or a page left open over
// midnight) cannot offer a day that has gone.
import { addDays, dowOfDate } from '@/lib/tracking/londonTime'
import { closureOn, publicClosure, shortDate } from '@/lib/closures/closures'
import { stopOrderState, ORDER_WINDOW_DAYS } from './stopAvailability'

export function buildOrderingDays(input: {
  van: any
  schedule: any[]
  closures: any[]
  london: { date: string; minutes: number }
  // van_schedule.id → what has really happened at that stop today (only while today's route is running)
  liveByScheduleId?: Record<string, string> | null
}) {
  const { van, schedule, closures, london, liveByScheduleId } = input
  const accepts = van?.accepts_online_orders !== false && van?.is_active !== false
  return Array.from({ length: ORDER_WINDOW_DAYS }, (_, i) => {
    const date = addDays(london.date, i)
    const dow = dowOfDate(date)
    const c = closureOn(closures, date)
    const stops: Record<string, any> = {}
    for (const s of (schedule ?? []).filter((r: any) => r.day_of_week === dow)) {
      stops[s.id] = stopOrderState({
        accepts, closed: !!c, date, today: london.date, nowMinutes: london.minutes,
        arrive: s.arrival_time, depart: s.departure_time,
        liveStatus: i === 0 ? (liveByScheduleId?.[s.id] as any) ?? null : null,
      })
    }
    const short = shortDate(date)                       // "Sat 5 Dec"
    return {
      offset: i, date, dow,
      label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : short.split(' ')[0],
      dateLabel: short.split(' ').slice(1).join(' '),
      closure: c ? publicClosure(c, date, london.date) : null,
      stops,
    }
  })
}

/** van_schedule.id → 'completed' | 'current' | 'next' | 'upcoming' | 'cancelled' for a running route. */
export function liveStatusBySchedule(session: any): Record<string, string> | null {
  if (!session || session.status !== 'active') return null
  const out: Record<string, string> = {}
  const ordered = [...(session.stops ?? [])].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0))
  let nextGiven = false
  for (const s of ordered) {
    if (!s.van_schedule_id) continue
    out[s.van_schedule_id] = s.status === 'skipped' ? 'cancelled' : s.status === 'departed' ? 'completed' : s.status === 'arrived' ? 'current' : (nextGiven ? 'upcoming' : (nextGiven = true, 'next'))
  }
  return out
}
