// @ts-nocheck
'use client'
// Map pins for the weekly schedule's stops. The customer map can only show a
// stop once its position has been confirmed here. "Find on map" looks the
// street up and suggests a spot; the owner checks it, drags the pin if it is
// wrong, and saves. Nothing is saved without that confirmation.
import { useEffect, useRef, useState, useCallback } from 'react'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const btn = (bg = '#f3f4f6', color = '#374151') => ({ padding: '8px 12px', borderRadius: 9, border: 'none', background: bg, color, fontWeight: 700, fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap' as const })

export function StopPins({ vanId }: { vanId: string }) {
  const [stops, setStops] = useState<any[] | null>(null)
  const [day, setDay] = useState<number | null>(null)
  const [editing, setEditing] = useState<any>(null)        // { stop, lat, lng, label, candidates }
  const [busy, setBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [batch, setBatch] = useState<{ done: number; total: number } | null>(null)
  const mapEl = useRef<any>(null)
  const mapRef = useRef<any>(null)
  const markerRef = useRef<any>(null)

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/schedule/stops?van_id=${vanId}`, { cache: 'no-store' })
      const d = await r.json()
      const list = d.stops ?? []
      setStops(list)
      setDay(prev => prev ?? (list.length ? Math.min(...list.map((s: any) => s.day_of_week)) : 0))
    } catch { setStops([]) }
  }, [vanId])
  useEffect(() => { load() }, [load])

  const suggest = async (stop: any) => {
    const r = await fetch('/api/schedule/stops/pin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ van_id: vanId, stop_id: stop.id }) })
    const d = await r.json().catch(() => ({}))
    return (d.candidates ?? []) as any[]
  }

  const find = async (stop: any) => {
    setBusy(stop.id); setNotice('')
    try {
      const candidates = stop.latitude != null ? [] : await suggest(stop)
      const first = candidates[0]
      if (stop.latitude == null && !first) { setNotice(`Could not find "${stop.location_name}" automatically. The map is open below — move it to the right street and tap where the van parks, then tap "Save pin".`); setEditing({ stop, lat: null, lng: null, label: 'No pin yet — tap the map where the van parks.', candidates: [] }) }
      else setEditing({ stop, lat: stop.latitude ?? first.lat, lng: stop.longitude ?? first.lng, label: stop.latitude != null ? 'Saved position' : first.label, candidates })
    } finally { setBusy('') }
  }

  const save = async (stop: any, lat: number, lng: number) => {
    const r = await fetch('/api/schedule/stops/pin', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ van_id: vanId, stop_id: stop.id, latitude: lat, longitude: lng }) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) { setNotice(d.error ?? 'Could not save the pin.'); return false }
    return true
  }

  const confirmPin = async () => {
    if (!editing || editing.lat == null) return
    setBusy('save')
    const ok = await save(editing.stop, editing.lat, editing.lng)
    setBusy('')
    if (ok) { setEditing(null); setNotice(''); load() }
  }

  const removePin = async (stop: any) => {
    setBusy(stop.id)
    await fetch('/api/schedule/stops/pin', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ van_id: vanId, stop_id: stop.id, clear: true }) })
    setBusy(''); setEditing(null); load()
  }

  // The editing map
  useEffect(() => {
    if (!editing || !mapEl.current) return
    let cancelled = false
    import('leaflet').then((L) => {
      if (cancelled || !mapEl.current) return
      if (!document.getElementById('leaflet-css')) {
        const link = document.createElement('link'); link.id = 'leaflet-css'; link.rel = 'stylesheet'
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(link)
      }
      mapRef.current?.remove?.()
      const pinned = (stops ?? []).filter(s => s.latitude != null)
      const start = editing.lat != null ? [editing.lat, editing.lng] : pinned.length ? [pinned[0].latitude, pinned[0].longitude] : [51.0, -0.45]
      const map = L.map(mapEl.current, { zoomControl: true }).setView(start, editing.lat != null ? 17 : 13)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, detectRetina: true, attribution: '© OpenStreetMap contributors' }).addTo(map)
      const icon = L.divIcon({ className: '', html: '<div style="font-size:34px;line-height:1;filter:drop-shadow(0 2px 3px rgba(0,0,0,.5))">📍</div>', iconSize: [34, 34], iconAnchor: [17, 32] })
      const place = (lat: number, lng: number) => {
        if (!markerRef.current) {
          markerRef.current = L.marker([lat, lng], { icon, draggable: true }).addTo(map)
          markerRef.current.on('dragend', () => { const p = markerRef.current.getLatLng(); setEditing((e: any) => e && ({ ...e, lat: p.lat, lng: p.lng, label: 'Position you chose' })) })
        } else markerRef.current.setLatLng([lat, lng])
      }
      markerRef.current = null
      if (editing.lat != null) place(editing.lat, editing.lng)
      map.on('click', (ev: any) => { place(ev.latlng.lat, ev.latlng.lng); setEditing((e: any) => e && ({ ...e, lat: ev.latlng.lat, lng: ev.latlng.lng, label: 'Position you chose' })) })
      mapRef.current = map
      setTimeout(() => map.invalidateSize(), 80)
    })
    return () => { cancelled = true }
  }, [editing?.stop?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { mapRef.current?.remove?.(); mapRef.current = null }, [])

  // "Find all": look every unpinned stop up, one a second (the map service's
  // limit), and open each for the owner to check. Suggestions are not saved
  // on their own — each one still needs "Save pin".
  const findAllForDay = async () => {
    const todo = (stops ?? []).filter(s => s.day_of_week === day && s.latitude == null)
    if (!todo.length) return
    setBatch({ done: 0, total: todo.length }); setNotice('')
    const found: any[] = []
    for (let i = 0; i < todo.length; i++) {
      try { const c = await suggest(todo[i]); if (c[0]) found.push({ stop: todo[i], c: c[0] }) } catch {}
      setBatch({ done: i + 1, total: todo.length })
      await new Promise(r => setTimeout(r, 1100))
    }
    setBatch(null)
    setSuggested(Object.fromEntries(found.map(f => [f.stop.id, f.c])))
    setNotice(found.length ? `Found ${found.length} of ${todo.length}. Check each one on the map and tap "Save pin".` : 'None of those stops could be found automatically. Tap "Find on map" on a stop, then tap the map where the van parks.')
  }
  const [suggested, setSuggested] = useState<Record<string, any>>({})

  if (!stops) return null
  const days = [...new Set(stops.map(s => s.day_of_week))].sort()
  const dayStops = stops.filter(s => s.day_of_week === day).sort((a, b) => String(a.arrival_time).localeCompare(String(b.arrival_time)))
  const pinnedCount = stops.filter(s => s.latitude != null).length

  return (
    <div style={{ borderRadius: 14, background: '#fff', border: '1px solid #e5e7eb', padding: 16, marginBottom: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ fontWeight: 800, fontSize: 15, color: '#111' }}>📍 Stop pins on the customer map</div>
        <span style={{ fontSize: 12, fontWeight: 800, color: pinnedCount === stops.length && stops.length ? '#065f46' : '#92400e', background: pinnedCount === stops.length && stops.length ? '#d1fae5' : '#fef3c7', padding: '3px 9px', borderRadius: 8 }}>{pinnedCount} of {stops.length} pinned</span>
      </div>
      <p style={{ fontSize: 13, color: '#4b5563', lineHeight: 1.5, margin: '8px 0 12px' }}>
        A stop appears on the customer map, and the van can tick it off automatically, once you have confirmed where it is. Find each stop, check the pin is in the right place, and save.
      </p>
      {stops.length === 0 ? <div style={{ fontSize: 13, color: '#9ca3af' }}>Add your stops in Schedule first.</div> : (
        <>
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 8 }}>
            {days.map(d => {
              const n = stops.filter(s => s.day_of_week === d)
              const p = n.filter(s => s.latitude != null).length
              return <button key={d} onClick={() => { setDay(d); setEditing(null) }} style={{ ...btn(day === d ? '#111827' : '#f3f4f6', day === d ? '#fff' : '#374151'), flexShrink: 0 }}>{DAYS[d].slice(0, 3)} {p}/{n.length}</button>
            })}
          </div>
          {dayStops.some(s => s.latitude == null) && (
            <button onClick={findAllForDay} disabled={!!batch} style={{ ...btn('#eef2ff', '#4338ca'), marginBottom: 8 }}>
              {batch ? `Looking up ${batch.done} of ${batch.total}…` : `🔎 Find all ${DAYS[day ?? 0]} stops`}
            </button>
          )}
          {notice && <div style={{ fontSize: 12, color: '#92400e', background: '#fef3c7', borderRadius: 9, padding: '8px 10px', marginBottom: 8, lineHeight: 1.5 }}>{notice}</div>}

          {dayStops.map((s, i) => {
            const open = editing?.stop?.id === s.id
            const sug = suggested[s.id]
            return (
              <div key={s.id} style={{ padding: '10px 0', borderTop: '1px solid #f3f4f6' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ width: 24, height: 24, borderRadius: '50%', background: s.latitude != null ? '#16a34a' : '#d1d5db', color: '#fff', fontSize: 12, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + 1}</span>
                  <div style={{ flex: '1 1 130px', minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#111', overflowWrap: 'anywhere' }}>{s.location_name}</div>
                    <div style={{ fontSize: 11, color: '#6b7280' }}>{[s.notes, s.arrival_time].filter(Boolean).join(' · ')} · {s.latitude != null ? 'Pinned ✓' : sug ? 'Found — needs checking' : 'No pin yet'}</div>
                  </div>
                  {!open && <button disabled={busy === s.id} onClick={() => (sug && s.latitude == null ? setEditing({ stop: s, lat: sug.lat, lng: sug.lng, label: sug.label, candidates: [sug] }) : find(s))} style={btn(s.latitude != null ? '#f3f4f6' : '#111827', s.latitude != null ? '#374151' : '#fff')}>{busy === s.id ? 'Looking…' : s.latitude != null ? 'Check / move' : sug ? 'Check pin' : 'Find on map'}</button>}
                </div>
                {open && (
                  <div style={{ marginTop: 10 }}>
                    {editing.label && <div style={{ fontSize: 12, color: '#374151', marginBottom: 6, lineHeight: 1.4 }}>{editing.lat != null ? '📍 ' : ''}{editing.label}</div>}
                    {editing.candidates?.length > 1 && (
                      <select onChange={e => { const c = editing.candidates[Number(e.target.value)]; setEditing((x: any) => ({ ...x, lat: c.lat, lng: c.lng, label: c.label })); mapRef.current?.setView([c.lat, c.lng], 17); markerRef.current?.setLatLng([c.lat, c.lng]) }}
                        style={{ width: '100%', padding: '9px 10px', borderRadius: 9, border: '1px solid #e5e7eb', fontSize: 14, marginBottom: 8, background: '#fff' }}>
                        {editing.candidates.map((c: any, k: number) => <option key={k} value={k}>{c.label}</option>)}
                      </select>
                    )}
                    <div ref={mapEl} style={{ height: 260, borderRadius: 12, overflow: 'hidden', border: '1px solid #e5e7eb' }} />
                    <div style={{ fontSize: 11, color: '#6b7280', margin: '6px 0 8px', lineHeight: 1.45 }}>Drag the pin, or tap the map, to put it exactly where the van parks.</div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button onClick={confirmPin} disabled={busy === 'save' || editing.lat == null} style={{ ...btn('#16a34a', '#fff'), padding: '10px 16px', fontSize: 13 }}>{busy === 'save' ? 'Saving…' : 'Save pin'}</button>
                      <button onClick={() => setEditing(null)} style={btn()}>Close</button>
                      {s.latitude != null && <button onClick={() => removePin(s)} style={btn('#fee2e2', '#991b1b')}>Remove pin</button>}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </>
      )}
    </div>
  )
}
