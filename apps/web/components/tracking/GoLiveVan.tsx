// @ts-nocheck
'use client'
import { useEffect, useRef, useState } from 'react'
import { LiveVanTracker } from '@/components/map/LiveVanTracker'

// Driver-side: GO LIVE streams GPS from this phone every ~5 seconds while the
// page stays open (like Uber driver mode).
export function GoLiveVan({ van }: any) {
  const [live, setLive] = useState(van.tracking_status === 'live')
  const [sharing, setSharing] = useState(false)
  const [pings, setPings] = useState(0)
  const [accuracy, setAccuracy] = useState<number | null>(null)
  const lastAccRef = useRef(99999)
  const [error, setError] = useState('')
  const watchRef = useRef<any>(null)
  const lastSentRef = useRef(0)
  const wakeLockRef = useRef<any>(null)
  const [stops, setStops] = useState<any[]>([])

  // Cheap "sat-nav": today's route session stops in order, with a
  // one-tap hand-off to Google Maps directions for whichever is next —
  // not real turn-by-turn, but enough for a new driver to never wonder
  // "where am I going after this one?".
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10)
    fetch(`/api/routes/sessions?van_id=${van.id}&date=${today}`)
      .then(r => r.json())
      .then(session => setStops(session?.stops ?? []))
      .catch(() => setStops([]))
  }, [van.id])

  const nextStop = stops.find((s: any) => s.status === 'pending')

  const goLive = async () => {
    setError('')
    if (!navigator.geolocation) { setError('This phone does not support GPS in the browser.'); return }
    try {
      await fetch(`/api/tracking/${van.id}/start`, { method: 'POST' })
      // Keep the screen awake while driving mode is on (best effort)
      try { wakeLockRef.current = await (navigator as any).wakeLock?.request?.('screen') } catch {}
      watchRef.current = navigator.geolocation.watchPosition(
        async (pos) => {
          const acc = pos.coords.accuracy ?? 9999
          const now = Date.now()
          // Skip wildly inaccurate fixes (e.g. IP/WiFi guesses that put the van
          // miles away) — including the very first fix, which is often a coarse
          // network-based estimate before GPS locks on. Wait for a real GPS fix
          // (<150m). Never throttle a much-better fix — send it straight away
          // so the pin snaps to truth.
          const throttled = now - lastSentRef.current < 5000
          const bigImprovement = acc < lastAccRef.current - 40
          if (acc > 150) return   // never post a coarse, non-GPS fix
          if (throttled && !bigImprovement) return
          lastSentRef.current = now
          lastAccRef.current = acc
          setAccuracy(Math.round(acc))
          const res = await fetch(`/api/tracking/${van.id}/location`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              heading: pos.coords.heading ?? null,
              speed: pos.coords.speed ?? null,
              accuracy: acc,
            }),
          }).catch(() => null)
          if (res?.ok) setPings(p => p + 1)
        },
        (err) => setError(err.code === 1 ? 'Location permission denied — allow location for this site in your phone settings.' : `GPS error: ${err.message}`),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
      )
      setSharing(true)
      setLive(true)
    } catch (e: any) {
      setError(e.message)
    }
  }

  const stop = async () => {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current)
    watchRef.current = null
    try { await wakeLockRef.current?.release?.() } catch {}
    await fetch(`/api/tracking/${van.id}/stop`, { method: 'POST' }).catch(() => {})
    setSharing(false)
    setLive(false)
  }

  useEffect(() => () => { if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current) }, [])

  return (
    <div style={{ borderRadius:14, background:'#f9fafb', border: sharing ? '2px solid #10b981' : '1px solid #e5e7eb', padding:'16px', marginBottom:12 }}>
      <div style={{ display:'flex', alignItems:'center', gap:14, flexWrap:'wrap' }}>
        <div style={{ width:12, height:12, borderRadius:'50%', background: live ? '#10b981' : '#d1d5db', flexShrink:0, boxShadow: sharing ? '0 0 8px #10b981' : 'none' }} />
        <div style={{ flex:1, minWidth:140 }}>
          <div style={{ fontWeight:800, fontSize:15, color:'#111' }}>{van.name || 'Unnamed Van'}</div>
          <div style={{ fontSize:12, color:'#888', marginTop:2 }}>
            {sharing ? `🛰 Sharing live — ${pings} sent${accuracy != null ? ` · ±${accuracy}m` : ' · getting GPS…'}` : live ? '🟢 Marked live' : '⚫ Offline'}
          </div>
        </div>
        {!sharing ? (
          <button onClick={goLive}
            style={{ padding:'14px 26px', borderRadius:12, border:'none', background:'linear-gradient(135deg,#10b981,#059669)', color:'#fff', fontWeight:900, fontSize:15, cursor:'pointer', boxShadow:'0 2px 10px rgba(16,185,129,0.4)' }}>
            🟢 GO LIVE
          </button>
        ) : (
          <button onClick={stop}
            style={{ padding:'14px 26px', borderRadius:12, border:'none', background:'#ef4444', color:'#fff', fontWeight:900, fontSize:15, cursor:'pointer' }}>
            ⏹ STOP
          </button>
        )}
      </div>
      {sharing && (
        <>
          <div style={{ fontSize:12, color:'#059669', fontWeight:700, marginTop:10 }}>
            📍 Customers can now watch your van move on your page. Keep this page open while trading/driving.
          </div>
          <div style={{ marginTop:10 }}>
            <LiveVanTracker vanId={van.id} vanName={van.name} logo={van.brand?.logo} height="220px" />
          </div>
        </>
      )}
      {error && <div style={{ fontSize:13, fontWeight:700, color:'#ef4444', marginTop:8 }}>⚠️ {error}</div>}
      {stops.length > 0 && (
        <div style={{ marginTop:12, borderTop:'1px solid #e5e7eb', paddingTop:12 }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8, gap:10, flexWrap:'wrap' }}>
            <div style={{ fontSize:12, fontWeight:800, color:'#374151' }}>🗺️ Today's stops</div>
            {nextStop && (
              <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(nextStop.location_name)}`} target="_blank" rel="noopener noreferrer"
                style={{ padding:'6px 12px', borderRadius:8, background:'#eef2ff', border:'1px solid #c7d2fe', color:'#4338ca', fontSize:12, fontWeight:700, textDecoration:'none' }}>
                🧭 Navigate to next stop
              </a>
            )}
          </div>
          {stops.map((s: any, i: number) => (
            <div key={s.id ?? i} style={{ display:'flex', alignItems:'center', gap:8, padding:'5px 0', fontSize:12 }}>
              <span>{s.status === 'departed' ? '✅' : s.status === 'arrived' ? '📍' : '⏳'}</span>
              <span style={{ color: s.status === 'departed' ? '#9ca3af' : '#374151', fontWeight: s.status === 'arrived' ? 800 : 500, textDecoration: s.status === 'departed' ? 'line-through' : 'none' }}>
                {s.location_name}
              </span>
              <span style={{ color:'#9ca3af' }}>{s.scheduled_arrival}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
