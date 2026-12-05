// @ts-nocheck
// A closure notice on its own page: thefoodtaxi.com/closed/<id>. Shared on
// Facebook/WhatsApp, its preview shows the van's logo and the notice (not
// the whole van page). Visitors can carry on to the van's page from here.
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { loadNotice, plainText } from '@/lib/closures/notice'
import { ShareNoticeButton } from './ShareNoticeButton'

export const dynamic = 'force-dynamic'

function baseUrl() {
  const h = headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'www.thefoodtaxi.com'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

export async function generateMetadata({ params }: { params: { id: string } }) {
  const data = await loadNotice(params.id)
  if (!data) return { title: 'Notice not found — FoodTaxi' }
  const base = baseUrl()
  const title = `${plainText(data.notice.title)} · ${data.business.name}`
  let description = plainText(data.notice.message)
  if (description.length > 200) description = description.slice(0, 197) + '…'
  const image = { url: `${base}/api/closure-image/${params.id}`, width: 1200, height: 630, alt: title }
  return {
    title, description,
    alternates: { canonical: `${base}/closed/${params.id}` },
    openGraph: { title, description, url: `${base}/closed/${params.id}`, siteName: 'FoodTaxi', type: 'website', images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  }
}

export default async function ClosedNoticePage({ params }: { params: { id: string } }) {
  const data = await loadNotice(params.id)
  if (!data) notFound()
  const { notice, business, ended, hasLogo } = data
  const url = `${baseUrl()}/closed/${params.id}`
  return (
    <div style={{ minHeight: '100vh', background: '#0a0f1e', color: '#fff', fontFamily: '-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif', padding: '28px 16px 40px' }}>
      <div style={{ maxWidth: 520, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          {hasLogo
            ? <img src={`/api/van-logo/${encodeURIComponent(business.slug)}`} alt="" width={112} height={112} style={{ borderRadius: 24, objectFit: 'cover', border: '2px solid rgba(255,255,255,.2)' }} />
            : <div style={{ width: 112, height: 112, margin: '0 auto', borderRadius: 24, background: 'linear-gradient(135deg,#f97316,#dc2626)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 40, fontWeight: 900 }}>FT</div>}
          <h1 style={{ fontSize: 26, fontWeight: 900, margin: '14px 0 2px', overflowWrap: 'anywhere' }}>{business.name}</h1>
          {business.city && <div style={{ fontSize: 14, color: 'rgba(255,255,255,.5)' }}>{business.city}</div>}
        </div>

        <div role="status" style={{ background: 'rgba(220,38,38,0.14)', border: '1px solid rgba(248,113,113,0.5)', borderRadius: 18, padding: '18px 18px 20px' }}>
          {ended && <div style={{ fontSize: 12, fontWeight: 800, color: '#86efac', marginBottom: 8 }}>✅ This closure has ended — we're back on our normal schedule.</div>}
          <div style={{ fontSize: 20, fontWeight: 900, color: '#fca5a5', lineHeight: 1.3 }}>🔴 {notice.title}</div>
          <div style={{ fontSize: 16, color: '#fee2e2', lineHeight: 1.6, marginTop: 10, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{notice.message}</div>
          {notice.reason && <div style={{ fontSize: 13, color: '#fca5a5', marginTop: 10 }}>Reason: {notice.reason}</div>}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 18 }}>
          <a href={`/van/${encodeURIComponent(business.slug)}`} style={{ display: 'block', textAlign: 'center', padding: '14px 18px', borderRadius: 12, background: 'linear-gradient(135deg,#f97316,#ea580c)', color: '#fff', fontWeight: 800, fontSize: 15, textDecoration: 'none' }}>
            🍽 See our menu & where we'll be
          </a>
          <ShareNoticeButton url={url} title={`${plainText(notice.title)} · ${business.name}`} />
        </div>

        <div style={{ textAlign: 'center', marginTop: 28, fontSize: 12, color: 'rgba(255,255,255,.3)' }}>
          <a href="/" style={{ color: 'rgba(255,255,255,.45)', textDecoration: 'none' }}>Powered by FoodTaxi</a>
        </div>
      </div>
    </div>
  )
}
