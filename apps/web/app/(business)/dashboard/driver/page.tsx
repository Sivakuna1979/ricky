// @ts-nocheck
// FoodTaxi Driver — the screen for the phone in the van. Added to the Home
// Screen it opens full screen from its own icon (see public/driver.webmanifest).
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { DriverApp } from '@/components/tracking/DriverApp'

export const dynamic = 'force-dynamic'
export const metadata = {
  title: 'FoodTaxi Driver',
  manifest: '/driver.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'FT Driver' },
  robots: { index: false },
}
export const viewport = { themeColor: '#080c18', width: 'device-width', initialScale: 1, viewportFit: 'cover' }

export default async function DriverPage({ searchParams }: { searchParams: { van?: string } }) {
  const supabase = await createClient()
  const { data: { user }, error: userErr } = await supabase.auth.getUser()
  if (userErr || !user) redirect('/login?next=/dashboard/driver')

  const { data: userData } = await supabase.from('users').select('id').eq('auth_id', user.id).maybeSingle()
  let business: any = null
  try {
    if (userData?.id) {
      const { data: b } = await supabase.from('businesses').select('id, name, slug').eq('owner_id', userData.id).maybeSingle()
      business = b
    }
    if (!business) { const { data: r } = await supabase.rpc('get_my_business'); if (r) business = r }
  } catch (_e) {}
  if (!business) redirect('/register/business')

  const { data: vans } = await supabase.from('vans').select('id, name').eq('business_id', business.id).order('created_at')
  const list = vans ?? []
  const van = list.find(v => v.id === searchParams?.van) ?? (list.length === 1 ? list[0] : null)

  const shell = { minHeight: '100dvh', background: '#080c18', color: '#f3f4f6', fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif', padding: '24px 16px', boxSizing: 'border-box' } as any

  if (list.length === 0) {
    return (
      <div style={shell}>
        <h1 style={{ fontSize: 20, fontWeight: 900, margin: '0 0 8px' }}>FoodTaxi Driver</h1>
        <p style={{ color: '#9ca3af', fontSize: 14, lineHeight: 1.5 }}>There is no van on this account yet.</p>
        <a href="/dashboard/vans" style={{ display: 'inline-block', marginTop: 12, padding: '12px 18px', borderRadius: 12, background: '#f97316', color: '#fff', fontWeight: 800, textDecoration: 'none' }}>Add a van</a>
      </div>
    )
  }

  // More than one van: which one is this phone in?
  if (!van) {
    return (
      <div style={shell}>
        <h1 style={{ fontSize: 20, fontWeight: 900, margin: '0 0 6px' }}>Which van is this phone in?</h1>
        <p style={{ color: '#9ca3af', fontSize: 13, margin: '0 0 16px' }}>{business.name}</p>
        {list.map(v => (
          <a key={v.id} href={`/dashboard/driver?van=${v.id}`} style={{ display: 'block', padding: '18px 16px', borderRadius: 16, background: '#0d1427', border: '1px solid #1e2a45', color: '#fff', fontWeight: 800, fontSize: 17, textDecoration: 'none', marginBottom: 10 }}>🚐 {v.name || 'Unnamed van'}</a>
        ))}
      </div>
    )
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `html,body{margin:0;padding:0;background:#080c18}` }} />
      <DriverApp van={van} businessName={business.name} businessSlug={business.slug ?? null} />
    </>
  )
}
