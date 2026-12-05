// @ts-nocheck
// Share picture (og:image) for one closure notice: the van's own logo, a big
// CLOSED and the date, and the start of the owner's message. 1200×630, the
// size Facebook, WhatsApp and iMessage previews use.
import { ImageResponse } from 'next/og'
import { loadNotice, plainText } from '@/lib/closures/notice'

export const dynamic = 'force-dynamic'

export async function GET(req: Request, { params }: { params: { id: string } }) {
  const data = await loadNotice(params.id)
  if (!data) return Response.redirect(new URL('/icons/icon-512.png', req.url), 302)
  const { notice, business, logo } = data
  const when = plainText(notice.title.replace(/^CLOSED\s*—\s*/i, ''))
  let msg = plainText(notice.message)
  if (msg.length > 170) msg = msg.slice(0, 167).replace(/\s+\S*$/, '') + '…'
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: 'linear-gradient(135deg,#0a0f1e 0%,#1f0a10 100%)', padding: 56, fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: 330, marginRight: 48 }}>
          {logo
            ? <img src={logo} alt="" width={300} height={300} style={{ borderRadius: 40, objectFit: 'cover', border: '4px solid rgba(255,255,255,0.25)' }} />
            : <div style={{ width: 300, height: 300, borderRadius: 40, background: '#f97316', color: '#fff', fontSize: 120, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>FT</div>}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <div style={{ width: 34, height: 34, borderRadius: 17, background: '#ef4444', marginRight: 18 }} />
            <div style={{ fontSize: 84, fontWeight: 900, color: '#fca5a5', letterSpacing: -2 }}>CLOSED</div>
          </div>
          <div style={{ fontSize: 46, fontWeight: 800, color: '#fff', marginTop: 6 }}>{when}</div>
          <div style={{ fontSize: 30, fontWeight: 700, color: '#fdba74', marginTop: 14 }}>{business.name}</div>
          <div style={{ fontSize: 27, color: '#fee2e2', marginTop: 18, lineHeight: 1.35 }}>{msg}</div>
          <div style={{ fontSize: 24, color: 'rgba(255,255,255,0.5)', marginTop: 22 }}>thefoodtaxi.com</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { 'Cache-Control': 'public, max-age=300, s-maxage=300' } },
  )
}
