// @ts-nocheck
// "Busy — pause online orders" for one van.
//
// The switch is vans.accepts_online_orders (false = paused). A timed pause
// also stores when it ends in vans.brand.ordersResumeAt (ISO time). Once that
// time has passed the van counts as open again everywhere, even before
// anything writes accepts_online_orders back to true (resumeIfExpired does
// that the next time someone looks).
//
// Orders the owner types in themselves (WhatsApp import, the till) are not
// online orders and are never blocked by a pause.

export const RESUME_KEY = 'ordersResumeAt'
export const PAUSE_CHOICES = [15, 30, 60] as const // minutes; null = until turned back on

export type PauseState = { paused: boolean; resumeAt: string | null; expired?: boolean }

export function orderingPause(van: any, now: Date = new Date()): PauseState {
  if (!van || van.accepts_online_orders !== false) return { paused: false, resumeAt: null }
  const r = van.brand?.[RESUME_KEY] ?? null
  if (r && !isNaN(Date.parse(r)) && Date.parse(r) <= now.getTime()) return { paused: false, resumeAt: null, expired: true }
  return { paused: true, resumeAt: r && !isNaN(Date.parse(r)) ? r : null }
}

/** Can this van take an online order right now? (active and not paused) */
export function acceptsOnline(van: any, now: Date = new Date()): boolean {
  return !!van && van.is_active !== false && !orderingPause(van, now).paused
}

/** "18:45" in UK time */
export function resumeClock(resumeAt: string | null): string | null {
  if (!resumeAt) return null
  try { return new Date(resumeAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' }) } catch { return null }
}

/** What a customer sees when they try to order from a paused van. */
export function pausedMessage(state: PauseState): string {
  const at = resumeClock(state.resumeAt)
  return at
    ? `The van is very busy, so online orders are paused until ${at}. Please try again then, or order at the van.`
    : 'The van is very busy, so online orders are paused for now. Please try again later, or order at the van.'
}

/** A timed pause that has run out: switch ordering back on in the database. Best effort. */
export async function resumeIfExpired(admin: any, van: any) {
  if (!van?.id || !orderingPause(van).expired) return
  try {
    const brand = { ...(van.brand ?? {}) }; delete brand[RESUME_KEY]
    await admin.from('vans').update({ accepts_online_orders: true, brand }).eq('id', van.id).eq('accepts_online_orders', false)
  } catch {}
}
