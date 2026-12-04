// @ts-nocheck
// Dashboard → Closures & Holidays. Each van has its own closures.
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { DashboardShell } from '@/components/dashboard/DashboardShell'
import { ClosuresManager } from '@/components/closures/ClosuresManager'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Closures & Holidays — FoodTaxi' }

export default async function ClosuresPage() {
  const supabase = await createClient()
  const { data: { user }, error: userErr } = await supabase.auth.getUser()
  if (userErr || !user) redirect('/login')

  const { data: userData } = await supabase.from('users').select('id').eq('auth_id', user.id).maybeSingle()
  let business: any = null
  if (userData?.id) {
    const { data: b } = await supabase.from('businesses').select('id, name').eq('owner_id', userData.id).maybeSingle()
    business = b
  }
  if (!business) {
    try { const { data: r } = await supabase.rpc('get_my_business'); if (r) business = r } catch {}
  }
  if (!business) redirect('/register/business')

  // Only the vans this person owns or works on (the same rule the server
  // applies again on every save).
  const { data: myVanIdsRows } = await supabase.rpc('my_van_ids')
  const myVanIds = (myVanIdsRows ?? []).map((v: any) => (typeof v === 'string' ? v : v.my_van_ids ?? v.id))
  const { data: vans } = myVanIds.length
    ? await supabase.from('vans').select('id, name').eq('business_id', business.id).in('id', myVanIds).order('created_at')
    : { data: [] }

  return (
    <DashboardShell businessName={business.name} activeHref="/dashboard/closures" title="Closures & Holidays" subtitle="Tell customers when the van is not out — a day off, a holiday, or an urgent closure today">
      <ClosuresManager vans={vans ?? []} />
    </DashboardShell>
  )
}
