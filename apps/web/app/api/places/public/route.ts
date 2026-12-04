// @ts-nocheck
// GET /api/places/public?lat=51.36&lng=-0.29
//
// Google-listed food businesses near a point, for the public map — read from
// what is already saved in discovered_businesses. Unlike /api/places/nearby
// (super-admin only) this never calls Google, so it costs nothing per
// visitor, and it returns only the fields in lib/places/publicPlaces.ts.
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { PUBLIC_PLACE_COLUMNS, PUBLIC_PLACE_RADII_MILES, boundingBox, selectPublicPlaces, validCoords } from '@/lib/places/publicPlaces'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const lat = parseFloat(req.nextUrl.searchParams.get('lat') ?? '')
  const lng = parseFloat(req.nextUrl.searchParams.get('lng') ?? '')
  if (!validCoords(lat, lng)) return NextResponse.json({ error: 'lat and lng required', results: [] }, { status: 400 })

  let results: any[] = []
  let radius = PUBLIC_PLACE_RADII_MILES[0]
  try {
    const db = await createAdminClient()
    const { data: registered } = await db.from('businesses').select('slug, name, postcode').not('slug', 'is', null)
    for (const miles of PUBLIC_PLACE_RADII_MILES) {
      radius = miles
      const box = boundingBox(lat, lng, miles)
      const { data, error } = await db.from('discovered_businesses')
        .select(PUBLIC_PLACE_COLUMNS)
        .not('google_place_id', 'is', null)
        .gte('lat', box.latMin).lte('lat', box.latMax)
        .gte('lng', box.lngMin).lte('lng', box.lngMax)
        .limit(1000)
      if (error) throw new Error(error.message)
      results = selectPublicPlaces(data ?? [], { lat, lng }, miles, registered ?? [])
      if (results.length >= 5) break
    }
  } catch (err: any) {
    // The map still works with FoodTaxi businesses alone — never show a
    // visitor an error for the optional layer.
    console.error('[places/public]', err?.message)
    results = []
  }

  return NextResponse.json(
    { results, radius_miles: radius },
    { headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' } },
  )
}
