// @ts-nocheck
'use client'
import { useEffect, useState } from 'react'
import { pushSupported, subscribeToPush } from '@/lib/push/client'

// 🔔 on a stop: "tell me when the van is on its way here, and when it arrives".
// By phone notification (free) or text message (when the van's text alerts are on).
// Which alerts this phone has is remembered on the phone itself.
const STORE = 'ft_stop_alerts' // { [scheduleId]: alertId[] }
const read = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}') } catch { return {} } }
const write = (m: any) => { try { localStorage.setItem(STORE, JSON.stringify(m)) } catch {} }
let configP: Promise<any> | null = null
const config = () => (configP ??= fetch('/api/stop-alerts').then(r => r.json()).catch(() => ({ push: false, sms: false })))

const isIos = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)
const isInstalled = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true)

export function StopAlertBell({ stop, businessId, vanId, vanName }: { stop: { scheduleId: string; name: string; arrive?: string | null }; businessId: string; vanId: string; vanName: string }) {
  const [on, setOn] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const ids = read()[stop.scheduleId] ?? []
    if (!ids.length) return
    setOn(true)
    // Check with the server (an alert can be turned off from a text's link).
    fetch(`/api/stop-alerts?ids=${ids.join(',')}`).then(r => r.json()).then(d => {
      const live = (d.active ?? []).map((a: any) => a.id)
      const m = read(); if (live.length) m[stop.scheduleId] = live; else delete m[stop.scheduleId]; write(m)
      setOn(live.length > 0)
    }).catch(() => {})
  }, [stop.scheduleId])
  return (
    <>
      <button onClick={() => setOpen(true)} aria-label={on ? `Alerts on for ${stop.name}` : `Alert me when the van comes to ${stop.name}`}
        style={{ background: on ? 'rgba(249,115,22,0.18)' : 'none', border: on ? '1px solid rgba(249,115,22,0.5)' : 'none', borderRadius: 99, cursor: 'pointer', fontSize: 14, padding: '3px 6px', lineHeight: 1, flexShrink: 0 }}>
        {on ? '🔔✓' : '🔔'}
      </button>
      {open && <AlertSheet stop={stop} businessId={businessId} vanId={vanId} vanName={vanName} on={on} onClose={() => setOpen(false)} onChange={setOn} />}
    </>
  )
}

function AlertSheet({ stop, businessId, vanId, vanName, on, onClose, onChange }: any) {
  const [cfg, setCfg] = useState<any>(null)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => { config().then(setCfg) }, [])

  const save = (id: string) => { const m = read(); m[stop.scheduleId] = [...new Set([...(m[stop.scheduleId] ?? []), id])]; write(m); onChange(true) }
  const post = async (body: any) => {
    const r = await fetch('/api/stop-alerts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ schedule_id: stop.scheduleId, ...body }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(d.error || 'Something went wrong — please try again.')
    save(d.id); return d
  }
  const viaPush = async () => {
    setBusy('push'); setMsg(null)
    try {
      const sub = await subscribeToPush({ business_id: businessId, van_id: vanId })
      if (!sub.ok) throw new Error(sub.reason === 'denied' ? 'Notifications are blocked for this site. Turn them on in your phone settings, or use a text message instead.' : 'Notifications are not available right now — please try a text message.')
      await post({ endpoint: sub.endpoint })
      setMsg({ ok: true, text: `Done! We'll notify you when ${vanName} is on its way to ${stop.name}, and when it arrives.` })
    } catch (e: any) { setMsg({ ok: false, text: e.message }) }
    setBusy('')
  }
  const viaSms = async () => {
    setBusy('sms'); setMsg(null)
    try { await post({ phone }); setMsg({ ok: true, text: `Done! We'll text you when ${vanName} is on its way to ${stop.name}, and when it arrives. We've sent you a confirmation text.` }) }
    catch (e: any) { setMsg({ ok: false, text: e.message }) }
    setBusy('')
  }
  const turnOff = async () => {
    setBusy('off')
    const ids = read()[stop.scheduleId] ?? []
    await Promise.all(ids.map((id: string) => fetch(`/api/stop-alerts?id=${id}`, { method: 'DELETE' }).catch(() => {})))
    const m = read(); delete m[stop.scheduleId]; write(m); onChange(false); setBusy('')
    setMsg({ ok: true, text: 'Alerts for this stop are off.' })
  }

  const canPush = typeof window !== 'undefined' && pushSupported()
  const iosNeedsInstall = isIos() && !isInstalled() && !canPush
  const btn = (bg: string, fg = '#fff') => ({ width: '100%', padding: '14px', borderRadius: 12, border: 'none', background: bg, color: fg, fontWeight: 800, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit', marginTop: 8 })

  return (
    <div role="dialog" aria-modal="true" onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 480, background: '#0f172a', borderTop: '1px solid #1e293b', borderRadius: '20px 20px 0 0', padding: '18px 18px 28px', color: '#fff', textAlign: 'left', maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 900 }}>🔔 Alert me at {stop.name}</div>
            <div style={{ fontSize: 13, color: '#94a3b8', marginTop: 4, lineHeight: 1.45 }}>
              We'll tell you when {vanName} is <b style={{ color: '#e2e8f0' }}>on its way</b> to this stop{stop.arrive ? ` (due about ${String(stop.arrive).slice(0, 5)})` : ''}, and when it <b style={{ color: '#e2e8f0' }}>arrives</b>.
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', color: '#94a3b8', fontSize: 22, cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>

        {!cfg ? <div style={{ color: '#94a3b8', marginTop: 14 }}>Loading…</div> : (
          <>
            {cfg.push && (canPush ? (
              <button disabled={!!busy} onClick={viaPush} style={btn('linear-gradient(135deg,#f97316,#ea580c)')}>{busy === 'push' ? 'Setting up…' : '🔔 Send me a phone notification'}</button>
            ) : iosNeedsInstall ? (
              <div style={{ marginTop: 12, background: 'rgba(59,130,246,0.12)', border: '1px solid rgba(59,130,246,0.35)', borderRadius: 12, padding: 12, fontSize: 13, color: '#bfdbfe', lineHeight: 1.5 }}>
                <b>Notifications on iPhone:</b> tap the <b>Share</b> button <span aria-hidden>⬆️</span> at the bottom of Safari, choose <b>Add to Home Screen</b>, open FoodTaxi from your Home Screen, then tap 🔔 again.
                {cfg.sms ? ' Or get a text message below.' : ''}
              </div>
            ) : null)}

            {cfg.sms && (
              <div style={{ marginTop: 14 }}>
                <label style={{ fontSize: 13, color: '#cbd5e1', fontWeight: 700 }}>💬 Or text me (UK mobile)</label>
                <input value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="07700 900123"
                  style={{ width: '100%', boxSizing: 'border-box', marginTop: 6, padding: '12px 14px', borderRadius: 12, border: '1px solid #334155', background: '#020617', color: '#fff', fontSize: 16 }} />
                <button disabled={!!busy || phone.replace(/\D/g, '').length < 10} onClick={viaSms} style={{ ...btn('#2563eb'), opacity: phone.replace(/\D/g, '').length < 10 ? 0.5 : 1 }}>{busy === 'sms' ? 'Setting up…' : '💬 Text me'}</button>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 6 }}>Only used for this stop's alerts. Every text has a link to stop them.</div>
              </div>
            )}

            {!cfg.push && !cfg.sms && <div style={{ marginTop: 14, color: '#94a3b8', fontSize: 14 }}>Stop alerts are being switched on — please check back soon.</div>}

            {msg && <div role="status" style={{ marginTop: 12, fontSize: 14, fontWeight: 700, color: msg.ok ? '#86efac' : '#fca5a5', lineHeight: 1.45 }}>{msg.ok ? '✓ ' : '⚠️ '}{msg.text}</div>}

            {on && <button disabled={!!busy} onClick={turnOff} style={btn('transparent', '#fca5a5')}>{busy === 'off' ? 'Turning off…' : '🔕 Turn off alerts for this stop'}</button>}
          </>
        )}
      </div>
    </div>
  )
}
