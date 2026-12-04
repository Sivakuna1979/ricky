import { MetadataRoute } from 'next'

// NEXT_PUBLIC_APP_URL is set with a trailing slash, which gave "https://thefoodtaxi.com//search".
const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.thefoodtaxi.com').replace(/\/+$/, '')

async function getVanSlugs(): Promise<string[]> {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !key) return []
    const res = await fetch(`${url}/rest/v1/businesses?select=slug&slug=not.is.null&status=not.in.(suspended,rejected)`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    })
    if (!res.ok) return []
    const data = await res.json()
    return (Array.isArray(data) ? data : []).map((b: any) => b.slug).filter(Boolean)
  } catch {
    return []
  }
}

// Static marketing/legal pages, plus every active business's public van
// page — previously excluded entirely, which is exactly what kept Google
// from indexing the pages customers actually search for ("fish and chips
// near me").
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const paths = ['', '/search', '/events', '/about', '/contact', '/privacy', '/terms', '/cookies', '/register/business', '/login']
  const staticEntries = paths.map(path => ({
    url: `${SITE_URL}${path}`,
    lastModified: new Date(),
  }))

  const slugs = await getVanSlugs()
  const vanEntries = slugs.map(slug => ({
    url: `${SITE_URL}/van/${slug}`,
    lastModified: new Date(),
  }))

  return [...staticEntries, ...vanEntries]
}
