// "Can a customer order for collection at this stop on this date?" — one rule,
// used to draw the Order buttons and again on the server at checkout, so a
// stale page can never place an order the button would have refused.
//
// It only uses things that already exist: the van's own "accepting online
// orders" switch, closures the owner has published, a stop the driver has
// cancelled or already left today, the timetable, and the 7-day window the
// ordering screen has always offered. No new cut-off times are invented here.
import { addDays, hmToMinutes } from '@/lib/tracking/londonTime'
import { longDate } from '@/lib/closures/closures'

/** Today plus the next six days — the window the order screen has always offered. */
export const ORDER_WINDOW_DAYS = 7

export type OrderBlock = 'ordering_off' | 'closed_day' | 'stop_cancelled' | 'stop_passed' | 'date_passed' | 'not_open_yet'
export type StopOrderState = { can: boolean; block: OrderBlock | null; label: string; message: string }

const OPEN: StopOrderState = { can: true, block: null, label: 'Order', message: '' }
const blocked = (block: OrderBlock, label: string, message: string): StopOrderState => ({ can: false, block, label, message })

export function stopOrderState(input: {
  accepts: boolean                 // the van's own "accepting online orders" switch (and the van being active)
  closed: boolean                  // the owner has closed this date
  date: string                     // collection date, YYYY-MM-DD
  today: string                    // today in the UK, YYYY-MM-DD
  nowMinutes: number               // minutes since midnight in the UK
  arrive?: string | null           // scheduled arrival, HH:MM
  depart?: string | null           // scheduled departure, HH:MM
  // Only when today's route is actually running: what has really happened at this stop.
  liveStatus?: 'completed' | 'current' | 'next' | 'upcoming' | 'cancelled' | null
}): StopOrderState {
  const { accepts, closed, date, today, nowMinutes, arrive, depart, liveStatus } = input
  if (date < today) return blocked('date_passed', 'Ordering Closed', 'That collection date has passed.')
  if (closed) return blocked('closed_day', 'Closed', `We are closed on ${longDate(date)}.`)
  if (!accepts) return blocked('ordering_off', 'Busy · paused', 'The van is very busy, so online orders are paused for now. You can still order at the van.')
  const lastDay = addDays(today, ORDER_WINDOW_DAYS - 1)
  if (date > lastDay) return blocked('not_open_yet', 'Not open yet', `Ordering for ${longDate(date)} opens on ${longDate(addDays(date, -(ORDER_WINDOW_DAYS - 1)))}.`)

  if (date === today) {
    if (liveStatus === 'cancelled') return blocked('stop_cancelled', 'Cancelled', 'This stop has been cancelled today.')
    if (liveStatus === 'completed') return blocked('stop_passed', 'Ordering Closed', 'The van has already left this stop today.')
    // The route is running and the van has not been here yet (or is here now):
    // the real collection time has not passed, even if it is running late.
    if (liveStatus === 'current' || liveStatus === 'next' || liveStatus === 'upcoming') return OPEN
    // No live route: go by the timetable.
    const end = hmToMinutes(depart ?? null) ?? hmToMinutes(arrive ?? null)
    if (end != null && nowMinutes >= end) return blocked('stop_passed', 'Ordering Closed', 'The collection time for this stop has passed.')
  }
  return OPEN
}
