// @ts-nocheck
// Dashboard → Share: one place for every link an owner posts on social media.
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { DashboardShell } from '@/components/dashboard/DashboardShell'
import { ShareLinks } from '@/components/share/ShareLinks'
import { londonNow, DAY_NAMES } from '@/lib/tracking/londonTime'
import { rangeText } from '@/lib/closures/closures'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Share — FoodTaxi' }

export default async function SharePage() {
  const supabase = await createClient()
  const { data: { user }, error: userErr } = await supabase.auth.getUser()
  if (userErr || !user) redirect('/login')
  const { data: userData } = await supabase.from('users').select('id').eq('auth_id', user.id).maybeSingle()
  let business: any = null
  if (userData?.id) {
    const { data: b } = await supabase.from('businesses').select('id, name, slug').eq('owner_id', userData.id).maybeSingle()
    business = b
  }
  if (!business) { try { const { data: r } = await supabase.rpc('get_my_business'); if (r) business = r } catch {} }
  if (!business) redirect('/register/business')

  const { data: vans } = await supabase.from('vans').select('id').eq('business_id', business.id)
  const vanIds = (vans ?? []).map((v: any) => v.id)
  const none = { data: [] }
  // Read with the admin client (only this owner's van ids) so row-level rules
  // on deals / closures can't silently hide rows.
  const db = vanIds.length ? await createAdminClient() : null
  const [deals, items, stops, closures] = vanIds.length ? await Promise.all([
    db.from('menu_deals').select('id, name, deal_price, active').in('van_id', vanIds).eq('active', true).order('created_at'),
    db.from('menu_items').select('id, name, price, category').in('van_id', vanIds).order('category').order('sort_order'),
    db.from('van_schedule').select('id, day_of_week, location_name, arrival_time, departure_time').in('van_id', vanIds).order('day_of_week').order('arrival_time'),
    db.from('van_closures').select('id, start_date, end_date').in('van_id', vanIds).gte('end_date', londonNow().date).order('start_date'),
  ]) : [none, none, none, none]

  const slug = business.slug
  const today = londonNow()
  const sections = [
    { title: '🚐 Your van', rows: [
      { label: 'Your van page', sub: 'Menu, stops and ordering', path: `/van/${slug}` },
      { label: 'Your full menu', sub: 'Picture: your logo + "Order online"', path: `/s/menu/${slug}` },
      { label: `Today's route — ${DAY_NAMES[today.dow]}`, sub: 'All of today’s stops in one picture', path: `/s/today/${slug}?d=${today.date}` },
    ] },
    { title: '🔴 Closure notices', hint: 'Today and upcoming closures', rows: (closures.data ?? []).map((c: any) => ({ label: `Closed — ${rangeText(c.start_date, c.end_date)}`, path: `/closed/${c.id}` })) },
    { title: '🔥 Deals', rows: (deals.data ?? []).map((d: any) => ({ label: String(d.name).trim(), sub: `£${Number(d.deal_price).toFixed(2)}`, path: `/s/deal/${d.id}` })) },
    { title: '📍 Stops', hint: 'Post in that village’s Facebook group', rows: (stops.data ?? []).map((s: any) => ({ label: s.location_name, sub: `Every ${DAY_NAMES[s.day_of_week]} · ${String(s.arrival_time).slice(0, 5)}–${String(s.departure_time).slice(0, 5)}`, path: `/s/stop/${s.id}` })) },
    { title: '🍟 Dishes', rows: (items.data ?? []).map((m: any) => ({ label: m.name, sub: `${m.category ? m.category + ' · ' : ''}£${Number(m.price).toFixed(2)}`, path: `/s/dish/${m.id}` })) },
  ]
  return (
    <DashboardShell businessName={business.name} activeHref="/dashboard/share" title="Share" subtitle="Links to post on Facebook, WhatsApp and Instagram — each with its own picture">
      <ShareLinks sections={sections} />
    </DashboardShell>
  )
}
