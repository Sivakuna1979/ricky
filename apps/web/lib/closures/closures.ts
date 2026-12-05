// Manual closures and holidays — the rules, with no database in them so they
// can be tested and shared by the server and the browser.
//
// A closure is a date range for ONE van. It never changes the weekly
// schedule: the van's Saturday round is simply not run on a closed Saturday.
import { addDays } from '@/lib/tracking/londonTime'

export const CLOSURE_REASONS: Record<string, string> = {
  holiday: 'Holiday',
  vehicle_maintenance: 'Vehicle maintenance',
  private_event: 'Private event',
  staff_unavailable: 'Staff unavailable',
  emergency: 'Emergency closure',
  other: 'Other',
}

export type Closure = {
  id: string
  van_id: string
  start_date: string
  end_date: string
  reason?: string | null
  reason_text?: string | null
  show_reason?: boolean | null
  announcement?: string | null
}

export const MAX_CLOSURE_DAYS = 366
export const MAX_ANNOUNCEMENT = 500
export const MAX_REASON_TEXT = 80

export function isIsoDate(s: any): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T12:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000)
}

/** The closure covering this date, if any. */
export function closureOn<T extends { start_date: string; end_date: string }>(closures: T[] | null | undefined, date: string): T | null {
  return (closures ?? []).find(c => c.start_date <= date && date <= c.end_date) ?? null
}

export function rangesOverlap(a: { start_date: string; end_date: string }, b: { start_date: string; end_date: string }): boolean {
  return a.start_date <= b.end_date && b.start_date <= a.end_date
}

/** What the owner chose to call it: their own words if given, else the standard label. */
export function reasonLabel(c: { reason?: string | null; reason_text?: string | null }): string {
  const own = String(c.reason_text ?? '').trim()
  return own || CLOSURE_REASONS[String(c.reason ?? '')] || CLOSURE_REASONS.other
}

/**
 * Reopen one date inside a closure. Returns the date ranges that stay closed:
 * none (a one-day closure is simply removed), one (an end was trimmed), or
 * two (a day was taken out of the middle).
 */
export function splitOnReopen(c: { start_date: string; end_date: string }, date: string): { start_date: string; end_date: string }[] {
  if (date < c.start_date || date > c.end_date) return [{ start_date: c.start_date, end_date: c.end_date }]
  const out: { start_date: string; end_date: string }[] = []
  if (date > c.start_date) out.push({ start_date: c.start_date, end_date: addDays(date, -1) })
  if (date < c.end_date) out.push({ start_date: addDays(date, 1), end_date: c.end_date })
  return out
}

const fmt = (date: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...opts }).format(new Date(`${date}T12:00:00Z`))
/** "Saturday 5 December" */
export const longDate = (date: string) => fmt(date, { weekday: 'long', day: 'numeric', month: 'long' })
/** "Sat 5 Dec" */
export const shortDate = (date: string) => fmt(date, { weekday: 'short', day: 'numeric', month: 'short' })

export function rangeText(start: string, end: string): string {
  return start === end ? longDate(start) : `${longDate(start)} to ${longDate(end)}`
}

function whenText(c: { start_date: string; end_date: string }, today: string): string {
  if (c.start_date !== c.end_date) return `from ${longDate(c.start_date)} to ${longDate(c.end_date)}`
  if (c.start_date === today) return 'today'
  if (c.start_date === addDays(today, 1)) return 'tomorrow'
  return `on ${longDate(c.start_date)}`
}

/**
 * The closure as customers see it. Carries the reason only when the owner
 * chose to show it — the private reason never leaves the server otherwise.
 */
export function publicClosure(c: Closure, date: string, today: string) {
  const custom = String(c.announcement ?? '').trim()
  return {
    id: c.id,
    date,
    start_date: c.start_date,
    end_date: c.end_date,
    title: `CLOSED — ${longDate(date).toUpperCase()}`,
    rangeTitle: `CLOSED — ${rangeText(c.start_date, c.end_date).toUpperCase()}`,
    message: custom || `We will not be operating ${whenText(c, today)}. We apologise for any inconvenience and look forward to seeing you on our next scheduled visit.`,
    reason: c.show_reason ? reasonLabel(c) : null,
  }
}

/** Checks what the owner typed. Same-day closures are allowed; past dates are not. */
export function validateClosureInput(body: any, today: string): { ok: true; value: Omit<Closure, 'id' | 'van_id'> } | { ok: false; error: string } {
  const start = body?.start_date
  const end = body?.end_date || start
  if (!isIsoDate(start) || !isIsoDate(end)) return { ok: false, error: 'Choose the date the van is closed.' }
  if (end < start) return { ok: false, error: 'The last closed day cannot be before the first.' }
  if (end < today) return { ok: false, error: 'Those dates have already passed.' }
  if (daysBetween(start, end) + 1 > MAX_CLOSURE_DAYS) return { ok: false, error: 'A closure can cover at most one year. Add a second one for longer.' }
  const reason = Object.prototype.hasOwnProperty.call(CLOSURE_REASONS, body?.reason) ? body.reason : 'other'
  const reason_text = String(body?.reason_text ?? '').trim().slice(0, MAX_REASON_TEXT) || null
  const announcement = String(body?.announcement ?? '').trim().slice(0, MAX_ANNOUNCEMENT) || null
  return { ok: true, value: { start_date: start, end_date: end, reason, reason_text, show_reason: body?.show_reason === true, announcement } }
}
