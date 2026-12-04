// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { getVanLiveStatus } from '@/lib/customer/liveStatus'
import { londonNow } from '@/lib/tracking/londonTime'
import { getSessionForDate } from '@/lib/routes/sessions'
import { loadClosures } from '@/lib/closures/store'
import { buildOrderingDays, liveStatusBySchedule } from '@/lib/ordering/orderingDays'

// Closures and ordering availability must never be served from a cache.
export const dynamic = 'force-dynamic'

async function supabaseGet(path: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: key!, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    cache: 'no-store',
  })
  if (!res.ok) return null
  const data = await res.json()
  return Array.isArray(data) ? data : data
}

export async function GET(_req: NextRequest, { params }: { params: { slug: string } }) {
  try {
    const slug = encodeURIComponent(params.slug)

    const bizArr = await supabaseGet(
      `businesses?select=*&slug=eq.${slug}&limit=1`
    )
    const business = Array.isArray(bizArr) ? bizArr[0] : null
    if (!business) return NextResponse.json({ business: null }, { status: 404 })

    const vans = await supabaseGet(
      `vans?select=*&business_id=eq.${business.id}`
    ) ?? []

    const vanIds = vans.map((v: any) => v.id)
    let menuItems: any[] = []
    if (vanIds.length > 0) {
      const inClause = `(${vanIds.join(',')})`
      menuItems = await supabaseGet(
        `menu_items?select=*&van_id=in.${inClause}&available=eq.true&order=category`
      ) ?? []
    }

    let schedule: any[] = []
    let deals: any[] = []
    if (vanIds.length > 0) {
      schedule = await supabaseGet(
        `van_schedule?van_id=eq.${vanIds[0]}&order=day_of_week,arrival_time`
      ) ?? []
      // J17/J23 — pre-existing menu_deals table, never previously surfaced
      // to customers anywhere (confirmed during the Phase J audit).
      deals = await supabaseGet(
        `menu_deals?van_id=eq.${vanIds[0]}&active=eq.true&select=id,name,quantity,deal_price`
      ) ?? []
    }

    // J29/J30 — customer-safe live status for the primary van, composed
    // server-side so the client never has to reach an authenticated route.
    let liveStatus = null
    if (vans[0]) {
      try {
        const admin = await createAdminClient()
        liveStatus = await getVanLiveStatus(admin, vans[0])
      } catch { /* live status is an enhancement — never break the page over it */ }
    }

    // The next seven days as the order screen needs them: which dates the
    // owner has closed, and whether each scheduled stop can take an order
    // (lib/ordering). Computed here, in UK time, so the page never has to
    // trust the phone's clock — and checked again at checkout regardless.
    let ordering: any = null
    if (vans[0]) {
      try {
        const admin = await createAdminClient()
        const london = londonNow()
        const [closures, session] = await Promise.all([
          loadClosures(admin, vans[0].id),
          getSessionForDate(admin, vans[0].id, london.date).catch(() => null),
        ])
        const days = buildOrderingDays({ van: vans[0], schedule, closures, london, liveByScheduleId: liveStatusBySchedule(session) })
        ordering = { today: london.date, days }
        // Closed today: never "Live Now", no "next stop", whatever the tracker says.
        if (days[0]?.closure && liveStatus) {
          liveStatus = { ...liveStatus, tradingStatus: 'CLOSED_TODAY', currentStop: null, nextStop: null, stopSource: 'none', routeStops: [] }
        }
      } catch { /* an enhancement — the page and ordering still work without it; checkout re-checks */ }
    }

    return NextResponse.json({ business, vans, menuItems, schedule, liveStatus, deals, ordering }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
