// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'

// Public share image for a van page (og:image for WhatsApp / Facebook /
// iMessage previews). Van logos are stored as base64 data URLs inside
// vans.brand.logo, which link-preview crawlers cannot use, so this route
// decodes the logo and serves it as a real image file. Falls back to
// businesses.logo_url, then to the FoodTaxi app icon.
async function supabaseGet(path: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  const res = await fetch(`${url}/rest/v1/${path}`, {
    headers: { apikey: key!, Authorization: `Bearer ${key}` },
    cache: 'no-store',
  })
  if (!res.ok) return null
  return res.json()
}

export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  const fallback = NextResponse.redirect(new URL('/icons/icon-512.png', req.url), 302)
  try {
    const bizArr = await supabaseGet(
      `businesses?select=id,logo_url&slug=eq.${encodeURIComponent(params.slug)}&limit=1`
    )
    const business = Array.isArray(bizArr) ? bizArr[0] : null
    if (!business) return fallback

    const vans = await supabaseGet(`vans?select=brand&business_id=eq.${business.id}`) ?? []
    const logo: string | undefined = vans.find((v: any) => v?.brand?.logo)?.brand?.logo

    if (logo?.startsWith('data:')) {
      const match = logo.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i)
      if (match) {
        const bytes = Buffer.from(match[2], 'base64')
        return new NextResponse(bytes, {
          headers: {
            'Content-Type': match[1],
            'Content-Length': String(bytes.length),
            'Cache-Control': 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400',
          },
        })
      }
    }
    if (logo?.startsWith('http')) return NextResponse.redirect(logo, 302)
    if (business.logo_url) return NextResponse.redirect(business.logo_url, 302)
    return fallback
  } catch {
    return fallback
  }
}
