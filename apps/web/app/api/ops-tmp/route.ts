// @ts-nocheck
// TEMPORARY one-off operations endpoint — delete in the very next commit.
// Exists only on a Vercel-login-protected preview deployment (never aliased
// to the public domain) and additionally requires a secret whose hash is
// below. Lets the owner-requested fixes run with the app's own credentials:
// read the Stripe price list, unlock the owner's own business, and add
// Van 45's Thu–Sat stops. Every action is idempotent.
import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createHash } from 'crypto'
import { createAdminClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

const TOKEN_SHA256 = '668d9271d9f38bd784e21b38d0edb0c905be270e1528387725317e40f6079216'
const BUSINESS_ID = 'd5ed1421-2cca-4130-a26e-2b553429f896' // Howe and Co Fish and Chips
const VAN_ID = '17000e3d-e19b-4bb7-8625-649e51592cef'      // Van 45

// [day_of_week (0=Mon), location_name, arrival, departure, village]
const STOPS = [
  [3, 'Valentines Lea', '16:30', '17:15', 'Northchapel'],
  [3, 'Luffs Meadow', '17:20', '17:55', 'Northchapel'],
  [3, 'Pipers Lane', '17:55', '18:15', 'Northchapel'],
  [3, 'Hollyview Close', '18:55', '19:30', 'Loxwood'],
  [3, 'Pond Close', '19:35', '19:45', 'Loxwood'],
  [3, 'Spy Lane', '19:45', '19:50', 'Loxwood'],
  [3, 'Nicholsfield', '19:55', '20:15', 'Loxwood'],
  [4, "Lyon's Close", '16:30', '16:45', 'Slinfold'],
  [4, 'Streetfield Road', '16:45', '16:50', 'Slinfold'],
  [4, 'Greenfield Road', '16:50', '17:00', 'Slinfold'],
  [4, 'Streetfield Road', '17:00', '17:15', 'Slinfold'],
  [4, 'Queen Elizabeth Road', '17:30', '18:55', 'Rudgwick'],
  [4, 'Cape Copse', '18:55', '19:15', 'Rudgwick'],
  [4, 'Gaskyns Close', '19:15', '19:45', 'Rudgwick'],
  [4, 'Kilnfield Road', '19:45', '20:15', 'Rudgwick'],
  [4, 'Co-op Food', '20:15', '20:30', 'Rudgwick'],
  [5, 'The Harrows', '16:30', '16:50', 'Tillington'],
  [5, 'West Side', '16:55', '17:10', 'Tillington'],
  [5, 'Orchard Close', '17:15', '17:35', 'Petworth'],
  [5, 'Dawtrey Road', '17:45', '18:50', 'Petworth'],
  [5, 'South Grove', '18:55', '19:25', 'Petworth'],
  [5, 'Mant Road', '19:25', '19:40', 'Petworth'],
  [5, 'Fairfield Rise', '19:45', '19:55', 'Petworth'],
  [5, 'Littlecote', '19:55', '20:00', 'Petworth'],
  [5, 'Pound Close', '20:00', '20:10', 'Petworth'],
  [5, 'Martlet Road', '20:10', '20:15', 'Petworth'],
]

export async function GET(req: NextRequest) {
  const k = req.nextUrl.searchParams.get('k') ?? ''
  if (createHash('sha256').update(k).digest('hex') !== TOKEN_SHA256) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  const action = req.nextUrl.searchParams.get('do')
  try {
    if (action === 'prices') {
      const key = process.env.STRIPE_SECRET_KEY ?? ''
      const stripe = new Stripe(key, { apiVersion: '2024-06-20' })
      const prices = await stripe.prices.list({ limit: 100, expand: ['data.product'] })
      return NextResponse.json({
        keyMode: key.includes('_live_') ? 'live' : key.includes('_test_') ? 'test' : 'unknown',
        configuredPriceId: process.env.STRIPE_FOODTAXI_MONTHLY_PRICE_ID ?? null,
        hasMore: prices.has_more,
        prices: prices.data.map((p: any) => ({
          id: p.id, active: p.active, livemode: p.livemode, currency: p.currency, unit_amount: p.unit_amount,
          type: p.type, interval: p.recurring?.interval ?? null, interval_count: p.recurring?.interval_count ?? null,
          product: p.product?.name ?? null, productActive: p.product?.active ?? null,
        })),
      })
    }

    const admin = await createAdminClient()

    if (action === 'state') {
      const { data: sub, error: subErr } = await admin.from('subscriptions').select('id, status, grandfathered, trial_ends_at, stripe_subscription_id').eq('business_id', BUSINESS_ID)
      const { data: sched, error: schedErr } = await admin.from('van_schedule').select('day_of_week').eq('van_id', VAN_ID)
      const perDay: Record<string, number> = {}
      for (const s of sched ?? []) perDay[s.day_of_week] = (perDay[s.day_of_week] ?? 0) + 1
      return NextResponse.json({ subscriptions: sub, subErr: subErr?.message ?? null, schedulePerDay: perDay, schedErr: schedErr?.message ?? null })
    }

    if (action === 'unlock') {
      const { data: existing, error: readErr } = await admin.from('subscriptions').select('id').eq('business_id', BUSINESS_ID)
      if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
      if (existing?.length) {
        const { error } = await admin.from('subscriptions').update({ grandfathered: true }).eq('business_id', BUSINESS_ID)
        return NextResponse.json({ did: 'updated', rows: existing.length, error: error?.message ?? null })
      }
      const { data: plan } = await admin.from('subscription_plans').select('id').eq('name', 'FoodTaxi Business').maybeSingle()
      if (!plan) return NextResponse.json({ error: 'FoodTaxi Business plan row not found' }, { status: 500 })
      const { error } = await admin.from('subscriptions').insert({ business_id: BUSINESS_ID, plan_id: plan.id, grandfathered: true })
      return NextResponse.json({ did: 'inserted', error: error?.message ?? null })
    }

    if (action === 'routes') {
      const { data: existing, error: readErr } = await admin.from('van_schedule').select('day_of_week, location_name, arrival_time').eq('van_id', VAN_ID).in('day_of_week', [3, 4, 5])
      if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 })
      const have = new Set((existing ?? []).map((s: any) => `${s.day_of_week}|${s.location_name}|${s.arrival_time}`))
      const missing = STOPS.filter(([d, n, a]) => !have.has(`${d}|${n}|${a}`))
        .map(([d, n, a, dep, village]) => ({ van_id: VAN_ID, day_of_week: d, location_name: n, arrival_time: a, departure_time: dep, notes: village }))
      if (!missing.length) return NextResponse.json({ inserted: 0, alreadyThere: existing?.length ?? 0 })
      const { error } = await admin.from('van_schedule').insert(missing)
      return NextResponse.json({ inserted: error ? 0 : missing.length, alreadyThere: existing?.length ?? 0, error: error?.message ?? null })
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? String(err) }, { status: 500 })
  }
}
