// @ts-nocheck
// The link at the end of every alert text: see what you're signed up for, and turn it off.
import { createAdminClient } from '@/lib/supabase/server'
import { DAY_NAMES } from '@/lib/tracking/londonTime'
import { StopAlertOff } from './StopAlertOff'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Stop alerts — FoodTaxi', robots: { index: false } }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default async function AlertPage({ params }: { params: { id: string } }) {
  let alert: any = null, stop: any = null, biz: any = null
  if (UUID_RE.test(params.id)) {
    try {
      const admin = await createAdminClient()
      const { data } = await admin.from('stop_alerts').select('id, schedule_id, van_id, cancelled_at, phone').eq('id', params.id).maybeSingle()
      alert = data
      if (alert) {
        const { data: s } = await admin.from('van_schedule').select('location_name, day_of_week, arrival_time').eq('id', alert.schedule_id).maybeSingle(); stop = s
        const { data: v } = await admin.from('vans').select('business_id').eq('id', alert.van_id).maybeSingle()
        if (v) { const { data: b } = await admin.from('businesses').select('name, slug').eq('id', v.business_id).maybeSingle(); biz = b }
      }
    } catch {}
  }
  const card = { maxWidth: 420, margin: '0 auto', background: '#0f172a', border: '1px solid #1e293b', borderRadius: 18, padding: 22, color: '#fff' }
  return (
    <main style={{ minHeight: '100vh', background: '#080c18', padding: '40px 16px', fontFamily: '-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif' }}>
      <div style={card}>
        <div style={{ fontSize: 34 }}>🔔</div>
        {!alert ? (
          <p style={{ color: '#cbd5e1' }}>We couldn't find that alert. It may already be turned off.</p>
        ) : (
          <>
            <h1 style={{ fontSize: 20, margin: '8px 0 6px' }}>{biz?.name ?? 'Van'} — {stop?.location_name ?? 'your stop'}</h1>
            <p style={{ color: '#94a3b8', fontSize: 14, margin: 0 }}>
              {stop ? `Every ${DAY_NAMES[stop.day_of_week]}, around ${String(stop.arrival_time).slice(0, 5)}. ` : ''}
              You get a {alert.phone ? 'text' : 'notification'} when the van is on its way and when it arrives.
            </p>
            <StopAlertOff id={alert.id} off={!!alert.cancelled_at} />
          </>
        )}
        {biz?.slug && <a href={`/van/${biz.slug}`} style={{ display: 'block', marginTop: 14, color: '#fdba74', fontWeight: 700, textDecoration: 'none' }}>See the menu & stops →</a>}
      </div>
    </main>
  )
}
