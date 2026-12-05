// @ts-nocheck
import { Navbar } from '@/components/layout/Navbar'
import { Footer } from '@/components/layout/Footer'
import { VanSearchBar } from '@/components/van/VanSearchBar'
import { VanMapPublic } from '@/components/map/VanMapPublic'
import { parseLatLng, isLocationPlaceholder, MY_LOCATION_LABEL } from '@/lib/search/coords'

export const dynamic = 'force-dynamic'

async function geocode(q: string): Promise<{ lat: number; lng: number; display_name: string } | null> {
  const cleaned = q.trim().toUpperCase().replace(/\s+/g, '')
  // UK postcode pattern — try postcodes.io first (fast, free, accurate)
  if (/^[A-Z]{1,2}\d[\dA-Z]?\d[A-Z]{2}$/.test(cleaned) || /^[A-Z]{1,2}\d[\dA-Z]?$/.test(cleaned)) {
    try {
      const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(cleaned)}`, { next: { revalidate: 3600 } })
      const data = await res.json()
      if (data.status === 200 && data.result) {
        return { lat: data.result.latitude, lng: data.result.longitude, display_name: data.result.postcode }
      }
      // partial postcode autocomplete
      const res2 = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(cleaned)}/autocomplete`, { next: { revalidate: 3600 } })
      const data2 = await res2.json()
      if (data2.status === 200 && data2.result?.length) {
        const res3 = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(data2.result[0])}`, { next: { revalidate: 3600 } })
        const data3 = await res3.json()
        if (data3.status === 200 && data3.result) {
          return { lat: data3.result.latitude, lng: data3.result.longitude, display_name: data3.result.postcode }
        }
      }
    } catch {}
  }
  // Fallback: Nominatim for town/city names
  try {
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q + ', UK')}&limit=1&format=json&countrycodes=gb`
    const res = await fetch(url, {
      headers: { 'User-Agent': 'FoodTaxi/1.0' },
      next: { revalidate: 3600 },
    })
    const data = await res.json()
    if (!data?.length) return null
    return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon), display_name: data[0].display_name }
  } catch { return null }
}

export default async function SearchPage({ searchParams }: { searchParams: any }) {
  const postcode = searchParams?.postcode?.trim() ?? ''
  const typeParam = typeof searchParams?.type === 'string' && /^[a-z_]{2,30}$/.test(searchParams.type) ? searchParams.type : ''
  const latParam = parseFloat(searchParams?.lat ?? '')
  const lngParam = parseFloat(searchParams?.lng ?? '')

  let geoLat: number | undefined
  let geoLng: number | undefined
  let label = ''
  // Set when the search is "where I am" rather than a named place.
  let fromDevice = false

  const typedCoords = parseLatLng(postcode)
  const placeholder = isLocationPlaceholder(postcode)

  if (!isNaN(latParam) && !isNaN(lngParam)) {
    geoLat = latParam; geoLng = lngParam
    fromDevice = true
    label = postcode && !placeholder ? postcode : 'Your location'
  } else if (typedCoords) {
    // "51.3603,-0.2940" typed or left in the box — coordinates, not a place name.
    geoLat = typedCoords.lat; geoLng = typedCoords.lng
    fromDevice = true
    label = 'Your location'
  } else if (postcode && !placeholder) {
    const geo = await geocode(postcode)
    if (geo) { geoLat = geo.lat; geoLng = geo.lng; label = postcode.toUpperCase() }
  }

  const hasSearch = geoLat != null && geoLng != null
  const geocodeFailed = postcode && !placeholder && !hasSearch
  const boxText = placeholder ? (hasSearch ? MY_LOCATION_LABEL : '') : postcode

  return (
    <>
      <Navbar />
      <main style={{ background: '#080C18', minHeight: '100vh' }}>
        {/* Search hero */}
        <section style={{ background: 'linear-gradient(160deg,#0A0F1E 0%,#080C18 100%)', borderBottom: '1px solid rgba(255,255,255,0.06)', padding: '48px 16px 32px' }}>
          <div style={{ maxWidth: 720, margin: '0 auto', textAlign: 'center' }}>
            <h1 style={{ fontSize: 28, fontWeight: 800, color: '#fff', margin: '0 0 8px', letterSpacing: '-0.02em' }}>
              Find Food Vans Near You
            </h1>
            <p style={{ fontSize: 14, color: 'rgba(255,255,255,.45)', margin: '0 0 24px' }}>
              Fish &amp; chip vans, burger vans and other mobile food businesses on FoodTaxi — see who&apos;s near you, no sign-up needed.
            </p>
            <VanSearchBar
              initialPostcode={boxText}
              initialLat={fromDevice ? geoLat : undefined}
              initialLng={fromDevice ? geoLng : undefined}
              initialType={typeParam}
            />
          </div>
        </section>

        {/* Results */}
        {hasSearch ? (
          <section style={{ padding: '24px 16px', maxWidth: 1100, margin: '0 auto' }}>
            <VanMapPublic
              height="520px"
              centerLat={geoLat}
              centerLng={geoLng}
              searchLabel={label}
              showCards={true}
              initialType={typeParam}
            />

            {/* Register nudge */}
            <div style={{ marginTop: 32, textAlign: 'center', padding: '24px 16px', background: 'rgba(249,115,22,0.06)', border: '1px solid rgba(249,115,22,0.15)', borderRadius: 16 }}>
              <p style={{ fontSize: 14, color: 'rgba(255,255,255,.5)', margin: '0 0 6px' }}>
                Run a food van or mobile food business?
              </p>
              <p style={{ fontSize: 13, color: 'rgba(255,255,255,.3)', margin: '0 0 16px' }}>
                Register free to add your menu, accept orders, and appear as a live FoodTaxi van.
              </p>
              <a href="/register/business" style={{ display: 'inline-block', padding: '11px 28px', borderRadius: 12, background: 'linear-gradient(135deg,#f97316,#ea580c)', color: '#fff', fontWeight: 800, fontSize: 14, textDecoration: 'none', boxShadow: '0 4px 14px rgba(249,115,22,.35)' }}>
                🚐 Register Your Van Free
              </a>
            </div>
          </section>
        ) : geocodeFailed ? (
          <section style={{ padding: '48px 16px', maxWidth: 720, margin: '0 auto', textAlign: 'center' }}>
            <div style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: 16, padding: '32px 24px' }}>
              <p style={{ fontSize: 22, margin: '0 0 8px' }}>🔍</p>
              <p style={{ fontSize: 16, fontWeight: 700, color: '#fff', margin: '0 0 8px' }}>
                We couldn&apos;t find &ldquo;{postcode}&rdquo;
              </p>
              <p style={{ fontSize: 13, color: 'rgba(255,255,255,.45)', margin: 0 }}>
                Try a full UK postcode (e.g. KT9 2AN) or a town name (e.g. Chessington, Manchester).
              </p>
            </div>
          </section>
        ) : (
          <section style={{ padding: '32px 16px', maxWidth: 1100, margin: '0 auto' }}>
            {/* GPS-only map — loads automatically via watchPosition */}
            <p style={{ fontSize: 13, color: 'rgba(255,255,255,.3)', textAlign: 'center', marginBottom: 20 }}>
              📍 Detecting your location — food businesses near you will appear automatically.
            </p>
            <VanMapPublic height="560px" showCards={true} initialType={typeParam} />
            <div style={{ marginTop: 16, textAlign: 'center' }}>
              <p style={{ fontSize: 13, color: 'rgba(255,255,255,.25)' }}>Or search by postcode or town above — e.g. KT9 2AN, Chessington, Manchester</p>
            </div>
          </section>
        )}
      </main>
      <Footer />
    </>
  )
}
