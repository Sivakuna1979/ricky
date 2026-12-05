// @ts-nocheck
// A share link's own page (/s/<kind>/<id>): its link preview is made for the
// thing being shared (a deal, a dish, a stop, today's route, the menu), and
// the page sends people straight on to order.
import { headers } from 'next/headers'
import { notFound } from 'next/navigation'
import { loadShare, plainText } from '@/lib/share/load'
import { ShareNoticeButton } from '@/app/closed/[id]/ShareNoticeButton'

export const dynamic = 'force-dynamic'

function baseUrl() {
  const h = headers()
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'www.thefoodtaxi.com'
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}
const shareTitle = (c: any) => plainText(c.kind === 'menu' ? `${c.business.name} — menu · order online` : `${c.badge === 'DEAL' ? 'Deal: ' : ''}${c.title}${c.kind === 'today' ? '' : ` · ${c.headline}`} — ${c.business.name}`)

export async function generateMetadata({ params, searchParams }: any) {
  const card = await loadShare(params.kind, params.id)
  if (!card) return { title: 'Not found — FoodTaxi' }
  const base = baseUrl()
  const qs = searchParams?.d ? `?d=${encodeURIComponent(searchParams.d)}` : ''
  const url = `${base}/s/${params.kind}/${params.id}${qs}`
  const title = card.kind === 'today' ? plainText(`${card.business.name} — today, ${card.title}`) : shareTitle(card)
  let description = plainText(card.lines?.length ? card.lines.join(' · ') : card.message)
  if (description.length > 200) description = description.slice(0, 197) + '…'
  const image = { url: `${base}/api/share-image/${params.kind}/${params.id}${qs}`, width: 1200, height: 630, alt: title }
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: 'FoodTaxi', type: 'website', images: [image] },
    twitter: { card: 'summary_large_image', title, description, images: [image.url] },
  }
}

export default async function SharePage({ params, searchParams }: any) {
  const card = await loadShare(params.kind, params.id)
  if (!card) notFound()
  const qs = searchParams?.d ? `?d=${encodeURIComponent(searchParams.d)}` : ''
  const url = `${baseUrl()}/s/${params.kind}/${params.id}${qs}`
  const closed = card.headline === 'CLOSED TODAY'
  return (
    <div style={{ minHeight: '100vh', background: '#0a0f1e', color: '#fff', fontFamily: '-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif', padding: '28px 16px 40px' }}>
      <div style={{ maxWidth: 520, margin: '0 auto' }}>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          {card.hasLogo
            ? <img src={`/api/van-logo/${encodeURIComponent(card.business.slug)}`} alt="" width={96} height={96} style={{ borderRadius: 22, objectFit: 'cover', border: '2px solid rgba(255,255,255,.2)' }} />
            : <div style={{ width: 96, height: 96, margin: '0 auto', borderRadius: 22, background: 'linear-gradient(135deg,#f97316,#dc2626)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 34, fontWeight: 900 }}>FT</div>}
          <div style={{ fontSize: 20, fontWeight: 900, marginTop: 10, overflowWrap: 'anywhere' }}>{card.business.name}</div>
          {card.business.city && <div style={{ fontSize: 13, color: 'rgba(255,255,255,.5)' }}>{card.business.city}</div>}
        </div>

        <div style={{ background: closed ? 'rgba(220,38,38,0.14)' : 'rgba(255,255,255,0.05)', border: `1px solid ${closed ? 'rgba(248,113,113,0.5)' : 'rgba(255,255,255,0.12)'}`, borderRadius: 18, padding: 18, overflow: 'hidden' }}>
          {card.image && <img src={card.image} alt="" style={{ width: '100%', borderRadius: 12, marginBottom: 14, objectFit: 'cover', maxHeight: 260 }} />}
          <div style={{ display: 'inline-block', fontSize: 11, fontWeight: 900, letterSpacing: 1.5, color: '#fff', background: closed ? '#ef4444' : card.kind === 'stop' ? '#3b82f6' : card.kind === 'today' ? '#10b981' : '#f97316', borderRadius: 999, padding: '4px 12px' }}>{card.badge}</div>
          <div style={{ fontSize: 30, fontWeight: 900, marginTop: 10, lineHeight: 1.15 }}>{card.headline}</div>
          <div style={{ fontSize: 19, fontWeight: 800, color: '#fdba74', marginTop: 4, overflowWrap: 'anywhere' }}>{card.title}</div>
          {card.lines?.length ? (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
              {card.lines.map((l: string, i: number) => <div key={i} style={{ fontSize: 15, color: '#e5e7eb', padding: '8px 10px', background: 'rgba(255,255,255,0.05)', borderRadius: 8, overflowWrap: 'anywhere' }}>📍 {l}</div>)}
            </div>
          ) : null}
          <div style={{ fontSize: 15, color: '#e5e7eb', lineHeight: 1.6, marginTop: 12, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{card.message}</div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 18 }}>
          <a href={card.cta.href} style={{ display: 'block', textAlign: 'center', padding: '15px 18px', borderRadius: 12, background: 'linear-gradient(135deg,#f97316,#ea580c)', color: '#fff', fontWeight: 800, fontSize: 16, textDecoration: 'none' }}>{card.cta.label}</a>
          <ShareNoticeButton url={url} title={shareTitle(card)} label="↗ Share" style={{ border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.06)', color: '#fff' }} />
        </div>
        <div style={{ textAlign: 'center', marginTop: 28, fontSize: 12 }}>
          <a href="/" style={{ color: 'rgba(255,255,255,.45)', textDecoration: 'none' }}>Powered by FoodTaxi</a>
        </div>
      </div>
    </div>
  )
}
