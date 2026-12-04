// @ts-nocheck
import { Suspense } from 'react'
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import VanProfileClient from '@/components/van/VanProfileClient'

// J64 — SEO/share metadata for the public van page. Server component so
// generateMetadata can run; the actual interactive menu/cart/checkout
// experience is unchanged and lives in VanProfileClient (moved here
// verbatim from what used to be this file, plus Phase J additions —
// search, allergens, images, favourites, live status). Only public,
// already-public fields are used — no private address/contact data beyond
// what the van page already showed.
async function getBusinessForMetadata(slug: string) {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    const res = await fetch(`${url}/rest/v1/businesses?select=name,description,city,postcode,business_type,address_line1,phone&slug=eq.${encodeURIComponent(slug)}&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: 'no-store',
    })
    if (!res.ok) return null
    const data = await res.json()
    // false = the lookup worked and there is no such business (a real 404);
    // null = the lookup itself failed, so let the page try anyway.
    return Array.isArray(data) ? (data[0] ?? false) : null
  } catch {
    return null
  }
}

export async function generateMetadata({ params }: { params: { slug: string } }) {
  const business = await getBusinessForMetadata(params.slug)
  if (!business) return { title: 'Van not found — FoodTaxi' }
  const title = `${business.name} — Order Online | FoodTaxi`
  const description = business.description?.slice(0, 155)
    || `Order from ${business.name}${business.city ? ` in ${business.city}` : ''} — track them live and order ahead on FoodTaxi.`
  // Absolute URLs built from the host the link was shared on, so the
  // preview image is fetched from the same domain (www or apex).
  const h = headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'www.thefoodtaxi.com'
  const proto = h.get('x-forwarded-proto') ?? 'https'
  const base = `${proto}://${host}`
  const slug = encodeURIComponent(params.slug)
  const pageUrl = `${base}/van/${slug}`
  const image = { url: `${base}/api/van-logo/${slug}`, width: 512, height: 512, alt: `${business.name} logo` }
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: pageUrl },
    openGraph: { title, description, type: 'website', url: pageUrl, siteName: 'Food Taxi', images: [image] },
    twitter: { card: 'summary', title, description, images: [image.url] },
  }
}

// Structured data (schema.org FoodEstablishment) so Google can read a
// proper business listing without executing client JS — the same
// already-public fields generateMetadata and the page itself show, never
// anything new. Next.js dedupes this identical fetch against the one
// generateMetadata already made for the same request.
function buildJsonLd(business: any, slug: string) {
  if (!business) return null
  const siteUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://thefoodtaxi.com'
  return {
    '@context': 'https://schema.org',
    '@type': 'FoodEstablishment',
    name: business.name,
    url: `${siteUrl}/van/${slug}`,
    ...(business.business_type ? { servesCuisine: business.business_type } : {}),
    ...(business.phone ? { telephone: business.phone } : {}),
    ...((business.address_line1 || business.city || business.postcode) ? {
      address: {
        '@type': 'PostalAddress',
        ...(business.address_line1 ? { streetAddress: business.address_line1 } : {}),
        ...(business.city ? { addressLocality: business.city } : {}),
        ...(business.postcode ? { postalCode: business.postcode } : {}),
        addressCountry: 'GB',
      },
    } : {}),
  }
}

export default async function VanProfilePage({ params }: { params: { slug: string } }) {
  const business = await getBusinessForMetadata(params.slug)
  if (business === false) notFound()
  const jsonLd = buildJsonLd(business, params.slug)
  return (
    <Suspense fallback={null}>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />}
      <VanProfileClient slug={params.slug} />
    </Suspense>
  )
}
