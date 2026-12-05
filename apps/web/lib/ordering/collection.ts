// @ts-nocheck
// The collection details of an order, in the words the driver and the
// customer both need: which stop (by its schedule row, not just its name),
// which date, and the time the van is scheduled to be there.
import { shortDate } from '@/lib/closures/closures'

export type Collection = { date: string | null; dateText: string | null; village: string; arrive: string | null; depart: string | null }

export function collectionOf(order: any, stopById: Record<string, any>): Collection | null {
  const stop = order?.pickup_stop_id ? stopById[order.pickup_stop_id] : null
  const date = typeof order?.service_date === 'string' ? order.service_date.slice(0, 10) : null
  if (!stop && !date) return null
  return {
    date,
    dateText: date ? shortDate(date) : null,
    village: String(stop?.notes ?? '').trim(),
    arrive: stop?.arrival_time ?? null,
    depart: stop?.departure_time ?? null,
  }
}

/** "Fri 4 Dec · scheduled 17:30–18:55" (whatever of it is known). */
export function collectionText(c: Collection | null): string {
  if (!c) return ''
  return [c.dateText, c.arrive ? `scheduled ${c.arrive}${c.depart ? `–${c.depart}` : ''}` : null].filter(Boolean).join(' · ')
}

/** Adds `collection` to each order, from the schedule rows of the vans involved. Never throws. */
export async function withCollections(db: any, orders: any[]): Promise<any[]> {
  const ids = [...new Set((orders ?? []).map(o => o.pickup_stop_id).filter(Boolean))]
  let stopById: Record<string, any> = {}
  if (ids.length) {
    try {
      const { data } = await db.from('van_schedule').select('id, notes, arrival_time, departure_time').in('id', ids)
      stopById = Object.fromEntries((data ?? []).map((s: any) => [s.id, s]))
    } catch {}
  }
  return (orders ?? []).map(o => ({ ...o, collection: collectionOf(o, stopById) }))
}
