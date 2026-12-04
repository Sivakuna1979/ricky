// @ts-nocheck
import { createClient } from '@/lib/supabase/server'
import { VanCard } from './VanCard'

export async function FeaturedVans() {
  const supabase = await createClient()

  const { data: vans } = await supabase
    .from('vans')
    .select('*, businesses!inner(name, slug, city, food_hygiene_rating, status), reviews(rating)')
    .eq('is_active', true)
    .eq('businesses.status', 'approved')
    .limit(24)

  // One card per business (a business with two vans has one public page).
  const seen = new Set<string>()
  const list = (vans ?? []).filter((v: any) => {
    const s = v.businesses?.slug
    if (!s || seen.has(s)) return false
    seen.add(s); return true
  }).slice(0, 6)

  if (!list.length) return null
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
      {list.map((van: any) => <VanCard key={van.id} van={van} />)}
    </div>
  )
}
