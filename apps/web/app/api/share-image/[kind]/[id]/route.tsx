// @ts-nocheck
// Preview picture (og:image, 1200×630) for a share link: the van's logo (or
// the dish photo), a coloured label, the big line, the name and a short text.
import { ImageResponse } from 'next/og'
import { loadShare, plainText } from '@/lib/share/load'

export const dynamic = 'force-dynamic'
const ACCENT = { deal: '#f97316', dish: '#f97316', stop: '#3b82f6', today: '#10b981', menu: '#f97316' }

export async function GET(req: Request, { params }: { params: { kind: string; id: string } }) {
  const card = await loadShare(params.kind, params.id)
  if (!card) return Response.redirect(new URL('/icons/icon-512.png', req.url), 302)
  const accent = card.headline === 'CLOSED TODAY' ? '#ef4444' : ACCENT[card.kind] ?? '#f97316'
  const pic = card.image || card.logo
  let msg = plainText(card.message)
  if (msg.length > 150) msg = msg.slice(0, 147).replace(/\s+\S*$/, '') + '…'
  const lines = (card.lines ?? []).slice(0, 5).map(plainText)
  const more = (card.lines?.length ?? 0) - lines.length
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: 'linear-gradient(135deg,#0a0f1e 0%,#151b33 100%)', padding: 56, fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: 330, marginRight: 48 }}>
          {pic
            ? <img src={pic} alt="" width={300} height={300} style={{ borderRadius: 40, objectFit: 'cover', border: '4px solid rgba(255,255,255,0.25)' }} />
            : <div style={{ width: 300, height: 300, borderRadius: 40, background: '#f97316', color: '#fff', fontSize: 120, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>FT</div>}
          {card.image && card.logo
            ? <img src={card.logo} alt="" width={84} height={84} style={{ borderRadius: 18, marginTop: -60, marginLeft: 220, border: '3px solid #0a0f1e' }} />
            : null}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1 }}>
          <div style={{ display: 'flex' }}>
            <div style={{ fontSize: 26, fontWeight: 800, color: '#fff', background: accent, borderRadius: 999, padding: '6px 20px', letterSpacing: 2 }}>{plainText(card.badge)}</div>
          </div>
          <div style={{ fontSize: 76, fontWeight: 900, color: '#fff', marginTop: 14, letterSpacing: -1 }}>{plainText(card.headline)}</div>
          <div style={{ fontSize: 40, fontWeight: 800, color: '#fdba74', marginTop: 4 }}>{plainText(card.title)}</div>
          {lines.length
            ? <div style={{ display: 'flex', flexDirection: 'column', marginTop: 14 }}>
                {lines.map((l: string, i: number) => <div key={i} style={{ fontSize: 27, color: '#e5e7eb', marginTop: 4 }}>{l}</div>)}
                {more > 0 ? <div style={{ fontSize: 24, color: 'rgba(255,255,255,0.55)', marginTop: 4 }}>{`+ ${more} more`}</div> : null}
              </div>
            : <div style={{ fontSize: 28, color: '#e5e7eb', marginTop: 16, lineHeight: 1.35 }}>{msg}</div>}
          <div style={{ fontSize: 24, color: 'rgba(255,255,255,0.5)', marginTop: 20 }}>{`${card.business.name} · thefoodtaxi.com`}</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { 'Cache-Control': 'public, max-age=300, s-maxage=300' } },
  )
}
