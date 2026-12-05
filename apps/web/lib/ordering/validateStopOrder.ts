// @ts-nocheck
// The server's own check, at checkout, that an order may be placed for this
// van, date and stop. The Order buttons use the same rule, but a page can be
// hours old by the time someone taps "Place Order" — this is the check that
// counts.
import { londonNow, dowOfDate, DAY_NAMES } from '@/lib/tracking/londonTime'
import { getSessionForDate } from '@/lib/routes/sessions'
import { closureOn, isIsoDate, longDate } from '@/lib/closures/closures'
import { loadClosures } from '@/lib/closures/store'
import { stopOrderState } from './stopAvailability'
import { liveStatusBySchedule } from './orderingDays'

export type StopOrderCheck =
  | { ok: true; stopId: string | null; serviceDate: string; stop: any | null }
  | { ok: false; error: string; code: string }

export async function validateStopOrder(admin: any, input: { vanId: string | null; van?: any; pickupStopId?: string | null; serviceDate?: string | null; now?: Date }): Promise<StopOrderCheck> {
  const london = londonNow(input.now ?? new Date())
  const date = isIsoDate(input.serviceDate) ? input.serviceDate : london.date
  if (!input.vanId) return { ok: true, stopId: null, serviceDate: date, stop: null }

  const closures = await loadClosures(admin, input.vanId)
  const closed = !!closureOn(closures, date)
  const accepts = input.van ? (input.van.accepts_online_orders !== false && input.van.is_active !== false) : true

  let stop: any = null
  if (input.pickupStopId) {
    // Never trust a stop id without checking it belongs to this van — and to
    // the day being ordered for. Two stops can share a name; the id is what
    // identifies the one the customer chose.
    const { data } = await admin.from('van_schedule')
      .select('id, van_id, day_of_week, location_name, arrival_time, departure_time')
      .eq('id', input.pickupStopId).eq('van_id', input.vanId).maybeSingle()
    stop = data ?? null
    if (!stop) return { ok: false, code: 'stop_gone', error: 'That stop is no longer on the schedule. Please choose another collection stop.' }
    if (stop.day_of_week !== dowOfDate(date)) return { ok: false, code: 'stop_wrong_day', error: `${stop.location_name} is not a ${DAY_NAMES[dowOfDate(date)]} stop. Please choose a stop for ${longDate(date)}.` }
  }

  let liveStatus: any = null
  if (stop && date === london.date) {
    const session = await getSessionForDate(admin, input.vanId, date).catch(() => null)
    liveStatus = liveStatusBySchedule(session)?.[stop.id] ?? null
  }
  const state = stopOrderState({
    accepts, closed, date, today: london.date, nowMinutes: london.minutes,
    // Without a chosen stop (collecting wherever the van is now) only the day-level rules apply.
    arrive: stop?.arrival_time ?? null, depart: stop?.departure_time ?? null, liveStatus,
  })
  if (!state.can) {
    const where = stop ? `${stop.location_name}: ` : ''
    return { ok: false, code: state.block!, error: `${state.block === 'closed_day' || state.block === 'ordering_off' ? '' : where}${state.message} Please choose another ${state.block === 'closed_day' ? 'day' : 'collection stop'}.` }
  }
  return { ok: true, stopId: stop?.id ?? null, serviceDate: date, stop }
}
