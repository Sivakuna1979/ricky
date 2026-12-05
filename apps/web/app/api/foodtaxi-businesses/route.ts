// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { publicVanPosition } from '@/lib/tracking/publicPosition'
import { londonNow, addDays } from '@/lib/tracking/londonTime'
import { closureOn } from '@/lib/closures/closures'
import { loadClosuresForVans } from '@/lib/closures/store'


export async function GET(_req: NextRequest) {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !key) return NextResponse.json([])
    const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }

    const res = await fetch(
      `${url}/rest/v1/businesses?select=slug,postcode,name,business_type,city,vans(id,tracking_status,brand)&slug=not.is.null`,
      { headers, cache: 'no-store' }
    )
    if (!res.ok) return NextResponse.json([])
    const data = await res.json()
    const list = (Array.isArray(data) ? data : []).map((b: any) => ({
      slug: b.slug,
      postcode: b.postcode,
      name: b.name,
      business_type: b.business_type,
      city: b.city,
      logo: (b.vans ?? []).find((v: any) => v?.brand?.logo)?.brand?.logo ?? null,
      liveVanId: (b.vans ?? []).find((v: any) => v?.tracking_status === 'live')?.id ?? null,
      primaryVanId: (b.vans ?? [])[0]?.id ?? null,
      closedNote: null,
      lat: null,
      lng: null,
      isLive: false,
    }))

    // Prefer a van's actual live GPS position over the registered address —
    // a business trading live nearby should show its real distance. The
    // position comes through the same privacy rules as the tracking map
    // (fresh, and inside the van's working hours), read on the server: the
    // public has no direct access to location history.
    const liveVanIds = [...new Set(list.map((b: any) => b.liveVanId).filter(Boolean))]
    if (liveVanIds.length) {
      try {
        const admin = await createAdminClient()
        const positions = await Promise.all(liveVanIds.map(async (id: string) => [id, await publicVanPosition(admin, id).catch(() => null)] as const))
        const byVan = Object.fromEntries(positions)
        for (const b of list) {
          const pos = b.liveVanId ? byVan[b.liveVanId] : null
          if (pos && pos.state === 'live') {
            b.lat = pos.lat
            b.lng = pos.lng
            b.isLive = true
          }
        }
      } catch {}
    }

    // A closure the owner has published for today or tomorrow shows on the
    // listing card too. Each business's own (first) van only — one van
    // closing never marks another business closed.
    try {
      const admin = await createAdminClient()
      const today = londonNow().date
      const byVan = await loadClosuresForVans(admin, [...new Set(list.map((b: any) => b.primaryVanId).filter(Boolean))])
      for (const b of list) {
        const cl = b.primaryVanId ? byVan[b.primaryVanId] : null
        if (!cl?.length) continue
        // Live on the owner's phone beats a closure (e.g. at a market instead).
        if (closureOn(cl, today)) { if (!b.isLive) b.closedNote = 'Closed today' }
        else if (closureOn(cl, addDays(today, 1))) b.closedNote = 'Closed tomorrow'
      }
    } catch {}

    // Geocode postcodes (free bulk lookup) for whichever businesses don't
    // have a live position, so the homepage can still sort them by distance.
    const needsGeocode = list.filter((b: any) => !b.isLive)
    const pcs = [...new Set(needsGeocode.map((b: any) => b.postcode).filter(Boolean))].slice(0, 100)
    if (pcs.length) {
      try {
        const geo = await fetch('https://api.postcodes.io/postcodes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ postcodes: pcs }),
        }).then(r => r.json())
        const coords: Record<string, any> = {}
        for (const r of geo?.result ?? []) {
          if (r?.result) coords[r.query] = { lat: r.result.latitude, lng: r.result.longitude }
        }
        for (const b of needsGeocode) {
          const c = b.postcode ? coords[b.postcode] : null
          if (c) { b.lat = c.lat; b.lng = c.lng }
        }
      } catch {}
    }

    return NextResponse.json(list.map(({ liveVanId, primaryVanId, ...b }: any) => b))
  } catch {
    return NextResponse.json([])
  }
}
