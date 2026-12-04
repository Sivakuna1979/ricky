// @ts-nocheck
'use client'
// The driver's tracking screen for one van.
//
// Two ways to send the van's position:
//  1. A tracking app on the driver's phone (recommended) — keeps sending with
//     the phone locked. It posts to this van's private address, shown below.
//  2. "GO LIVE" in this browser — works, but only while this page stays open
//     and on screen. A phone's browser stops sending GPS the moment the screen
//     locks or another app is opened; that is why the van used to look stuck.
//
// Also here: today's route, with the controls to correct or change it.
import { useEffect, useRef, useState, useCallback } from 'react'

const card = { borderRadius: 14, background: '#fff', border: '1px solid #e5e7eb', padding: 16, marginBottom: 12 }
const btn = (bg = '#f3f4f6', color = '#374151') => ({ padding: '8px 12px', borderRadius: 9, border: 'none', background: bg, color, fontWeight: 700, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' as const })

const WHY_HIDDEN: Record<string, string> = {
  outside_hours: 'outside your scheduled hours (it shows from 90 minutes before your first stop until 45 minutes after your last)',
  no_service_today: 'no stops are scheduled today — start today\'s route below to show the van anyway',
  no_signal: 'no position has been received yet',
  stale: 'the last position is more than 15 minutes old',
  paused: 'service is paused',
  hidden: 'you have switched public tracking off',
}

function ago(s: number | null | undefined) {
  if (s == null) return ''
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  return `${Math.floor(s / 3600)} h ago`
}

export function GoLiveVan({ van, businessSlug }: any) {
  const [sharing, setSharing] = useState(false)
  const [sent, setSent] = useState(0)
  const [failed, setFailed] = useState(0)
  const [accuracy, setAccuracy] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [gap, setGap] = useState('')
  const [status, setStatus] = useState<any>(null)
  const [session, setSession] = useState<any>(undefined)   // undefined = loading, null = none today
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState('')
  const [newStop, setNewStop] = useState({ name: '', time: '' })

  const watchRef = useRef<any>(null)
  const wakeRef = useRef<any>(null)
  const lastSentRef = useRef(0)
  const lastFixRef = useRef(0)
  const lastAccRef = useRef(99999)
  const hiddenAtRef = useRef<number | null>(null)
  const sharingRef = useRef(false)
  useEffect(() => { sharingRef.current = sharing }, [sharing])

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())

  /* ── Status + today's route ───────────────────────────────────── */
  const loadStatus = useCallback(async () => {
    try { const r = await fetch(`/api/tracking/${van.id}/status`, { cache: 'no-store' }); if (r.ok) setStatus(await r.json()) } catch {}
  }, [van.id])
  const loadSession = useCallback(async () => {
    try {
      const r = await fetch(`/api/routes/sessions?van_id=${van.id}&date=${today}`, { cache: 'no-store' })
      setSession(r.ok ? await r.json() : null)
    } catch { setSession(null) }
  }, [van.id, today])

  useEffect(() => {
    loadStatus(); loadSession()
    const t = setInterval(() => { if (document.visibilityState === 'visible') { loadStatus(); loadSession() } }, 10000)
    return () => clearInterval(t)
  }, [loadStatus, loadSession])

  /* ── Browser GPS ──────────────────────────────────────────────── */
  const acquireWake = async () => { try { wakeRef.current = await (navigator as any).wakeLock?.request?.('screen') } catch {} }

  const startWatch = () => {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current)
    watchRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const acc = pos.coords.accuracy ?? 9999
        const now = Date.now()
        lastFixRef.current = now
        // Coarse fixes (Wi-Fi / mast guesses) can be miles out — wait for real GPS.
        if (acc > 150) return
        const throttled = now - lastSentRef.current < 5000
        const bigImprovement = acc < lastAccRef.current - 40
        if (throttled && !bigImprovement) return
        lastSentRef.current = now
        lastAccRef.current = acc
        setAccuracy(Math.round(acc))
        try {
          const res = await fetch(`/api/tracking/${van.id}/location`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, heading: pos.coords.heading ?? null, speed: pos.coords.speed ?? null, accuracy: acc, timestamp: pos.timestamp }),
          })
          if (res.ok) { setSent(n => n + 1); setFailed(0) } else setFailed(n => n + 1)
        } catch { setFailed(n => n + 1) }   // no signal: the next fix is sent as soon as it returns
      },
      (err) => setError(err.code === 1 ? 'Location permission denied — allow location for this site in your phone settings.' : `GPS problem: ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )
  }

  const goLive = async () => {
    setError(''); setGap('')
    if (!navigator.geolocation) { setError('This phone does not support GPS in the browser.'); return }
    try {
      await fetch(`/api/tracking/${van.id}/start`, { method: 'POST' })
      await acquireWake()
      lastFixRef.current = Date.now()
      startWatch()
      setSharing(true)
    } catch (e: any) { setError(e.message) }
  }

  const stop = async () => {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current)
    watchRef.current = null
    try { await wakeRef.current?.release?.() } catch {}
    await fetch(`/api/tracking/${van.id}/stop`, { method: 'POST' }).catch(() => {})
    setSharing(false)
    loadStatus()
  }

  // The phone drops the screen-on lock and stops GPS whenever this page goes
  // to the background. Tell the driver it happened, and pick straight back up.
  useEffect(() => {
    const onVis = () => {
      if (!sharingRef.current) return
      if (document.visibilityState === 'hidden') { hiddenAtRef.current = Date.now(); return }
      const from = hiddenAtRef.current
      hiddenAtRef.current = null
      if (from && Date.now() - from > 20000) {
        const f = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        setGap(`Tracking stopped from ${f(from)} to ${f(Date.now())} because this page was not on screen. Customers saw the van's last position during that time.`)
      }
      acquireWake(); startWatch()
    }
    // If GPS goes quiet for 30 seconds while the page is on screen, restart it.
    const watchdog = setInterval(() => {
      if (sharingRef.current && document.visibilityState === 'visible' && Date.now() - lastFixRef.current > 30000) { lastFixRef.current = Date.now(); startWatch() }
    }, 10000)
    document.addEventListener('visibilitychange', onVis)
    return () => { document.removeEventListener('visibilitychange', onVis); clearInterval(watchdog); if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Route actions ────────────────────────────────────────────── */
  const call = async (key: string, url: string, method: string, body?: any) => {
    setBusy(key); setNotice('')
    try {
      const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) setNotice(d.error ?? 'That did not work — please try again.')
      await loadSession(); await loadStatus()
      return r.ok
    } catch { setNotice('No connection — please try again.'); return false } finally { setBusy('') }
  }
  const startRoute = () => call('start', '/api/routes/sessions', 'POST', { van_id: van.id, date: today })
  const stopAction = (s: any, body: any) => call(`${s.id}`, `/api/routes/sessions/${session.id}/stops/${s.id}`, 'PATCH', body)
  const routeAction = (body: any) => call('route', `/api/routes/sessions/${session.id}`, 'PATCH', body)
  const addStop = async () => {
    if (!newStop.name.trim()) return
    const ok = await call('add', `/api/routes/sessions/${session.id}/stops`, 'POST', { location_name: newStop.name, scheduled_arrival: newStop.time || null })
    if (ok) setNewStop({ name: '', time: '' })
  }
  const setVisibility = async (v: string) => {
    setBusy('vis'); setNotice('')
    const r = await fetch(`/api/tracking/${van.id}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visibility: v }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) setNotice(d.error ?? 'Could not save that setting.')
    setBusy(''); loadStatus()
  }
  const copy = async (what: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(what); setTimeout(() => setCopied(''), 2000) } catch {} }

  const stops = session?.stops ?? []
  const running = session?.status === 'active'
  const paused = running && !!session?.paused_at
  const publicLive = status?.publicState === 'live'
  const trackLink = businessSlug ? `https://www.thefoodtaxi.com/track/${businessSlug}` : null

  return (
    <div style={{ marginBottom: 20 }}>
      {/* ── Is it working? ── */}
      <div style={{ ...card, border: publicLive ? '2px solid #10b981' : '1px solid #e5e7eb' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ width: 12, height: 12, borderRadius: '50%', background: publicLive ? '#10b981' : '#d1d5db', flexShrink: 0, boxShadow: publicLive ? '0 0 8px #10b981' : 'none' }} />
          <div style={{ flex: '1 1 160px', minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 16, color: '#111', overflowWrap: 'anywhere' }}>{van.name || 'Unnamed van'}</div>
            <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
              {status?.lastFix ? <>Last position received <b>{ago(status.lastFix.ageSeconds)}</b>{status.lastFix.accuracy != null ? ` (±${Math.round(status.lastFix.accuracy)} m)` : ''}</> : 'No position received yet'}
            </div>
          </div>
        </div>
        <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: publicLive ? '#ecfdf5' : '#f9fafb', fontSize: 13, color: publicLive ? '#065f46' : '#4b5563', lineHeight: 1.5 }}>
          {!status ? 'Checking…'
            : publicLive ? <><b>Customers can see the van live right now.</b></>
            : status.publicState === 'last_known' ? <><b>Customers see "last known position".</b> No new position has arrived in the last minute.</>
            : <><b>Customers cannot see the van right now</b>{status.publicReason ? ` — ${WHY_HIDDEN[status.publicReason] ?? status.publicReason}.` : '.'}</>}
        </div>
        {trackLink && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 10, fontSize: 12 }}>
            <span style={{ color: '#6b7280' }}>Tracking link to share:</span>
            <a href={trackLink} target="_blank" rel="noopener noreferrer" style={{ color: '#4f46e5', fontWeight: 700, overflowWrap: 'anywhere' }}>{trackLink.replace('https://www.', '')}</a>
            <button onClick={() => copy('link', trackLink)} style={btn()}>{copied === 'link' ? 'Copied ✓' : 'Copy'}</button>
          </div>
        )}
      </div>

      {/* ── Tracking app (recommended) ── */}
      <div style={card}>
        <div style={{ fontWeight: 800, fontSize: 15, color: '#111' }}>📱 Tracking app on the driver's phone <span style={{ fontSize: 11, fontWeight: 800, color: '#059669', background: '#d1fae5', padding: '2px 8px', borderRadius: 8, marginLeft: 4 }}>Recommended</span></div>
        <p style={{ fontSize: 13, color: '#4b5563', lineHeight: 1.55, margin: '8px 0 10px' }}>
          A web page can only send GPS while it is open on screen. A tracking app keeps sending with the phone locked and in your pocket, so customers see the van move for the whole round.
        </p>
        {status?.appAddress ? (
          <>
            <ol style={{ fontSize: 13, color: '#374151', lineHeight: 1.6, margin: '0 0 10px', paddingLeft: 20 }}>
              <li>Install the free app <b>Traccar Client</b> from the App Store or Google Play.</li>
              <li>In the app, set <b>Server URL</b> to this van's private address (below).</li>
              <li>Set location accuracy to <b>High</b> and the interval to <b>10 seconds</b>.</li>
              <li>Allow location <b>"Always"</b> when the phone asks, then switch the service <b>on</b> at the start of the round and <b>off</b> at the end.</li>
            </ol>
            <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', flexWrap: 'wrap' }}>
              <code style={{ flex: '1 1 200px', minWidth: 0, padding: '9px 10px', borderRadius: 9, background: '#f3f4f6', fontSize: 11, color: '#111', overflowWrap: 'anywhere', lineHeight: 1.4 }}>{status.appAddress}</code>
              <button onClick={() => copy('addr', status.appAddress)} style={btn('#111827', '#fff')}>{copied === 'addr' ? 'Copied ✓' : 'Copy address'}</button>
            </div>
            <p style={{ fontSize: 11, color: '#9ca3af', margin: '8px 0 0', lineHeight: 1.5 }}>Keep this address private: anyone who has it can send a position for this van. The app OwnTracks (HTTP mode) works with the same address.</p>
          </>
        ) : status ? (
          <p style={{ fontSize: 13, color: '#b45309', margin: 0 }}>The private address is not available yet (the server is missing its secret key). Use GO LIVE below for now.</p>
        ) : null}
      </div>

      {/* ── Browser GO LIVE ── */}
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 160px', minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: 15, color: '#111' }}>🌐 Or share from this page</div>
            <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
              {sharing ? `Sending — ${sent} position${sent === 1 ? '' : 's'} sent${accuracy != null ? ` · ±${accuracy} m` : ' · getting GPS…'}${failed > 1 ? ' · no signal, retrying' : ''}` : 'Works only while this page stays open and the screen stays on.'}
            </div>
          </div>
          {!sharing
            ? <button onClick={goLive} style={{ padding: '13px 24px', borderRadius: 12, border: 'none', background: 'linear-gradient(135deg,#10b981,#059669)', color: '#fff', fontWeight: 900, fontSize: 15, cursor: 'pointer' }}>🟢 GO LIVE</button>
            : <button onClick={stop} style={{ padding: '13px 24px', borderRadius: 12, border: 'none', background: '#ef4444', color: '#fff', fontWeight: 900, fontSize: 15, cursor: 'pointer' }}>⏹ STOP</button>}
        </div>
        {sharing && <div style={{ fontSize: 12, color: '#b45309', fontWeight: 600, marginTop: 10, lineHeight: 1.5 }}>Keep this page open and on screen. If the phone locks or you open another app, tracking stops until you come back.</div>}
        {gap && <div style={{ fontSize: 12, color: '#991b1b', background: '#fee2e2', borderRadius: 9, padding: '8px 10px', marginTop: 10, lineHeight: 1.5 }}>⚠️ {gap}</div>}
        {error && <div style={{ fontSize: 13, fontWeight: 700, color: '#ef4444', marginTop: 8 }}>⚠️ {error}</div>}
      </div>

      {/* ── Who can see the van ── */}
      <div style={card}>
        <div style={{ fontWeight: 800, fontSize: 15, color: '#111', marginBottom: 8 }}>🔒 Who can see the van</div>
        <select value={status?.visibility ?? 'scheduled'} onChange={e => setVisibility(e.target.value)} disabled={busy === 'vis' || !status}
          style={{ width: '100%', padding: '11px 12px', borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 16, background: '#fff' }}>
          <option value="scheduled">Only around my scheduled hours (recommended)</option>
          <option value="always">Whenever the van is tracking</option>
          <option value="hidden">Never — hide the van's position</option>
        </select>
        <p style={{ fontSize: 12, color: '#6b7280', margin: '8px 0 0', lineHeight: 1.5 }}>
          With the recommended setting, the van's position is never shown outside your working hours, even if tracking is left on — so where the van is kept overnight stays private. Positions older than 15 minutes are never shown.
        </p>
      </div>

      {notice && <div style={{ ...card, background: '#fef3c7', border: '1px solid #fcd34d', color: '#92400e', fontSize: 13, fontWeight: 600 }}>{notice}</div>}

      {/* ── Today's route ── */}
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
          <div style={{ fontWeight: 800, fontSize: 15, color: '#111' }}>🗺️ Today's route</div>
          {running && <span style={{ fontSize: 11, fontWeight: 800, color: paused ? '#92400e' : '#065f46', background: paused ? '#fef3c7' : '#d1fae5', padding: '3px 9px', borderRadius: 8 }}>{paused ? 'PAUSED' : 'RUNNING'}</span>}
        </div>

        {session === undefined ? <div style={{ fontSize: 13, color: '#9ca3af' }}>Loading…</div>
          : !session || session.status !== 'active' ? (
            <>
              <p style={{ fontSize: 13, color: '#4b5563', lineHeight: 1.5, margin: '0 0 10px' }}>
                {session?.status === 'completed' ? 'Today\'s route has been ended.' : 'The route starts by itself when the van begins tracking near its first stop (once your stops have map pins). You can also start it now.'}
              </p>
              <button onClick={startRoute} disabled={busy === 'start'} style={{ ...btn('#111827', '#fff'), padding: '11px 18px', fontSize: 13 }}>{busy === 'start' ? 'Starting…' : session?.status === 'completed' ? 'Restart today\'s route' : 'Start today\'s route'}</button>
            </>
          ) : (
            <>
              {stops.length === 0 && <div style={{ fontSize: 13, color: '#9ca3af', marginBottom: 8 }}>No stops are scheduled today. Add a one-off stop below.</div>}
              {stops.map((s: any, i: number) => {
                const b = busy === String(s.id)
                const label = s.status === 'departed' ? ['Completed', '#6b7280'] : s.status === 'arrived' ? ['Here now', '#16a34a'] : s.status === 'skipped' ? ['Cancelled', '#dc2626'] : ['To come', '#2563eb']
                return (
                  <div key={s.id} style={{ padding: '10px 0', borderTop: i ? '1px solid #f3f4f6' : 'none', opacity: b ? 0.5 : 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 24, height: 24, borderRadius: '50%', background: label[1], color: '#fff', fontSize: 12, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 700, color: '#111', overflowWrap: 'anywhere', textDecoration: s.status === 'skipped' ? 'line-through' : 'none' }}>{s.location_name}</div>
                        <div style={{ fontSize: 11, color: '#6b7280' }}>{s.scheduled_arrival ?? '—'}{s.scheduled_departure ? ` – ${s.scheduled_departure}` : ''}{s.delay_minutes ? ` · running ${s.delay_minutes} min late` : ''}</div>
                      </div>
                      <span style={{ fontSize: 10, fontWeight: 800, color: label[1], border: `1px solid ${label[1]}`, padding: '2px 7px', borderRadius: 8, whiteSpace: 'nowrap' }}>{label[0]}</span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8, paddingLeft: 32 }}>
                      {s.status === 'pending' && <button disabled={b} onClick={() => stopAction(s, { status: 'arrived' })} style={btn('#dcfce7', '#166534')}>Arrived</button>}
                      {s.status === 'arrived' && <button disabled={b} onClick={() => stopAction(s, { status: 'departed' })} style={btn('#e5e7eb', '#111')}>Left</button>}
                      {s.status === 'pending' && <button disabled={b} onClick={() => stopAction(s, { status: 'departed' })} style={btn()}>Mark done</button>}
                      {(s.status === 'pending' || s.status === 'arrived') && <button disabled={b} onClick={() => { if (confirm(`Cancel ${s.location_name} for today? Customers will see it as cancelled.`)) stopAction(s, { status: 'skipped' }) }} style={btn('#fee2e2', '#991b1b')}>Cancel stop</button>}
                      {s.status !== 'pending' && <button disabled={b} onClick={() => stopAction(s, { status: 'pending' })} style={btn()}>Undo</button>}
                      {s.status === 'pending' && (
                        <select value={s.delay_minutes ?? 0} disabled={b} onChange={e => stopAction(s, { delay_minutes: Number(e.target.value) })} aria-label="Running late"
                          style={{ padding: '7px 8px', borderRadius: 9, border: '1px solid #e5e7eb', fontSize: 12, fontWeight: 700, color: '#374151', background: '#fff' }}>
                          {[0, 5, 10, 15, 20, 30, 45, 60].map(m => <option key={m} value={m}>{m ? `${m} min late` : 'On time'}</option>)}
                        </select>
                      )}
                      {s.status === 'pending' && i > 0 && <button disabled={b} onClick={() => stopAction(s, { move: 'up' })} style={btn()} aria-label="Move earlier">▲</button>}
                      {s.status === 'pending' && i < stops.length - 1 && <button disabled={b} onClick={() => stopAction(s, { move: 'down' })} style={btn()} aria-label="Move later">▼</button>}
                    </div>
                  </div>
                )
              })}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, paddingTop: 12, borderTop: '1px solid #f3f4f6' }}>
                <input value={newStop.name} onChange={e => setNewStop(v => ({ ...v, name: e.target.value }))} placeholder="One-off stop name" style={{ flex: '2 1 150px', minWidth: 0, padding: '10px 12px', borderRadius: 9, border: '1px solid #e5e7eb', fontSize: 16 }} />
                <input value={newStop.time} onChange={e => setNewStop(v => ({ ...v, time: e.target.value }))} type="time" aria-label="Arrival time" style={{ flex: '1 1 100px', minWidth: 0, padding: '10px 8px', borderRadius: 9, border: '1px solid #e5e7eb', fontSize: 16 }} />
                <button onClick={addStop} disabled={busy === 'add' || !newStop.name.trim()} style={btn('#eef2ff', '#4338ca')}>+ Add stop</button>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                {!paused
                  ? <button disabled={busy === 'route'} onClick={() => routeAction({ action: 'pause' })} style={btn('#fef3c7', '#92400e')}>⏸ Temporarily unavailable</button>
                  : <button disabled={busy === 'route'} onClick={() => routeAction({ action: 'resume' })} style={btn('#dcfce7', '#166534')}>▶ Resume service</button>}
                <button disabled={busy === 'route'} onClick={() => { if (confirm('Cancel every stop that has not been visited yet? Customers will see them as cancelled.')) routeAction({ action: 'cancel_remaining' }) }} style={btn('#fee2e2', '#991b1b')}>Cancel remaining stops</button>
                <button disabled={busy === 'route'} onClick={() => { if (confirm('End today\'s route?')) routeAction({ status: 'completed' }) }} style={btn()}>End route</button>
              </div>
            </>
          )}
      </div>
    </div>
  )
}
