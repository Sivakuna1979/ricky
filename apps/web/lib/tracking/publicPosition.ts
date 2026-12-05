// @ts-nocheck
// The van's position as the public may see it, by van id — the same decision
// the tracking snapshot makes, for the smaller maps that only need the pin.
import { getSessionForDate } from '@/lib/routes/sessions'
import { londonNow } from './londonTime'
import { decideTracking, withinOperatingWindow } from './visibility'
import { closureOn } from '@/lib/closures/closures'
import { loadClosures } from '@/lib/closures/store'

export async function publicVanPosition(admin: any, vanId: string, now: Date = new Date()) {
  const { data: van } = await admin.from('vans').select('*').eq('id', vanId).maybeSingle()
  if (!van) return null
  const london = londonNow(now)
  // Closed today: the van is not operating, so its position is not published.
  if (closureOn(await loadClosures(admin, vanId), london.date)) return { state: 'off', reason: 'closed' }
  const { data: schedule } = await admin.from('van_schedule').select('day_of_week, arrival_time, departure_time').eq('van_id', vanId)
  const dayRows = (schedule ?? []).filter((s: any) => s.day_of_week === london.dow)
  const session = await getSessionForDate(admin, vanId, london.date).catch(() => null)
  const running = !!session && session.status === 'active'
  const window = withinOperatingWindow({
    visibility: van.tracking_visibility ?? 'scheduled',
    nowMinutes: london.minutes,
    todayStops: dayRows.map((r: any) => ({ arrive: r.arrival_time, depart: r.departure_time })),
    hasAnySchedule: (schedule ?? []).length > 0,
    routeStartedToday: running,
  })
  let latest = null
  if (window.open) {
    const { data } = await admin.from('live_locations')
      .select('latitude, longitude, heading, speed, accuracy, recorded_at')
      .eq('van_id', vanId).order('recorded_at', { ascending: false }).limit(1).maybeSingle()
    latest = data ?? null
  }
  return decideTracking({ latest, now: now.getTime(), window, paused: running && !!session.paused_at })
}
