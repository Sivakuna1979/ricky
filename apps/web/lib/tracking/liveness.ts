// @ts-nocheck
// vans.tracking_status only flips to 'offline' when the driver taps STOP, so
// a phone that dies or closes the page leaves the flag stuck on 'live'. A van
// counts as live only while its GPS pings are this recent.
export const LIVE_STALE_MS = 5 * 60 * 1000

// Which of these vans have sent a GPS ping recently enough to be live now.
export async function getFreshVanIds(supabase: any, vanIds: string[]): Promise<Set<string>> {
  if (!vanIds.length) return new Set()
  const since = new Date(Date.now() - LIVE_STALE_MS).toISOString()
  const { data } = await supabase.from('live_locations').select('van_id').in('van_id', vanIds).gte('recorded_at', since)
  return new Set((data ?? []).map((r: any) => r.van_id))
}
