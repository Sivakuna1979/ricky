// @ts-nocheck
'use client'
import { useCallback, useEffect, useState } from 'react'

// One tap: "Too busy? Pause online orders" for each van. Customers see that
// the van is busy and can't place online orders until it's back on. A timed
// pause switches itself back on.
const CHOICES = [
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: null, label: 'Until I turn it on' },
]

const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

function VanPause({ van, showName, dark }: { van: { id: string; name: string }; showName: boolean; dark?: boolean }) {
  const [state, setState] = useState<{ paused: boolean; resumeAt: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [now, setNow] = useState(Date.now())

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/vans/${van.id}/ordering`, { cache: 'no-store' })
      if (r.ok) setState(await r.json())
    } catch {}
  }, [van.id])

  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t) }, [load])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(t) }, [])
  // A timed pause ran out while the screen was open: refresh straight away.
  useEffect(() => { if (state?.paused && state.resumeAt && Date.parse(state.resumeAt) <= now) load() }, [now, state, load])

  const set = async (paused: boolean, minutes: number | null = null) => {
    setBusy(true); setErr('')
    try {
      const r = await fetch(`/api/vans/${van.id}/ordering`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paused, minutes }) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || 'Could not change ordering')
      setState(d)
    } catch (e: any) { setErr(e.message || 'Something went wrong — try again') }
    setBusy(false)
  }

  if (!state) return null
  const name = showName ? <b style={{ fontWeight: 900 }}>{van.name}: </b> : null
  const minsLeft = state.resumeAt ? Math.max(1, Math.ceil((Date.parse(state.resumeAt) - now) / 60000)) : null

  if (state.paused) {
    return (
      <div style={{ background: '#fef2f2', border: '2px solid #ef4444', borderRadius: 14, padding: 14 }}>
        <div style={{ fontWeight: 900, fontSize: 16, color: '#b91c1c' }}>⏸️ {name}Online orders PAUSED</div>
        <div style={{ fontSize: 13, color: '#7f1d1d', marginTop: 3, lineHeight: 1.45 }}>
          {state.resumeAt
            ? <>Back on automatically at <b>{clock(state.resumeAt)}</b> (in {minsLeft} min). Customers see that you're busy.</>
            : <>Off until you turn it back on. Customers see that you're busy.</>}
        </div>
        <button disabled={busy} onClick={() => set(false)}
          style={{ marginTop: 10, width: '100%', padding: '14px', borderRadius: 12, border: 'none', background: '#16a34a', color: '#fff', fontWeight: 900, fontSize: 16, cursor: 'pointer', fontFamily: 'inherit', opacity: busy ? 0.6 : 1 }}>
          {busy ? 'Turning on…' : '▶ Take online orders again'}
        </button>
        {err && <div style={{ color: '#b91c1c', fontSize: 12, marginTop: 6 }}>{err}</div>}
      </div>
    )
  }

  return (
    <div style={{ background: dark ? '#111827' : '#fff', border: `1px solid ${dark ? '#1f2937' : '#e5e7eb'}`, borderRadius: 14, padding: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 800, color: dark ? '#e5e7eb' : '#111' }}>
        <span style={{ width: 10, height: 10, borderRadius: 99, background: '#22c55e', boxShadow: '0 0 0 3px rgba(34,197,94,0.2)', flexShrink: 0 }} />
        <span>{name}Taking online orders</span>
      </div>
      <div style={{ fontSize: 12, color: dark ? '#9ca3af' : '#6b7280', margin: '6px 0 8px' }}>Too busy? Pause new online orders with one tap:</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(130px, 46%), 1fr))', gap: 6 }}>
        {CHOICES.map(c => (
          <button key={c.label} disabled={busy} onClick={() => set(true, c.minutes)}
            style={{ padding: '12px 8px', borderRadius: 10, border: '1px solid #fca5a5', background: dark ? 'rgba(239,68,68,0.12)' : '#fff1f2', color: dark ? '#fca5a5' : '#b91c1c', fontWeight: 800, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', opacity: busy ? 0.6 : 1 }}>
            ⏸️ {c.label}
          </button>
        ))}
      </div>
      {err && <div style={{ color: '#b91c1c', fontSize: 12, marginTop: 6 }}>{err}</div>}
    </div>
  )
}

export function OrderingPauseControl({ vans, dark }: { vans: { id: string; name: string }[]; dark?: boolean }) {
  if (!vans?.length) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
      {vans.map(v => <VanPause key={v.id} van={v} showName={vans.length > 1} dark={dark} />)}
    </div>
  )
}
