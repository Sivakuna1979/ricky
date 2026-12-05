// @ts-nocheck
// Closures in the database. Every read here is forgiving: if the table has
// not been created yet (the owner has not run the database update) the van
// simply has no closures, and nothing else on the site is affected.
import type { Closure } from './closures'

const COLS = 'id, van_id, business_id, start_date, end_date, reason, reason_text, show_reason, announcement, created_at, updated_at'

/** All closures for one van, oldest first. Empty when there are none or the table is missing. */
export async function loadClosures(admin: any, vanId: string): Promise<Closure[]> {
  try {
    const { data, error } = await admin.from('van_closures').select(COLS).eq('van_id', vanId).order('start_date')
    if (error) return []
    return data ?? []
  } catch { return [] }
}

/** Closures for several vans at once: { vanId: Closure[] }. */
export async function loadClosuresForVans(admin: any, vanIds: string[]): Promise<Record<string, Closure[]>> {
  const out: Record<string, Closure[]> = {}
  if (!vanIds.length) return out
  try {
    const { data, error } = await admin.from('van_closures').select(COLS).in('van_id', vanIds).order('start_date')
    if (error) return out
    for (const c of data ?? []) (out[c.van_id] ??= []).push(c)
  } catch {}
  return out
}

/** True when the closures table exists (so the admin screen can say so plainly if it does not). */
export async function closuresReady(admin: any): Promise<boolean> {
  try { const { error } = await admin.from('van_closures').select('id').limit(1); return !error } catch { return false }
}

/**
 * Orders already placed for collection on these dates that are still open.
 * Closing a date never cancels them — the owner is shown this list instead.
 */
export async function openOrdersInRange(admin: any, vanId: string, start: string, end: string): Promise<any[]> {
  try {
    const { data, error } = await admin.from('orders')
      .select('id, order_number, service_date, guest_name, pickup_location, total, status')
      .eq('van_id', vanId).gte('service_date', start).lte('service_date', end)
      .order('service_date')
    if (error) return []
    return (data ?? []).filter((o: any) => !['cancelled', 'completed', 'collected', 'refunded'].includes(String(o.status)))
  } catch { return [] }
}
