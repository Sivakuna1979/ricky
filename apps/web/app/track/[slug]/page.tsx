// @ts-nocheck
// The shareable tracking link: thefoodtaxi.com/track/<business>
// One job — show where the van is and where it is going today. Made to be
// sent in a message, posted on Facebook or printed as a QR code on a flyer.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/server'
import { LiveRouteTracker } from '@/components/map/LiveRouteTracker'

export const dynamic = 'force-dynamic'

async function getBusiness(slug: string) {
  try {
    const admin = await createAdminClient()
    const { data } = await admin.from('businesses').select('id, name, slug, city').eq('slug', slug).maybeSingle()
    return data ?? null
  } catch { return null }
}

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const business = await getBusiness(params.slug)
  if (!business) return { title: 'Track the van — FoodTaxi' }
  const h = headers()
  const base = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host') ?? 'www.thefoodtaxi.com'}`
  const slug = encodeURIComponent(params.slug)
  const title = `Track ${business.name} live | FoodTaxi`
  const description = `See where ${business.name} is right now, today's stops and when the van is due at each one.`
  const image = { url: `${base}/api/van-logo/${slug}`, width: 512, height: 512, alt: `${business.name} logo` }
  return {
    title: { absolute: title }, description,
    alternates: { canonical: `${base}/track/${slug}` },
    openGraph: { title, description, type: 'website', url: `${base}/track/${slug}`, siteName: 'Food Taxi', images: [image] },
    twitter: { card: 'summary', title, description, images: [image.url] },
  }
}

export default async function TrackPage({ params }: { params: { slug: string } }) {
  const business = await getBusiness(params.slug)
  if (!business) notFound()
  const slug = encodeURIComponent(business.slug)
  return (
    <main style={{ minHeight: '100vh', background: '#080C18', color: '#fff', fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif" }}>
      <div style={{ maxWidth: 720, margin: '0 auto', padding: '14px 14px 40px' }}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/van-logo/${slug}`} alt="" width={48} height={48} style={{ width: 48, height: 48, borderRadius: 12, objectFit: 'cover', flexShrink: 0, background: '#0d1427' }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ fontSize: 18, fontWeight: 900, margin: 0, lineHeight: 1.2, overflowWrap: 'anywhere' }}>{business.name}</h1>
            <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 2 }}>Live van tracking</div>
          </div>
          <Link href={`/van/${slug}`} style={{ flexShrink: 0, padding: '10px 14px', borderRadius: 11, background: 'linear-gradient(135deg,#f97316,#ea580c)', color: '#fff', fontWeight: 800, fontSize: 13, textDecoration: 'none', whiteSpace: 'nowrap' }}>
            Menu &amp; order
          </Link>
        </header>
        <LiveRouteTracker slug={business.slug} logoUrl={`/api/van-logo/${slug}`} startOpen orderLinkBase={`/van/${business.slug}`} />
        <p style={{ fontSize: 11, color: '#4b5563', textAlign: 'center', margin: '18px 0 0' }}>
          Powered by <Link href="/" style={{ color: '#6b7280' }}>FoodTaxi</Link>
        </p>
      </div>
    </main>
  )
}
