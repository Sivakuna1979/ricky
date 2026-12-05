// @ts-nocheck
'use client'
// FoodTaxi Driver — the one screen for the phone in the van.
//
// Big enough to use at arm's length on a dashboard mount: one GO LIVE button,
// whether customers can see the van, and the stop the driver is at or heading
// to with Arrived / Left. Everything else (delays, re-ordering, one-off stops,
// pins) stays on the dashboard Tracking page.
//
// It is a web screen, added to the Home Screen so it opens like an app. It
// sends the position while it is the screen in front; the phone pauses it when
// it locks or another app is opened, and it carries on by itself on return.
import { useCallback, useEffect, useState } from 'react'
import { useVanGps } from '@/lib/tracking/useVanGps'

const WHY_HIDDEN: Record<string, string> = {
  outside_hours: 'It is outside your scheduled hours. Customers see the van from 90 minutes before the first stop.',
  no_service_today: 'No stops are scheduled today. Start today\'s route to show the van anyway.',
  no_signal: 'No position has been received yet.',
  stale: 'No position has arrived in the last 15 minutes.',
  paused: 'Service is paused.',
  hidden: 'Public tracking is switched off for this van.',
}

export function DriverApp({ van, businessName, businessSlug }: any) {
  const gps = useVanGps(van.id)
  const [status, setStatus] = useState<any>(null)
  const [session, setSession] = useState<any>(undefined)
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [dim, setDim] = useState(false)
  const [standalone, setStandalone] = useState(true)
  const [, tick] = useState(0)

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())

  const loadStatus = useCallback(async () => {
    try { const r = await fetch(`/api/tracking/${van.id}/status`, { cache: 'no-store' }); if (r.ok) setStatus(await r.json()) } catch {}
  }, [van.id])
  const loadSession = useCallback(async () => {
    try { const r = await fetch(`/api/routes/sessions?van_id=${van.id}&date=${today}`, { cache: 'no-store' }); setSession(r.ok ? await r.json() : null) } catch { setSession(s => s ?? null) }
  }, [van.id, today])

  useEffect(() => {
    loadStatus(); loadSession()
    const t = setInterval(() => { if (document.visibilityState === 'visible') { loadStatus(); loadSession() } }, 10000)
    const s = setInterval(() => tick(n => n + 1), 1000)
    setStandalone(window.matchMedia?.('(display-mode: standalone)')?.matches || (navigator as any).standalone === true)
    return () => { clearInterval(t); clearInterval(s) }
  }, [loadStatus, loadSession])

  const call = async (key: string, url: string, method: string, body?: any) => {
    setBusy(key); setNotice('')
    try {
      const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) setNotice(d.error ?? 'That did not work — please try again.')
      await loadSession(); await loadStatus()
    } catch { setNotice('No connection — please try again.') } finally { setBusy('') }
  }
  const stopAction = (s: any, body: any) => call(String(s.id), `/api/routes/sessions/${session.id}/stops/${s.id}`, 'PATCH', body)

  const stops = session?.stops ?? []
  const running = session?.status === 'active'
  const here = stops.find((s: any) => s.status === 'arrived')
  const next = stops.find((s: any) => s.status === 'pending')
  const done = stops.filter((s: any) => s.status === 'departed').length
  const live = gps.sharing
  const secs = gps.lastSentAt ? Math.max(0, Math.round((Date.now() - gps.lastSentAt) / 1000)) : null
  const sending = live && secs != null && secs < 30
  const publicLive = status?.publicState === 'live'

  const big = (bg: string, color = '#fff') => ({ width: '100%', padding: '18px 16px', borderRadius: 16, border: 'none', background: bg, color, fontWeight: 900, fontSize: 18, cursor: 'pointer', fontFamily: 'inherit' })
  const panel = { background: '#0d1427', border: '1px solid #1e2a45', borderRadius: 18, padding: 16, marginBottom: 12 }
  const small = { fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em', color: '#6b7280' } as any

  return (
    <div style={{ minHeight: '100dvh', background: '#080c18', color: '#f3f4f6', fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif', padding: 'calc(env(safe-area-inset-top) + 14px) 14px calc(env(safe-area-inset-bottom) + 24px)', boxSizing: 'border-box' }}>
      <div style={{ maxWidth: 520, margin: '0 auto' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <div style={{ width: 38, height: 38, borderRadius: 10, background: 'linear-gradient(135deg,#f97316,#dc2626)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 900, color: '#fff', flexShrink: 0 }}>FT</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 900, lineHeight: 1.15, overflowWrap: 'anywhere' }}>{van.name || businessName || 'Your van'}</div>
            <div style={{ fontSize: 11, color: '#9ca3af' }}>FoodTaxi Driver</div>
          </div>
          <a href="/dashboard/tracking" style={{ fontSize: 12, fontWeight: 700, color: '#93c5fd', textDecoration: 'none', padding: '8px 10px', border: '1px solid #1e2a45', borderRadius: 10, whiteSpace: 'nowrap' }}>Dashboard</a>
        </div>

        {/* Sending or not */}
        <div style={{ ...panel, border: sending ? '2px solid #22c55e' : live ? '2px solid #f59e0b' : '1px solid #1e2a45' }} aria-live="polite">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 14, height: 14, borderRadius: '50%', background: sending ? '#22c55e' : live ? '#f59e0b' : '#4b5563', boxShadow: sending ? '0 0 10px #22c55e' : 'none', flexShrink: 0 }} />
            <div style={{ fontSize: 22, fontWeight: 900, color: sending ? '#4ade80' : live ? '#fbbf24' : '#9ca3af' }} data-testid="driver-state">
              {sending ? 'LIVE — sending' : live ? (gps.failed > 1 ? 'No signal — retrying' : 'Getting GPS…') : 'Not sending'}
            </div>
          </div>
          <div style={{ fontSize: 13, color: '#9ca3af', marginTop: 8, lineHeight: 1.5 }}>
            {live
              ? <>{secs != null ? <>Last position sent <b style={{ color: '#e5e7eb' }}>{secs < 60 ? `${secs}s ago` : `${Math.floor(secs / 60)} min ago`}</b></> : 'Waiting for the first GPS position'}{gps.accuracy != null ? ` · accurate to ${gps.accuracy} m` : ''} · {gps.sent} sent</>
              : 'Tap GO LIVE at the start of your round.'}
          </div>

          <div style={{ marginTop: 14 }}>
            {!live
              ? <button onClick={gps.goLive} style={big('linear-gradient(135deg,#22c55e,#16a34a)')}>🟢 GO LIVE</button>
              : <button onClick={async () => { if (confirm('Stop sending the van\'s position?')) { await gps.stop(); loadStatus() } }} style={big('#1f2937', '#fca5a5')}>⏹ Stop sending</button>}
          </div>

          {live && (
            <>
              <div style={{ fontSize: 12, color: '#fbbf24', marginTop: 12, lineHeight: 1.5 }}>
                Keep this screen open with the phone on charge. If the phone locks or you open another app, sending pauses until you come back.
                {!gps.awake && ' This phone has not confirmed it will keep the screen on — set Auto-Lock to "Never" while on your round.'}
              </div>
              <button onClick={() => setDim(true)} style={{ marginTop: 10, padding: '10px 14px', borderRadius: 11, border: '1px solid #1e2a45', background: 'transparent', color: '#93c5fd', fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit' }}>🌙 Dim the screen (keeps sending)</button>
            </>
          )}
          {gps.gap && <div style={{ fontSize: 12, color: '#fecaca', background: 'rgba(220,38,38,.18)', borderRadius: 10, padding: '9px 11px', marginTop: 10, lineHeight: 1.5 }} onClick={gps.clearGap}>⚠️ {gps.gap}</div>}
          {gps.error && <div style={{ fontSize: 13, fontWeight: 700, color: '#fca5a5', marginTop: 10, lineHeight: 1.45 }}>⚠️ {gps.error}</div>}
        </div>

        {/* What customers see */}
        <div style={panel}>
          <div style={small}>What customers see</div>
          <div style={{ fontSize: 15, fontWeight: 800, marginTop: 4, color: publicLive ? '#4ade80' : '#e5e7eb' }}>
            {!status ? 'Checking…' : publicLive ? 'The van, live on the map' : status.publicState === 'last_known' ? 'The van\'s last known position' : 'The timetable only — not the van'}
          </div>
          {status && !publicLive && status.publicState !== 'last_known' && status.publicReason && (
            <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 4, lineHeight: 1.5 }}>{WHY_HIDDEN[status.publicReason] ?? ''}</div>
          )}
          {businessSlug && <a href={`/track/${businessSlug}`} style={{ display: 'inline-block', marginTop: 8, fontSize: 12, fontWeight: 700, color: '#93c5fd' }}>See the customer tracking page →</a>}
        </div>

        {/* The stop in hand */}
        <div style={panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={small}>Today's route</div>
            {running && <div style={{ fontSize: 11, fontWeight: 800, color: '#9ca3af' }}>{done} of {stops.length} done</div>}
          </div>

          {session === undefined ? <div style={{ fontSize: 13, color: '#6b7280', marginTop: 8 }}>Loading…</div>
            : !running ? (
              <>
                <div style={{ fontSize: 13, color: '#9ca3af', margin: '8px 0 12px', lineHeight: 1.5 }}>
                  {session?.status === 'completed' ? 'Today\'s route has been ended.' : 'Start the route to tick stops off as you go. Customers then see which stop you are at.'}
                </div>
                <button disabled={busy === 'start'} onClick={() => call('start', '/api/routes/sessions', 'POST', { van_id: van.id, date: today })} style={big('#2563eb')}>{busy === 'start' ? 'Starting…' : session?.status === 'completed' ? 'Restart today\'s route' : 'Start today\'s route'}</button>
              </>
            ) : (
              <>
                {here && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: '#4ade80' }}>HERE NOW</div>
                    <div style={{ fontSize: 20, fontWeight: 900, lineHeight: 1.2, overflowWrap: 'anywhere' }}>{here.location_name}</div>
                    <div style={{ fontSize: 12, color: '#9ca3af', margin: '2px 0 10px' }}>{here.scheduled_arrival ?? '—'}{here.scheduled_departure ? ` – ${here.scheduled_departure}` : ''}</div>
                    <button disabled={busy === String(here.id)} onClick={() => stopAction(here, { status: 'departed' })} style={big('#f97316')}>Left this stop</button>
                  </div>
                )}
                {next && (
                  <div style={{ marginTop: here ? 16 : 10, paddingTop: here ? 14 : 0, borderTop: here ? '1px solid #1e2a45' : 'none' }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: '#fdba74' }}>NEXT STOP</div>
                    <div style={{ fontSize: here ? 16 : 20, fontWeight: 900, lineHeight: 1.2, overflowWrap: 'anywhere' }}>{next.location_name}</div>
                    <div style={{ fontSize: 12, color: '#9ca3af', margin: '2px 0 10px' }}>{next.scheduled_arrival ?? '—'}{next.scheduled_departure ? ` – ${next.scheduled_departure}` : ''}</div>
                    {!here && (
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button disabled={busy === String(next.id)} onClick={() => stopAction(next, { status: 'arrived' })} style={{ ...big('#16a34a'), flex: 2 }}>Arrived</button>
                        <button disabled={busy === String(next.id)} onClick={() => { if (confirm(`Cancel ${next.location_name} for today? Customers will see it as cancelled.`)) stopAction(next, { status: 'skipped' }) }} style={{ ...big('#1f2937', '#fca5a5'), flex: 1, fontSize: 14 }}>Skip</button>
                      </div>
                    )}
                  </div>
                )}
                {!here && !next && <div style={{ fontSize: 15, fontWeight: 800, color: '#4ade80', marginTop: 10 }}>All stops done for today 🎉</div>}
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 14 }}>
                  <a href="/dashboard/tracking" style={{ fontSize: 12, fontWeight: 700, color: '#93c5fd' }}>Delays, extra stops, undo →</a>
                  {!here && !next && <button onClick={() => { if (confirm('End today\'s route?')) call('route', `/api/routes/sessions/${session.id}`, 'PATCH', { status: 'completed' }) }} style={{ background: 'none', border: 'none', color: '#9ca3af', fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}>End route</button>}
                </div>
              </>
            )}
          {notice && <div style={{ fontSize: 13, fontWeight: 700, color: '#fbbf24', marginTop: 10 }}>{notice}</div>}
        </div>

        {/* Urgent closure */}
        <a href="/dashboard/closures" style={{ display: 'block', ...panel, textDecoration: 'none', color: '#fca5a5', fontSize: 14, fontWeight: 800 }}>
          🔴 Not going out today? Close the van →
          <div style={{ fontSize: 12, fontWeight: 500, color: '#9ca3af', marginTop: 3 }}>Tells customers straight away and stops new orders for the day.</div>
        </a>

        {/* Put it on the Home Screen */}
        {!standalone && (
          <div style={{ ...panel, background: 'rgba(59,130,246,.10)', border: '1px solid rgba(59,130,246,.35)' }}>
            <div style={{ fontSize: 14, fontWeight: 800 }}>📲 Put this on your Home Screen</div>
            <div style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.6, marginTop: 6 }}>
              iPhone: tap the <b>Share</b> button, then <b>Add to Home Screen</b>. Android: tap <b>⋮</b>, then <b>Add to Home screen</b>. It then opens full screen from its own icon, like an app.
            </div>
          </div>
        )}
      </div>

      {/* Dimmed: a black screen that keeps sending. Tap anywhere to wake. */}
      {dim && (
        <div onClick={() => setDim(false)} role="button" aria-label="Wake the screen" style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 9999, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, userSelect: 'none' }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: sending ? '#14532d' : '#7c2d12' }}>{sending ? '● sending' : live ? '● waiting for GPS' : '● not sending'}</div>
          <div style={{ fontSize: 12, color: '#262626' }}>Tap to wake</div>
        </div>
      )}
    </div>
  )
}
