// The business runs on UK time. "Today", the weekday and "now" for schedules
// are always Europe/London (GMT in winter, BST in summer) — never the server's
// clock, which is UTC and is a different calendar day for an hour each night
// in summer.
const TZ = 'Europe/London'

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short', hourCycle: 'h23',
})
const DOW: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }
export const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export type LondonNow = { date: string; dow: number; minutes: number; hm: string }

// date: 'YYYY-MM-DD' in London; dow: 0=Monday..6=Sunday (the van_schedule
// convention); minutes: minutes since London midnight.
export function londonNow(at: Date = new Date()): LondonNow {
  const p: Record<string, string> = {}
  for (const part of partsFmt.formatToParts(at)) p[part.type] = part.value
  const h = Number(p.hour), m = Number(p.minute)
  return { date: `${p.year}-${p.month}-${p.day}`, dow: DOW[p.weekday], minutes: h * 60 + m, hm: `${p.hour}:${p.minute}` }
}

// Weekday (0=Monday) of a plain 'YYYY-MM-DD' calendar date.
export function dowOfDate(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

// 'HH:MM' → minutes since midnight, or null for anything else.
export function hmToMinutes(hm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hm ?? ''))
  if (!m) return null
  const v = Number(m[1]) * 60 + Number(m[2])
  return v >= 0 && v < 24 * 60 ? v : null
}

export function minutesToHm(mins: number): string {
  const v = ((Math.round(mins) % 1440) + 1440) % 1440
  return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`
}

export function londonHm(at: Date): string {
  return londonNow(at).hm
}
