// @ts-nocheck
'use client'
// The customer's live route map: the van's real position (only when the
// server says it may be shown), today's numbered stops with their status, the
// road line between them, the next stop and its estimated arrival, and the
// route for other days. All data comes from /api/track/<slug>; nothing here
// invents a position, a status or a time.
import { useEffect, useMemo, useRef, useState, useCallback } from 'react'

const POLL_MS = 5000
const FULL_REFRESH_MS = 60000

const STATUS = {
  completed: { label: 'Completed', color: '#6b7280', glyph: '✓' },
  current:   { label: 'Van is here', color: '#16a34a', glyph: '●' },
  next:      { label: 'Next stop', color: '#f97316', glyph: '➜' },
  upcoming:  { label: 'Upcoming', color: '#2563eb', glyph: '' },
  cancelled: { label: 'Cancelled', color: '#dc2626', glyph: '✕' },
}

// Timetable-only labels, used when no route is running. They say what the
// timetable says, never that the van is (or was) actually there.
const SCHED = {
  passed: { label: 'Time passed', color: '#6b7280', glyph: '' },
  now:    { label: 'Scheduled now', color: '#f59e0b', glyph: '' },
}

const CLOSED_ST = { label: 'Closed', color: '#dc2626', glyph: '✕' }
const stFor = (s) => s.order?.block === 'closed_day' ? CLOSED_ST
  : s.status === 'upcoming' && s.sched === 'passed' ? SCHED.passed
  : s.status === 'upcoming' && s.sched === 'now' ? SCHED.now
  : STATUS[s.status] ?? STATUS.upcoming

const OFF_TEXT = {
  outside_hours: 'Live tracking starts about 90 minutes before the first stop.',
  no_service_today: 'No service today.',
  no_signal: 'The van is not sending its position at the moment. Times shown are the scheduled times.',
  stale: 'The van is not sending its position at the moment. Times shown are the scheduled times.',
  paused: 'Service is paused for a short while. The van will be back shortly.',
  hidden: 'Live position is switched off for this van.',
  future_date: 'This is the planned route. Live tracking is only available on the day.',
  closed: 'The van is not operating on this date.',
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function directionsUrl(lat, lng) {
  const apple = typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document
  return apple ? `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=d` : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`
}

function clock(iso) {
  try { return new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', second: '2-digit' }) } catch { return '' }
}

function stopPinHtml(s) {
  const st = stFor(s)
  const big = s.status === 'current' || s.status === 'next'
  const size = big ? 34 : 28
  return `<div class="lrt-pin${s.status === 'current' ? ' lrt-pin-current' : ''}" style="width:${size}px;height:${size}px;background:${st.color};font-size:${big ? 15 : 13}px;${s.status === 'cancelled' ? 'opacity:.85;' : ''}">`
    + `<span${s.status === 'cancelled' ? ' style="text-decoration:line-through"' : ''}>${s.n}</span>`
    + (st.glyph ? `<i>${st.glyph}</i>` : '') + `</div>`
}

function stopPopupHtml(s, etaNote) {
  const st = stFor(s)
  const eta = s.etaHm
    ? `<div class="lrt-pop-row"><b>Estimated arrival ${esc(s.etaHm)}</b><br><small>${s.etaBasis === 'driving' ? 'Driving-time estimate, no live traffic' : 'Scheduled time adjusted for the current delay'}</small></div>`
    : ''
  return `<div class="lrt-pop">
    <div class="lrt-pop-tag" style="color:${st.color}">Stop ${s.n} · ${esc(st.label.toUpperCase())}</div>
    <div class="lrt-pop-name">${esc(s.name)}</div>
    ${s.village ? `<div class="lrt-pop-sub">${esc(s.village)}</div>` : ''}
    <div class="lrt-pop-row">Arrives <b>${esc(s.arrive ?? '—')}</b> · Leaves <b>${esc(s.depart ?? '—')}</b></div>
    ${s.order?.block === 'closed_day' ? '<div class="lrt-pop-row" style="color:#dc2626;font-weight:800">The van is closed on this date</div>' : s.status === 'cancelled' ? '<div class="lrt-pop-row" style="color:#dc2626;font-weight:800">This stop is cancelled today</div>' : eta}
    ${s.lat != null && s.status !== 'cancelled' ? `<a class="lrt-pop-btn" href="${directionsUrl(s.lat, s.lng)}" target="_blank" rel="noopener">🧭 Directions to this stop</a>` : ''}
  </div>`
}

// onOrder(stop, snap): the page handles "Order for this stop" itself (the van
// page opens its own menu with the stop chosen). orderLinkBase: a page to send
// people to instead, with ?stop=&date= added (the standalone tracking page
// sends them to the van page). With neither, no Order buttons are shown.
// selectedStopId/selectedDate highlight the stop the customer has already
// chosen; onSnapshot hands every fresh snapshot to the page (closures arrive
// here within seconds of being published); renderStopExtra adds the page's own
// control to a stop row.
export function LiveRouteTracker({ slug, logoUrl, height = 'min(62vh, 480px)', startOpen = false, onOrder = null, orderLinkBase = null, selectedStopId = null, selectedDate = null, onSnapshot = null, renderStopExtra = null }: any) {
  const [snap, setSnap] = useState<any>(null)
  const [date, setDate] = useState<string | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const [follow, setFollow] = useState(true)
  const [listOpen, setListOpen] = useState(startOpen)
  const [me, setMe] = useState<any>(null)
  const [meError, setMeError] = useState('')
  const [, setTick] = useState(0)

  const mapEl = useRef<any>(null)
  const mapRef = useRef<any>(null)
  const LRef = useRef<any>(null)
  const [mapReady, setMapReady] = useState(false)
  const vanMarker = useRef<any>(null)
  const vanAnim = useRef<any>(null)
  const meMarker = useRef<any>(null)
  const stopLayer = useRef<any>(null)
  const stopMarkers = useRef<Record<string, any>>({})
  const routeLine = useRef<any>(null)
  const routeRef = useRef<any>(null)
  const followRef = useRef(true)
  const programmatic = useRef(false)
  const fittedFor = useRef<string | null>(null)
  const failures = useRef(0)
  const lastFull = useRef(0)
  const statusSig = useRef('')

  useEffect(() => { followRef.current = follow }, [follow])

  /* ── Data ─────────────────────────────────────────────────────── */
  const load = useCallback(async (full: boolean, forDate?: string | null) => {
    const d = forDate === undefined ? date : forDate
    try {
      const qs = new URLSearchParams()
      if (d) qs.set('date', d)
      if (!full) qs.set('lite', '1')
      const res = await fetch(`/api/track/${encodeURIComponent(slug)}?${qs}`, { cache: 'no-store' })
      if (!res.ok) throw new Error(String(res.status))
      const data = await res.json()
      failures.current = 0
      setReconnecting(false)
      setLoadError(false)
      if (full) { routeRef.current = data.route ?? null; lastFull.current = Date.now() }
      // A change in what the stops are doing (one completed, one cancelled)
      // changes the road line too — fetch it again.
      const sig = (data.stops ?? []).map(s => `${s.key}:${s.status}`).join('|')
      if (!full && statusSig.current && sig !== statusSig.current) setTimeout(() => load(true, d), 0)
      statusSig.current = sig
      setSnap(data)
      try { onSnapshot?.(data) } catch {}
    } catch {
      failures.current += 1
      if (failures.current >= 2) setReconnecting(true)
      if (!snap) setLoadError(true)
    }
  }, [slug, date]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { statusSig.current = ''; fittedFor.current = null; load(true) }, [slug, date]) // eslint-disable-line react-hooks/exhaustive-deps

  // Poll while the page is visible; pick up straight away when it comes back
  // (phone unlocked, tab reopened, signal returned).
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible') return
      // Back off a little while the connection is failing.
      if (failures.current > 3 && Math.random() < 0.5) return
      load(Date.now() - lastFull.current > FULL_REFRESH_MS)
    }
    const t = setInterval(tick, POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') load(true) }
    const onOnline = () => load(true)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', onOnline) }
  }, [load])

  // Keeps "updated 8s ago" counting between polls.
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 1000); return () => clearInterval(t) }, [])

  const tracking = snap?.tracking ?? { state: 'off' }
  const stops = useMemo(() => snap?.stops ?? [], [snap])
  const pinned = useMemo(() => stops.filter(s => s.lat != null), [stops])
  const hasPosition = tracking.state === 'live' || tracking.state === 'last_known'
  const showMap = pinned.length > 0 || hasPosition

  /* ── Map ──────────────────────────────────────────────────────── */
  useEffect(() => {
    if (!showMap || mapRef.current || !mapEl.current) return
    let cancelled = false
    import('leaflet').then((L) => {
      if (cancelled || mapRef.current || !mapEl.current) return
      if (!document.getElementById('leaflet-css')) {
        const link = document.createElement('link')
        link.id = 'leaflet-css'; link.rel = 'stylesheet'
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
        document.head.appendChild(link)
      }
      LRef.current = L
      const map = L.map(mapEl.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: true })
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, detectRetina: true, attribution: '© OpenStreetMap contributors' }).addTo(map)
      map.setView([51.5, -0.12], 12)
      stopLayer.current = L.layerGroup().addTo(map)
      // The customer moving the map pauses auto-follow so the map never fights
      // their fingers. Our own pans set `programmatic` first.
      const userMoved = () => { if (!programmatic.current && followRef.current) setFollow(false) }
      map.on('dragstart', userMoved)
      map.on('zoomstart', userMoved)
      map.on('moveend', () => { programmatic.current = false })
      mapRef.current = map
      setMapReady(true)
    })
    return () => { cancelled = true }
  }, [showMap])

  useEffect(() => () => { if (vanAnim.current) cancelAnimationFrame(vanAnim.current); mapRef.current?.remove?.(); mapRef.current = null }, [])

  const moveMap = (fn) => { programmatic.current = true; fn(); setTimeout(() => { programmatic.current = false }, 1200) }

  // Stops and the road line
  useEffect(() => {
    const L = LRef.current, map = mapRef.current
    if (!mapReady || !L || !map) return
    stopLayer.current.clearLayers()
    stopMarkers.current = {}
    for (const s of pinned) {
      const big = s.status === 'current' || s.status === 'next'
      const size = big ? 34 : 28
      const icon = L.divIcon({ className: '', html: stopPinHtml(s), iconSize: [size, size], iconAnchor: [size / 2, size / 2], popupAnchor: [0, -size / 2] })
      const m = L.marker([s.lat, s.lng], { icon, zIndexOffset: big ? 500 : s.status === 'completed' || s.status === 'cancelled' ? 0 : 200, title: `Stop ${s.n}: ${s.name} — ${stFor(s).label}`, alt: `Stop ${s.n}: ${s.name}` })
        .bindPopup(stopPopupHtml(s, snap?.etaNote), { maxWidth: 260 })
      m.addTo(stopLayer.current)
      stopMarkers.current[s.key] = m
    }
    if (routeLine.current) { routeLine.current.remove(); routeLine.current = null }
    const coords = routeRef.current?.coordinates
    if (coords?.length > 1) routeLine.current = L.polyline(coords, { color: '#2563eb', weight: 5, opacity: 0.75, lineJoin: 'round' }).addTo(map)
  }, [mapReady, pinned, snap?.route, snap?.etaNote])

  // The van: glide to each new position rather than jumping or redrawing.
  useEffect(() => {
    const L = LRef.current, map = mapRef.current
    if (!mapReady || !L || !map) return
    if (!hasPosition) {
      if (vanMarker.current) { vanMarker.current.remove(); vanMarker.current = null }
      return
    }
    const live = tracking.state === 'live'
    const html = `<div class="lrt-van${live ? ' lrt-van-live' : ''}">${logoUrl ? `<img src="${esc(logoUrl)}" alt="" onerror="this.replaceWith(document.createTextNode('🚐'))"/>` : '🚐'}</div>`
      + `<div class="lrt-van-tag" style="background:${live ? '#16a34a' : '#6b7280'}">${live ? 'LIVE' : 'LAST SEEN ' + esc(clock(tracking.updatedAt).slice(0, 5))}</div>`
    const icon = L.divIcon({ className: '', html, iconSize: [52, 70], iconAnchor: [26, 26] })
    const target = [tracking.lat, tracking.lng]
    if (!vanMarker.current) {
      vanMarker.current = L.marker(target, { icon, zIndexOffset: 2000, title: live ? 'The van, live' : 'The van, last known position', alt: 'Van' }).addTo(map)
    } else {
      vanMarker.current.setIcon(icon)
      const from = vanMarker.current.getLatLng()
      if (vanAnim.current) cancelAnimationFrame(vanAnim.current)
      const start = performance.now(), dur = 1100
      const step = (now) => {
        const k = Math.min(1, (now - start) / dur), e = k * (2 - k)
        vanMarker.current?.setLatLng([from.lat + (target[0] - from.lat) * e, from.lng + (target[1] - from.lng) * e])
        if (k < 1) vanAnim.current = requestAnimationFrame(step)
      }
      vanAnim.current = requestAnimationFrame(step)
    }
    if (live && followRef.current && fittedFor.current) moveMap(() => map.panTo(target, { animate: true, duration: 0.9 }))
  }, [mapReady, hasPosition, tracking.state, tracking.lat, tracking.lng, tracking.updatedAt, logoUrl])

  // First view for this day: the van and the whole route, at street level.
  const fitAll = useCallback((includeVan = true) => {
    const L = LRef.current, map = mapRef.current
    if (!L || !map) return
    const pts = pinned.map(s => [s.lat, s.lng])
    if (includeVan && hasPosition) pts.push([tracking.lat, tracking.lng])
    if (!pts.length) return
    moveMap(() => {
      if (pts.length === 1) map.setView(pts[0], 16)
      else map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 16 })
    })
  }, [pinned, hasPosition, tracking.lat, tracking.lng])

  useEffect(() => {
    if (!mapReady || !snap || fittedFor.current === snap.date) return
    if (!pinned.length && !hasPosition) return
    fittedFor.current = snap.date
    setTimeout(() => { mapRef.current?.invalidateSize(); fitAll(true) }, 60)
  }, [mapReady, snap, pinned.length, hasPosition, fitAll])

  /* ── Controls ─────────────────────────────────────────────────── */
  const followVan = () => {
    setFollow(true)
    if (hasPosition && mapRef.current) moveMap(() => mapRef.current.setView([tracking.lat, tracking.lng], Math.max(mapRef.current.getZoom(), 15), { animate: true }))
  }
  const fullRoute = () => { setFollow(false); fitAll(true) }
  const findMe = () => {
    setMeError('')
    if (!navigator.geolocation) { setMeError('This browser cannot share your location.'); return }
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const pos = { lat: p.coords.latitude, lng: p.coords.longitude }
        setMe(pos); setFollow(false)
        const L = LRef.current, map = mapRef.current
        if (!L || !map) return
        if (!meMarker.current) meMarker.current = L.marker([pos.lat, pos.lng], { icon: L.divIcon({ className: '', html: '<div class="lrt-me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 1500, title: 'You are here', alt: 'You' }).addTo(map).bindPopup('You are here')
        else meMarker.current.setLatLng([pos.lat, pos.lng])
        const pts = [[pos.lat, pos.lng]]
        if (hasPosition) pts.push([tracking.lat, tracking.lng])
        else { const n = stops.find(s => s.status === 'next' && s.lat != null) ?? pinned[0]; if (n) pts.push([n.lat, n.lng]) }
        moveMap(() => (pts.length > 1 ? map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 }) : map.setView(pts[0], 16)))
      },
      (err) => setMeError(err.code === 1 ? 'Location permission was refused. Allow location for this site to use Find me.' : 'Could not get your location. Please try again.'),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    )
  }
  const focusStop = (s) => {
    if (s.lat == null || !mapRef.current) return
    setFollow(false)
    moveMap(() => mapRef.current.setView([s.lat, s.lng], Math.max(mapRef.current.getZoom(), 16), { animate: true }))
    setTimeout(() => stopMarkers.current[s.key]?.openPopup(), 350)
    mapEl.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  /* ── Render ───────────────────────────────────────────────────── */
  if (!snap) {
    return (
      <div className="lrt-card" style={{ padding: 22, textAlign: 'center', color: '#9ca3af', fontSize: 14 }}>
        <style dangerouslySetInnerHTML={{ __html: CSS }} />
        {loadError ? 'Tracking is not available right now. Please try again in a moment.' : 'Loading the route…'}
      </div>
    )
  }
  if (!snap.van) return null

  const current = stops.find(s => s.status === 'current')
  const next = stops.find(s => s.status === 'next')
  const progress = snap.progress ?? {}
  const live = tracking.state === 'live'
  const age = hasPosition ? Math.max(0, Math.round((Date.now() - new Date(tracking.updatedAt).getTime()) / 1000)) : null
  const ageText = age == null ? '' : age < 60 ? `${age}s ago` : `${Math.floor(age / 60)} min ago`
  const closure = snap.closure ?? null
  const title = closure ? closure.title : live ? 'Van tracking — LIVE' : tracking.state === 'last_known' ? 'Last known position' : snap.isToday ? 'Not tracking right now' : 'Planned route'
  const titleColor = closure ? '#f87171' : live ? '#4ade80' : tracking.state === 'last_known' ? '#fbbf24' : '#9ca3af'
  const noService = stops.length === 0
  // No route running: fall back to the timetable (today by the clock, another day from the top).
  const planned = !snap.routeRunning && !current && !next && !noService && !snap.closure
  const clocked = stops.some(s => s.sched)
  const schedNow = planned ? stops.find(s => s.sched === 'now') : null
  const schedNext = planned ? (clocked ? stops.find(s => s.sched === 'later') : stops.find(s => s.status !== 'cancelled')) : null
  const anyPassed = stops.some(s => s.sched === 'passed')
  const activeStops = stops.filter(s => s.status !== 'cancelled')
  const positionN = progress.currentN ?? (progress.nextN != null ? progress.nextN : null)
  const pct = activeStops.length ? Math.round((progress.completed / activeStops.length) * 100) : 0
  const directionsTarget = live ? { lat: tracking.lat, lng: tracking.lng, label: 'Directions to the van' }
    : (current ?? next)?.lat != null ? { lat: (current ?? next).lat, lng: (current ?? next).lng, label: `Directions to ${current ? 'the current' : 'the next'} stop` }
    : (schedNow ?? schedNext)?.lat != null ? { lat: (schedNow ?? schedNext).lat, lng: (schedNow ?? schedNext).lng, label: `Directions to the ${schedNow ? 'scheduled' : 'next scheduled'} stop` } : null

  return (
    <div className="lrt">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />

      {/* Day selector */}
      <div className="lrt-days" role="tablist" aria-label="Choose a day">
        {(snap.days ?? []).map(d => (
          <button key={d.date} role="tab" aria-selected={d.date === snap.date} onClick={() => { setDate(d.date === snap.days[0].date ? null : d.date); setFollow(true) }}
            className={`lrt-day${d.date === snap.date ? ' lrt-day-on' : ''}${d.hasService ? '' : ' lrt-day-off'}`}>
            <b>{d.label}</b><span style={d.closed ? { color: '#f87171', fontWeight: 800 } : undefined}>{d.date.slice(8)}/{d.date.slice(5, 7)}{d.closed ? ' · CLOSED' : d.hasService ? '' : ' · no service'}</span>
          </button>
        ))}
      </div>

      {/* Status panel */}
      <div className="lrt-card lrt-panel" aria-live="polite">
        <div className="lrt-head">
          <span className={`lrt-dot${live ? ' lrt-dot-live' : ''}`} style={{ background: titleColor }} />
          <span className="lrt-title" style={{ color: titleColor }}>{closure ? '🔴' : '🚐'} {title}</span>
          {reconnecting && <span className="lrt-recon">Reconnecting…</span>}
        </div>
        {closure && (
          <div className="lrt-closure" role="status">
            <p>{closure.message}</p>
            {closure.reason && <small>Reason: {closure.reason}</small>}
            {closure.start_date !== closure.end_date && <small>Closed {closure.rangeTitle.replace('CLOSED — ', '').toLowerCase().replace(/\b([a-z])/g, m => m.toUpperCase()).replace(' To ', ' to ')}.</small>}
            <small>Online ordering is not available for this date. Choose another day above.</small>
          </div>
        )}
        {!closure && !hasPosition && !noService && <div className="lrt-note">{planned && clocked && !schedNow && !schedNext ? "Today's scheduled stops have finished." : OFF_TEXT[tracking.reason] ?? OFF_TEXT.no_signal}</div>}
        {tracking.state === 'last_known' && <div className="lrt-note">The van stopped sending its position {ageText}. This is where it was last seen, not necessarily where it is now.</div>}

        {noService ? (
          <div className="lrt-note" style={{ fontSize: 14 }}>No stops are scheduled for {snap.dayName}. Choose another day above.</div>
        ) : closure ? null : (
          <>
            <div className="lrt-grid">
              {current && <div><span>Current stop</span><b>{current.n}. {current.name}{current.village ? `, ${current.village}` : ''}</b></div>}
              {next && <div><span>Next stop</span><b>{next.n}. {next.name}{next.village ? `, ${next.village}` : ''}</b></div>}
              {next && <div><span>Scheduled arrival</span><b>{next.arrive ?? '—'}</b></div>}
              {/* No route running: the timetable only, and labelled as such. */}
              {planned && schedNow && <div><span>Scheduled now</span><b>{schedNow.n}. {schedNow.name}{schedNow.village ? `, ${schedNow.village}` : ''}</b></div>}
              {planned && schedNow && <div><span>Scheduled there</span><b>{schedNow.arrive ?? '—'} – {schedNow.depart ?? '—'}</b></div>}
              {planned && schedNext && <div><span>{anyPassed || schedNow ? 'Next scheduled stop' : 'First stop'}</span><b>{schedNext.n}. {schedNext.name}{schedNext.village ? `, ${schedNext.village}` : ''}</b></div>}
              {planned && schedNext && <div><span>Scheduled arrival</span><b>{schedNext.arrive ?? '—'}</b></div>}
              {planned && !schedNow && !schedNext && <div><span>Today's route</span><b>The last scheduled stop has finished</b></div>}
              {next && (
                <div>
                  <span>Estimated arrival</span>
                  {next.etaHm
                    ? <b style={{ color: '#fdba74' }}>{next.etaHm} <small>{next.etaBasis === 'driving' ? 'driving-time estimate' : 'schedule + delay'}</small></b>
                    : <b style={{ color: '#9ca3af', fontWeight: 600 }}>Not available — see scheduled time</b>}
                </div>
              )}
              {hasPosition && <div><span>GPS updated</span><b>{clock(tracking.updatedAt)} <small>{ageText}</small></b></div>}
            </div>
            {next?.etaBasis === 'driving' && <div className="lrt-fine">{snap.etaNote}</div>}

            {/* Route progress */}
            <div className="lrt-progress">
              <div className="lrt-progress-top">
                <b>{snap.dayName} route{snap.routeRunning && positionN ? ` — Stop ${positionN} of ${stops.length}` : ` — ${stops.length} stop${stops.length === 1 ? '' : 's'}`}</b>
                {progress.finished && <span style={{ color: '#4ade80' }}>Finished for today</span>}
              </div>
              {snap.routeRunning && (
                <>
                  <div className="lrt-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
                  <div className="lrt-progress-sub">Completed {progress.completed} · Remaining {progress.remaining}{progress.cancelled ? ` · Cancelled ${progress.cancelled}` : ''}</div>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Map */}
      {showMap ? (
        <div className="lrt-card lrt-mapcard">
          <div ref={mapEl} className="lrt-map" style={{ height }} aria-label="Map of the van and today's stops" />
          <div className="lrt-controls">
            <button onClick={followVan} disabled={!hasPosition} className={follow && hasPosition ? 'lrt-on' : ''} aria-pressed={follow && hasPosition}>🎯 Follow van</button>
            <button onClick={fullRoute} disabled={!pinned.length}>🗺 Full route</button>
            <button onClick={findMe}>📍 Find me</button>
          </div>
          {directionsTarget && (
            <a className="lrt-directions" href={directionsUrl(directionsTarget.lat, directionsTarget.lng)} target="_blank" rel="noopener noreferrer">🧭 {directionsTarget.label}</a>
          )}
          {meError && <div className="lrt-fine" style={{ color: '#fca5a5', padding: '0 12px 10px' }}>{meError}</div>}
          <div className="lrt-legend" aria-label="What the pins mean">
            {['completed', 'current', 'next', 'upcoming', 'cancelled'].map(k => (
              <span key={k}><i style={{ background: STATUS[k].color }}>{STATUS[k].glyph || '1'}</i>{STATUS[k].label}</span>
            ))}
          </div>
          {pinned.length < stops.length && pinned.length > 0 && <div className="lrt-fine" style={{ padding: '0 12px 10px' }}>{stops.length - pinned.length} stop{stops.length - pinned.length === 1 ? ' is' : 's are'} not on the map yet — see the list below.</div>}
        </div>
      ) : !noService && (
        <div className="lrt-card" style={{ padding: 16, color: '#9ca3af', fontSize: 13, textAlign: 'center' }}>
          The map for this route is being set up. The stops and times are listed below.
        </div>
      )}

      {/* Stops */}
      {!noService && (
        <div className="lrt-card">
          <button className="lrt-listhead" onClick={() => setListOpen(o => !o)} aria-expanded={listOpen}>
            <b>{snap.dayName}'s stops ({stops.length})</b><span>{listOpen ? 'Hide ▲' : 'Show ▼'}</span>
          </button>
          {listOpen && (
            <ol className="lrt-list">
              {stops.map(s => {
                const st = stFor(s)
                const ord = s.order
                const chosen = selectedStopId && s.scheduleId === selectedStopId && (!selectedDate || selectedDate === snap.date)
                const showOrder = !!ord && !!(onOrder || orderLinkBase)
                const href = showOrder && ord.can && orderLinkBase ? `${orderLinkBase}?stop=${encodeURIComponent(s.scheduleId)}&date=${snap.date}` : null
                return (
                  <li key={s.key} className={`${s.status === 'cancelled' ? 'lrt-cancelled' : ''}${chosen ? ' lrt-chosen' : ''}`}>
                    <div className="lrt-row">
                      <button className="lrt-rowmain" onClick={() => focusStop(s)} disabled={s.lat == null} aria-label={`Stop ${s.n}, ${s.name}, ${st.label}${s.lat != null ? '. Show on map' : ''}`}>
                        <i style={{ background: st.color }}>{s.n}</i>
                        <span className="lrt-li-main">
                          <b><span className="lrt-time">{s.arrive ?? '—'}</span> {s.name}</b>
                          <small>{[s.village, s.depart ? `Until ${s.depart}` : null].filter(Boolean).join(' · ')}</small>
                          {s.etaHm && s.status !== 'cancelled' && <small style={{ color: '#fdba74' }}>Est. arrival {s.etaHm}{s.etaBasis === 'driving' ? ' (driving time)' : ' (running late)'}</small>}
                        </span>
                      </button>
                      <em style={{ color: st.color, borderColor: st.color }}>{st.glyph ? `${st.glyph} ` : ''}{st.label}</em>
                      {renderStopExtra ? renderStopExtra(s, snap) : null}
                    </div>
                    {(showOrder || (s.lat != null && s.status !== 'cancelled')) && (
                      <div className="lrt-actions">
                        {showOrder && (ord.can
                          ? (href
                            ? <a className="lrt-order" href={href}>🛒 {chosen ? 'Collecting here ✓' : 'Order'}</a>
                            : <button className={`lrt-order${chosen ? ' lrt-order-on' : ''}`} onClick={() => onOrder(s, snap)}>🛒 {chosen ? 'Collecting here ✓' : 'Order'}</button>)
                          : <span className="lrt-order-off" title={ord.message}>{ord.label}</span>)}
                        {s.lat != null && s.status !== 'cancelled' && <a className="lrt-dir" href={directionsUrl(s.lat, s.lng)} target="_blank" rel="noopener noreferrer">🧭 Directions</a>}
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      )}
    </div>
  )
}

const CSS = `
.lrt{display:flex;flex-direction:column;gap:10px;font-family:inherit}
.lrt-card{background:#0d1427;border:1px solid #1e2a45;border-radius:16px;overflow:hidden}
.lrt-days{display:flex;gap:8px;overflow-x:auto;padding-bottom:2px;scrollbar-width:none;-webkit-overflow-scrolling:touch}
.lrt-days::-webkit-scrollbar{display:none}
.lrt-day{flex:0 0 auto;min-width:74px;padding:8px 12px;border-radius:12px;border:1px solid #1e2a45;background:#0d1427;color:#e5e7eb;cursor:pointer;text-align:center;font-family:inherit}
.lrt-day b{display:block;font-size:13px;font-weight:800}
.lrt-day span{display:block;font-size:10px;color:#9ca3af;margin-top:1px;white-space:nowrap}
.lrt-day-on{border-color:#3b82f6;background:rgba(59,130,246,.16)}
.lrt-day-on b{color:#93c5fd}
.lrt-day-off b{color:#6b7280}
.lrt-panel{padding:14px 16px}
.lrt-head{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.lrt-dot{width:11px;height:11px;border-radius:50%;flex-shrink:0}
.lrt-dot-live{animation:lrtPulse 1.6s ease-out infinite}
@keyframes lrtPulse{0%{box-shadow:0 0 0 0 rgba(74,222,128,.7)}100%{box-shadow:0 0 0 12px rgba(74,222,128,0)}}
.lrt-title{font-size:16px;font-weight:900;letter-spacing:-.01em}
.lrt-recon{margin-left:auto;font-size:11px;font-weight:700;color:#fbbf24;background:rgba(251,191,36,.12);padding:3px 9px;border-radius:9px}
.lrt-note{font-size:13px;color:#9ca3af;line-height:1.5;margin-top:8px}
.lrt-fine{font-size:11px;color:#6b7280;line-height:1.45;margin-top:8px}
.lrt-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px 16px;margin-top:12px}
.lrt-grid span{display:block;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:#6b7280;margin-bottom:2px}
.lrt-grid b{display:block;font-size:14px;color:#f3f4f6;line-height:1.3;overflow-wrap:anywhere}
.lrt-grid small{font-size:10px;font-weight:600;color:#9ca3af;white-space:nowrap}
.lrt-progress{margin-top:14px;padding-top:12px;border-top:1px solid #1e2a45}
.lrt-progress-top{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:13px;color:#e5e7eb}
.lrt-progress-top span{font-size:12px;font-weight:700}
.lrt-bar{height:7px;border-radius:5px;background:#1e2a45;margin-top:8px;overflow:hidden}
.lrt-bar i{display:block;height:100%;background:linear-gradient(90deg,#16a34a,#4ade80);border-radius:5px;transition:width .5s}
.lrt-progress-sub{font-size:11px;color:#9ca3af;margin-top:6px}
.lrt-map{width:100%;background:#e8eaed;z-index:0}
.lrt-mapcard .leaflet-control-zoom{border:none!important;border-radius:11px;overflow:hidden;box-shadow:0 3px 12px rgba(0,0,0,.3)}
.lrt-mapcard .leaflet-control-zoom a{width:34px;height:34px;line-height:34px;font-size:19px;color:#111}
.lrt-mapcard .leaflet-control-attribution{font-size:9px}
.lrt-mapcard .leaflet-popup-content-wrapper{border-radius:14px}
.lrt-mapcard .leaflet-popup-content{margin:12px 14px}
.lrt-controls{display:flex;gap:8px;padding:10px 10px 0}
.lrt-controls button{flex:1;padding:10px 6px;border-radius:11px;border:1px solid #26365c;background:#131c36;color:#cbd5e1;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit;white-space:nowrap}
.lrt-controls button:disabled{opacity:.4;cursor:default}
.lrt-controls button.lrt-on{background:rgba(22,163,74,.2);border-color:#16a34a;color:#86efac}
.lrt-directions{display:block;margin:10px;padding:12px;border-radius:12px;background:linear-gradient(135deg,#f97316,#ea580c);color:#fff;font-weight:800;font-size:14px;text-align:center;text-decoration:none}
.lrt-legend{display:flex;flex-wrap:wrap;gap:6px 12px;padding:2px 12px 12px;font-size:11px;color:#9ca3af}
.lrt-legend span{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.lrt-legend i{width:16px;height:16px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;color:#fff;font-size:9px;font-style:normal;font-weight:800}
.lrt-pin{border-radius:50%;border:2.5px solid #fff;color:#fff;font-weight:900;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,.45);box-sizing:border-box;position:relative;font-family:system-ui,sans-serif}
.lrt-pin i{position:absolute;top:-7px;right:-7px;width:15px;height:15px;border-radius:50%;background:#fff;color:#111;font-size:9px;font-style:normal;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 3px rgba(0,0,0,.4)}
.lrt-pin-current{animation:lrtRing 1.8s ease-out infinite}
@keyframes lrtRing{0%{box-shadow:0 2px 8px rgba(0,0,0,.45),0 0 0 0 rgba(22,163,74,.6)}100%{box-shadow:0 2px 8px rgba(0,0,0,.45),0 0 0 14px rgba(22,163,74,0)}}
.lrt-van{width:52px;height:52px;border-radius:50%;background:#fff;border:3px solid #6b7280;box-shadow:0 3px 14px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;overflow:hidden;font-size:26px;box-sizing:border-box}
.lrt-van-live{border-color:#f97316}
.lrt-van img{width:100%;height:100%;object-fit:cover}
.lrt-van-tag{margin:3px auto 0;width:max-content;max-width:120px;padding:1px 7px;border-radius:8px;color:#fff;font-size:9px;font-weight:900;letter-spacing:.04em;white-space:nowrap;font-family:system-ui,sans-serif;position:relative;left:50%;transform:translateX(-50%)}
.lrt-me{width:18px;height:18px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 6px rgba(59,130,246,.25),0 2px 6px rgba(0,0,0,.3);box-sizing:border-box}
.lrt-pop{font-family:system-ui,-apple-system,sans-serif;min-width:190px}
.lrt-pop-tag{font-size:10px;font-weight:900;letter-spacing:.05em;margin-bottom:3px}
.lrt-pop-name{font-size:15px;font-weight:800;color:#111;line-height:1.25;overflow-wrap:anywhere}
.lrt-pop-sub{font-size:12px;color:#555;margin-top:1px}
.lrt-pop-row{font-size:12px;color:#333;margin-top:7px;line-height:1.4}
.lrt-pop-row small{color:#777;font-size:10px}
.lrt-pop-btn{display:block;margin-top:10px;padding:9px;border-radius:9px;background:#f97316;color:#fff!important;font-size:12px;font-weight:800;text-align:center;text-decoration:none}
.lrt-listhead{display:flex;justify-content:space-between;align-items:center;gap:10px;width:100%;padding:13px 16px;background:none;border:none;color:#e5e7eb;font-size:14px;cursor:pointer;font-family:inherit}
.lrt-listhead span{font-size:12px;font-weight:700;color:#93c5fd}
.lrt-list{list-style:none;margin:0;padding:0 8px 8px}
.lrt-list li{border-top:1px solid #1e2a45;padding:9px 8px}
.lrt-chosen{background:rgba(249,115,22,.08);border-radius:12px;border-top-color:transparent!important;box-shadow:inset 0 0 0 1px rgba(249,115,22,.55)}
.lrt-row{display:flex;align-items:flex-start;gap:8px}
.lrt-rowmain{display:flex;align-items:flex-start;gap:10px;flex:1;min-width:0;padding:0;border:none;background:none;color:#e5e7eb;text-align:left;cursor:pointer;font-family:inherit}
.lrt-rowmain:disabled{cursor:default}
.lrt-rowmain>i{flex:0 0 26px;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:900;font-style:normal;margin-top:1px}
.lrt-li-main{flex:1;min-width:0}
.lrt-li-main b{display:block;font-size:14.5px;line-height:1.25;overflow-wrap:anywhere}
.lrt-time{color:var(--brand,#f97316);font-weight:900;font-variant-numeric:tabular-nums;margin-right:2px}
.lrt-li-main small{display:block;font-size:12px;color:#9ca3af;margin-top:2px}
.lrt-list em{flex:0 0 auto;font-style:normal;font-size:10px;font-weight:800;padding:3px 7px;border-radius:8px;border:1px solid;white-space:nowrap;margin-top:2px}
.lrt-actions{display:flex;flex-wrap:wrap;gap:8px;margin:9px 0 1px 36px}
.lrt-order,.lrt-dir,.lrt-order-off{display:inline-flex;align-items:center;justify-content:center;min-height:40px;padding:0 16px;border-radius:11px;font-size:13.5px;font-weight:800;font-family:inherit;text-decoration:none;white-space:nowrap;box-sizing:border-box}
.lrt-order{border:none;background:linear-gradient(135deg,var(--brand,#f97316),var(--brand2,#ea580c));color:#fff;cursor:pointer;flex:1 1 120px;max-width:220px;box-shadow:0 2px 8px rgba(249,115,22,.3)}
.lrt-order-on{background:#14532d;box-shadow:none;color:#bbf7d0}
.lrt-dir{border:1px solid #2b3a5c;background:#111a30;color:#93c5fd;flex:0 1 auto}
.lrt-order-off{border:1px dashed #374151;color:#9ca3af;background:transparent;font-weight:700;font-size:12.5px}
.lrt-cancelled .lrt-li-main b{text-decoration:line-through;color:#9ca3af}
.lrt-cancelled .lrt-time{color:#6b7280}
.lrt-closure{margin-top:10px;padding:12px 14px;border-radius:12px;background:rgba(220,38,38,.12);border:1px solid rgba(248,113,113,.4)}
.lrt-closure p{margin:0;font-size:14px;line-height:1.5;color:#fee2e2}
.lrt-closure small{display:block;font-size:12px;color:#fca5a5;margin-top:6px;line-height:1.45}
@media(max-width:340px){.lrt-controls button{font-size:11px;padding:9px 3px}.lrt-list em{font-size:9px;padding:2px 5px}.lrt-actions{margin-left:0}.lrt-order,.lrt-dir,.lrt-order-off{padding:0 12px;font-size:12.5px}}
`
