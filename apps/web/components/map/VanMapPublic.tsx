'use client'
// @ts-nocheck
import { useEffect, useRef, useState, useCallback } from 'react'

/* ─── Types ─────────────────────────────────────────────────────── */
interface GooglePlace {
  place_id: string
  name: string
  address: string
  postcode: string | null
  lat: number | null
  lng: number | null
  rating: number | null
  total_ratings: number
  open_now: boolean | null
  food_type: string
  source: string
  foodtaxi_slug?: string | null
}

interface FoodTaxiVan {
  id: string
  name: string
  lat: number
  lng: number
  van_type?: string
  phone?: string
  slug?: string
  isLive?: boolean
  closedNote?: string | null
}

interface Props {
  height?: string
  centerLat?: number
  centerLng?: number
  searchLabel?: string
  showCards?: boolean
  initialType?: string
}

/* ─── Constants ──────────────────────────────────────────────────── */
const FOOD_EMOJI: Record<string, string> = {
  fish_and_chips: '🐟', burger: '🍔', pizza: '🍕', coffee: '☕',
  ice_cream: '🍦', kebab: '🌯', street_food: '🌮', dessert: '🍰',
  catering_trailer: '🚐', bakery: '🥐', fast_food: '🍟',
}
const FOOD_LABEL: Record<string, string> = {
  fish_and_chips: 'Fish & Chips', burger: 'Burgers', pizza: 'Pizza',
  coffee: 'Coffee', ice_cream: 'Ice Cream', kebab: 'Kebab',
  street_food: 'Street Food', dessert: 'Desserts',
  catering_trailer: 'Event Catering', bakery: 'Bakery', fast_food: 'Fast Food',
}
const TYPE_FILTERS = [
  { key: 'fish_and_chips', label: 'Fish & Chips' }, { key: 'burger', label: 'Burgers' },
  { key: 'coffee', label: 'Coffee' },               { key: 'pizza', label: 'Pizza' },
  { key: 'ice_cream', label: 'Ice Cream' },         { key: 'kebab', label: 'Kebab' },
  { key: 'street_food', label: 'Street Food' },     { key: 'catering_trailer', label: 'Event Catering' },
]
// Plain OpenStreetMap tiles (CARTO ended free anonymous access). They are
// drawn at double density on sharp phone screens so the map is crisp rather
// than blurry, and the dark style is the same tiles recoloured in CSS.
// OSM's own servers aren't meant for sustained high-volume commercial
// traffic — fine at launch scale, worth a registered provider later.
const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
const TILE_OPTS = { attribution:'© OpenStreetMap contributors', maxZoom:19, detectRetina:true }

// One colour per kind of pin, used by the pins, the switches and the key.
const COLOR_LIVE   = '#22c55e' // FoodTaxi van trading right now
const COLOR_FT     = '#f97316' // business on FoodTaxi
const COLOR_GOOGLE = '#7c3aed' // listed on Google, not on FoodTaxi yet
const COLOR_YOU    = '#3b82f6'

/* ─── Helpers ────────────────────────────────────────────────────── */
function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 3958.8, dLat = ((lat2-lat1)*Math.PI)/180, dLng = ((lng2-lng1)*Math.PI)/180
  const a = Math.sin(dLat/2)**2 + Math.cos((lat1*Math.PI)/180)*Math.cos((lat2*Math.PI)/180)*Math.sin(dLng/2)**2
  return R*2*Math.asin(Math.sqrt(a))
}
// Business names, phones and slugs come from sign-up forms and are written
// into popup HTML as strings — escape them so a name can never inject markup.
function esc(v: any) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c] as string))
}
function pinHtml(emoji: string, color: string, size = 38, extra = '') {
  const f = Math.round(size * 0.45)
  return `<div class="ft-pin ${extra}" style="background:${color};width:${size}px;height:${size}px"><span style="font-size:${f}px">${emoji}</span></div>`
}

/* ─── Claim Modal ────────────────────────────────────────────────── */
function ClaimModal({ place, onClose }: { place: GooglePlace; onClose: () => void }) {
  const [name, setName]   = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [loading, setLoading] = useState(false)
  const [done, setDone]   = useState(false)
  const [err, setErr]     = useState('')

  const submit = async () => {
    if (!email) { setErr('Email is required'); return }
    setLoading(true); setErr('')
    try {
      const res = await fetch('/api/places/claim', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ place_id:place.place_id, name:place.name, claimant_name:name, claimant_email:email, claimant_phone:phone }) })
      const d = await res.json()
      if (!res.ok) setErr(d.error ?? 'Failed'); else setDone(true)
    } catch { setErr('Network error') }
    finally { setLoading(false) }
  }

  const ov: React.CSSProperties = { position:'fixed', inset:0, background:'rgba(0,0,0,0.72)', zIndex:9999, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }
  const card: React.CSSProperties = { background:'#0e1527', border:'1px solid rgba(255,255,255,0.12)', borderRadius:20, padding:28, width:'100%', maxWidth:420, position:'relative' }
  const inp: React.CSSProperties = { width:'100%', padding:'11px 14px', borderRadius:10, border:'1px solid rgba(255,255,255,0.12)', background:'rgba(255,255,255,0.06)', color:'#fff', fontSize:16, outline:'none', boxSizing:'border-box' }

  return (
    <div style={ov} onClick={e => e.target===e.currentTarget && onClose()}>
      <div style={card}>
        <button onClick={onClose} style={{ position:'absolute', top:14, right:16, background:'none', border:'none', color:'rgba(255,255,255,0.4)', fontSize:20, cursor:'pointer' }}>✕</button>
        <div style={{ fontSize:19, fontWeight:800, color:'#fff', marginBottom:4 }}>🏷 Claim This Business</div>
        <div style={{ fontSize:13, color:'rgba(255,255,255,0.45)', marginBottom:18 }}>{place.name}</div>
        {done ? (
          <div style={{ textAlign:'center', padding:'20px 0' }}>
            <div style={{ fontSize:40, marginBottom:12 }}>✅</div>
            <div style={{ fontSize:16, fontWeight:700, color:'#10b981', marginBottom:8 }}>Claim Submitted!</div>
            <div style={{ fontSize:13, color:'rgba(255,255,255,0.45)' }}>We'll verify your details and contact you within 24 hours.</div>
            <button onClick={onClose} style={{ marginTop:20, padding:'11px 28px', borderRadius:12, border:'none', background:'#f97316', color:'#fff', fontWeight:700, fontSize:14, cursor:'pointer' }}>Done</button>
          </div>
        ) : (
          <>
            {err && <div style={{ background:'rgba(239,68,68,0.15)', border:'1px solid rgba(239,68,68,0.3)', borderRadius:8, padding:'10px 14px', color:'#f87171', fontSize:13, marginBottom:14 }}>⚠ {err}</div>}
            <div style={{ marginBottom:12 }}><label style={{ display:'block', fontSize:12, fontWeight:600, color:'rgba(255,255,255,0.5)', marginBottom:5 }}>Your Name</label><input value={name} onChange={e=>setName(e.target.value)} style={inp} placeholder="John Smith" /></div>
            <div style={{ marginBottom:12 }}><label style={{ display:'block', fontSize:12, fontWeight:600, color:'rgba(255,255,255,0.5)', marginBottom:5 }}>Email Address *</label><input value={email} onChange={e=>setEmail(e.target.value)} type="email" style={inp} placeholder="john@example.com" /></div>
            <div style={{ marginBottom:20 }}><label style={{ display:'block', fontSize:12, fontWeight:600, color:'rgba(255,255,255,0.5)', marginBottom:5 }}>Phone Number</label><input value={phone} onChange={e=>setPhone(e.target.value)} type="tel" style={inp} placeholder="07700 900000" /></div>
            <button onClick={submit} disabled={loading} style={{ width:'100%', padding:'13px', borderRadius:12, border:'none', background:loading?'rgba(249,115,22,0.4)':'linear-gradient(135deg,#f97316,#ea580c)', color:'#fff', fontWeight:800, fontSize:15, cursor:loading?'wait':'pointer' }}>
              {loading ? 'Submitting…' : '🚀 Submit Claim'}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

/* ─── Map styling ────────────────────────────────────────────────── */
const MAP_CSS = `
.ft-map-el{height:var(--ft-map-h,500px)}
@media(max-width:640px){.ft-map-el{height:min(var(--ft-map-h,500px),68vh)}}
.ft-map .leaflet-container{font-family:inherit;background:#e8eaed}
.ft-map-light .leaflet-tile-pane{filter:saturate(.88) contrast(1.03)}
.ft-map-dark .leaflet-container{background:#0f172a}
.ft-map-dark .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.92) contrast(.88) saturate(.55)}
.ft-map .leaflet-control-zoom{border:none!important;border-radius:12px;overflow:hidden;box-shadow:0 4px 14px rgba(0,0,0,.25)}
.ft-map .leaflet-control-zoom a{width:36px;height:36px;line-height:36px;font-size:20px;color:#111;border:none}
.ft-map .leaflet-control-attribution{font-size:9px;background:rgba(255,255,255,.7);border-radius:8px 0 0 0;padding:1px 6px}
.ft-map .leaflet-popup-content-wrapper{border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.28);padding:2px}
.ft-map .leaflet-popup-content{margin:14px 16px}
.ft-map-dark .leaflet-popup-content-wrapper,.ft-map-dark .leaflet-popup-tip{background:#111827;color:#f8fafc}
.ft-map-dark .leaflet-container a.leaflet-popup-close-button{color:#94a3b8}
.ft-pin{border:3px solid #fff;border-radius:50% 50% 50% 0;transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(0,0,0,.4);box-sizing:border-box}
.ft-pin span{transform:rotate(45deg);line-height:1}
.ft-pin-live{animation:ftPulse 1.8s ease-out infinite}
@keyframes ftPulse{0%{box-shadow:0 4px 12px rgba(0,0,0,.4),0 0 0 0 rgba(34,197,94,.65)}100%{box-shadow:0 4px 12px rgba(0,0,0,.4),0 0 0 16px rgba(34,197,94,0)}}
.ft-you{width:18px;height:18px;border-radius:50%;background:#3b82f6;border:3px solid #fff;box-shadow:0 0 0 6px rgba(59,130,246,.25),0 2px 6px rgba(0,0,0,.3);box-sizing:border-box}
.ft-pop{font-family:system-ui,-apple-system,sans-serif;min-width:200px}
.ft-pop-tag{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px}
.ft-pop-name{font-weight:800;font-size:15px;line-height:1.3;margin-bottom:4px;overflow-wrap:anywhere}
.ft-pop-sub{font-size:12px;opacity:.7;line-height:1.45;margin-top:2px;overflow-wrap:anywhere}
.ft-pop-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.ft-pop-btns a{padding:8px 12px;border-radius:10px;color:#fff!important;text-decoration:none;font-size:12px;font-weight:700}
.ft-pop-btns a.ft-pop-ghost{background:rgba(100,116,139,.16);color:inherit!important}
`

/* ─── Main Component ─────────────────────────────────────────────── */
export function VanMapPublic({ height='500px', centerLat, centerLng, searchLabel, showCards=false, initialType='' }: Props) {
  const mapRef       = useRef<any>(null)
  const mapElRef     = useRef<HTMLDivElement>(null)
  const gMarkers     = useRef<any[]>([])
  const ftMarkers    = useRef<any[]>([])
  const userMarker   = useRef<any>(null)
  const watchIdRef   = useRef<number|null>(null)
  const recenteredRef = useRef(false)
  const lastFetchRef = useRef<number>(0)
  const LRef         = useRef<any>(null)
  const userPosRef   = useRef<{lat:number;lng:number}|null>(null)

  const [googlePlaces, setGooglePlaces] = useState<GooglePlace[]>([])
  const [foodTaxiVans, setFoodTaxiVans] = useState<FoodTaxiVan[]>([])
  const [ftBizList, setFtBizList]       = useState<any[]>([])
  const [userPos, setUserPos]           = useState<{lat:number;lng:number}|null>(null)
  const [loading, setLoading]           = useState(false)
  const [radiusMiles, setRadiusMiles]   = useState(5)
  const [sortBy, setSortBy]             = useState<'distance'|'rating'>('distance')
  const [claimPlace, setClaimPlace]     = useState<GooglePlace|null>(null)
  const [mapDark, setMapDark]           = useState(false)
  const [locating, setLocating]         = useState(false)
  const [locError, setLocError]         = useState('')
  const [showFoodTaxi, setShowFoodTaxi] = useState(true)
  const [showGoogle, setShowGoogle]     = useState(true)
  const [typeFilters, setTypeFilters]   = useState<Set<string>>(() => new Set(initialType ? [initialType] : []))

  const toggleType = (key: string) => setTypeFilters(prev => {
    const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n
  })

  /* ── Fetch Google-listed businesses ──────────────────────────── */
  // From /api/places/public: the listings already saved in our own database,
  // with a fixed public field list. It never calls Google, so loading the
  // map costs nothing, and a failure just leaves this optional layer empty.
  const fetchGoogle = useCallback(async (lat: number, lng: number) => {
    const now = Date.now()
    if (now - lastFetchRef.current < 30000) return
    lastFetchRef.current = now
    setLoading(true)
    try {
      const res = await fetch(`/api/places/public?lat=${lat}&lng=${lng}`)
      const data = res.ok ? await res.json() : { results: [] }
      // A listing that is already a FoodTaxi business shows as a FoodTaxi pin only.
      setGooglePlaces((data.results ?? []).filter((r: any) => !r.foodtaxi_slug))
      setRadiusMiles(data.radius_miles ?? 5)
    } catch { /* optional layer */ }
    finally { setLoading(false) }
  }, [])

  /* ── Fetch FoodTaxi vans ─────────────────────────────────────── */
  // From the public business list. Only vans that are LIVE get a pin — at
  // the owner's phone/GPS position. A van that isn't live has no pin (its
  // registered postcode is often the owner's home). The richer
  // /api/map-data is super-admin-only, so it returned nothing to visitors.
  const fetchFoodTaxi = useCallback(async (_lat?: number, _lng?: number) => {
    try {
      const list = await fetch('/api/foodtaxi-businesses').then(r => r.json())
      const vans: FoodTaxiVan[] = (Array.isArray(list) ? list : [])
        .filter((b: any) => b.isLive && b.lat != null && b.lng != null)
        .map((b: any) => ({ id: b.slug, name: b.name, lat: b.lat, lng: b.lng, van_type: b.business_type, slug: b.slug, isLive: true, hasLogo: !!b.logo, closedNote: b.closedNote ?? null }))
      // Only redraw when something moved (keeps an open popup open).
      setFoodTaxiVans(prev => JSON.stringify(prev) === JSON.stringify(vans) ? prev : vans)
    } catch {}
  }, [])
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') fetchFoodTaxi() }, 20000)
    return () => clearInterval(t)
  }, [fetchFoodTaxi])

  /* ── Load FoodTaxi registered businesses once ───────────────── */
  useEffect(() => {
    fetch('/api/foodtaxi-businesses').then(r => r.json()).then(d => setFtBizList(Array.isArray(d) ? d : [])).catch(() => {})
  }, [])

  /* ── Init Leaflet ────────────────────────────────────────────── */
  useEffect(() => {
    if (mapRef.current || !mapElRef.current) return
    import('leaflet').then((L) => {
      if (mapRef.current || (mapElRef.current as any)?._leaflet_id) return
      LRef.current = L
      delete (L.Icon.Default.prototype as any)._getIconUrl
      L.Icon.Default.mergeOptions({
        iconRetinaUrl:'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
        iconUrl:'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
        shadowUrl:'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
      })
      const map = L.map(mapElRef.current!, { zoomControl:true, scrollWheelZoom:true })
      L.tileLayer(TILE_URL, TILE_OPTS).addTo(map)
      map.setView([centerLat??51.505, centerLng??-0.09], 13)
      mapRef.current = map
      if (centerLat!=null && centerLng!=null) { lastFetchRef.current=0; fetchGoogle(centerLat,centerLng); fetchFoodTaxi(centerLat,centerLng) }
      if (navigator.geolocation) {
        const id = navigator.geolocation.watchPosition((pos) => {
          const { latitude:plat, longitude:plng } = pos.coords
          setUserPos({ lat:plat, lng:plng })
          if (userMarker.current) userMarker.current.setLatLng([plat,plng])
          else {
            const icon = L.divIcon({ className:'', html:'<div class="ft-you"></div>', iconSize:[18,18], iconAnchor:[9,9] })
            userMarker.current = L.marker([plat,plng],{icon, zIndexOffset:2000}).addTo(map).bindPopup('<b>📍 You are here</b>')
          }
          if (centerLat==null || centerLng==null) {
            // Recenter the map on the visitor the first time we get a fix
            if (!recenteredRef.current) { recenteredRef.current = true; map.setView([plat, plng], 13) }
            fetchGoogle(plat,plng); fetchFoodTaxi(plat,plng)
          }
        }, ()=>{}, { enableHighAccuracy:true, timeout:15000, maximumAge:30000 })
        watchIdRef.current = id
      }
    })
    return () => {
      if (watchIdRef.current!=null) navigator.geolocation.clearWatch(watchIdRef.current)
      if (mapRef.current) { mapRef.current.remove(); mapRef.current=null }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!mapRef.current || centerLat==null || centerLng==null) return
    mapRef.current.setView([centerLat,centerLng],13)
    lastFetchRef.current=0; fetchGoogle(centerLat,centerLng); fetchFoodTaxi(centerLat,centerLng)
  }, [centerLat, centerLng]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Keep userPos ref in sync (markers read this without rebuilding) ── */
  useEffect(() => { userPosRef.current = userPos }, [userPos])

  /* ── Google-listed markers ───────────────────────────────────── */
  // Names and addresses here came from an outside source — always escaped.
  useEffect(() => {
    if (!mapRef.current || !LRef.current) return
    const L = LRef.current
    gMarkers.current.forEach(m=>m.remove()); gMarkers.current=[]
    if (!showGoogle) return
    const userPos = userPosRef.current
    googlePlaces.filter(p => p.lat!=null && p.lng!=null && (typeFilters.size===0||typeFilters.has(p.food_type))).forEach(p => {
      const emoji = FOOD_EMOJI[p.food_type]??'🍽️'
      const icon  = L.divIcon({ className:'', html:pinHtml(emoji,COLOR_GOOGLE,30), iconSize:[30,30], iconAnchor:[15,30], popupAnchor:[0,-30] })
      const dist  = userPos ? haversine(userPos.lat,userPos.lng,p.lat!,p.lng!) : null
      const eta   = dist ? Math.round((dist/30)*60) : null
      const gUrl  = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}&query_place_id=${encodeURIComponent(p.place_id)}`
      const popup = L.popup({ maxWidth:270 }).setContent(`
        <div class="ft-pop">
          <div class="ft-pop-tag" style="color:${COLOR_GOOGLE}">Listed on Google</div>
          <div class="ft-pop-name">${emoji} ${esc(p.name)}</div>
          <div class="ft-pop-sub">${esc(FOOD_LABEL[p.food_type]??'Food business')}${p.rating!=null?` · <span style="color:#f59e0b;font-weight:700">★ ${Number(p.rating).toFixed(1)}</span>`:''}</div>
          ${p.address?`<div class="ft-pop-sub">${esc(p.address)}</div>`:''}
          ${dist!=null?`<div class="ft-pop-sub">📍 ${dist.toFixed(1)} mi · ~${eta} min drive</div>`:''}
          <div class="ft-pop-btns">
            <a href="${gUrl}" target="_blank" rel="noopener" style="background:${COLOR_GOOGLE}">View on Google Maps</a>
            <a href="/claim/${encodeURIComponent(p.place_id)}" class="ft-pop-ghost">Your business? Claim it</a>
          </div>
        </div>`)
      gMarkers.current.push(L.marker([p.lat,p.lng],{icon}).addTo(mapRef.current).bindPopup(popup))
    })
  }, [googlePlaces, showGoogle, typeFilters]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── FoodTaxi markers ────────────────────────────────────────── */
  useEffect(() => {
    if (!mapRef.current || !LRef.current) return
    const L = LRef.current
    ftMarkers.current.forEach(m=>m.remove()); ftMarkers.current=[]
    if (!showFoodTaxi) return
    const userPos = userPosRef.current
    foodTaxiVans.forEach(v => {
      if (!v.lat||!v.lng) return
      if (typeFilters.size>0 && !typeFilters.has(v.van_type)) return
      const color = v.isLive?COLOR_LIVE:COLOR_FT
      const logoPin = (v as any).hasLogo
        ? `<div class="ft-pin ft-pin-live" style="background:${color};width:48px;height:48px;padding:3px;box-sizing:border-box"><img src="/api/van-logo/${encodeURIComponent(v.slug)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;transform:rotate(45deg);background:#fff"/></div>`
        : null
      const size = logoPin ? 48 : 40
      const icon  = L.divIcon({ className:'', html: logoPin ?? pinHtml('🚐',color,40,v.isLive?'ft-pin-live':''), iconSize:[size,size], iconAnchor:[size/2,size], popupAnchor:[0,-size] })
      const dist  = userPos?haversine(userPos.lat,userPos.lng,v.lat,v.lng):null
      const eta   = dist?Math.round((dist/30)*60):null
      const mapsUrl=`https://www.google.com/maps/dir/?api=1&destination=${v.lat},${v.lng}&travelmode=driving`
      const popup=`<div class="ft-pop">
        <div class="ft-pop-tag" style="color:${v.closedNote?'#dc2626':color}">${v.closedNote?`● ${esc(v.closedNote)}`:v.isLive?'● Live now on FoodTaxi':'On FoodTaxi'}</div>
        <div class="ft-pop-name">🚐 ${esc(v.name)}</div>
        ${dist!=null?`<div class="ft-pop-sub">📍 ${dist.toFixed(1)} mi · ~${eta} min drive</div>`:''}
        <div class="ft-pop-btns">
          ${v.slug?`<a href="/van/${encodeURIComponent(v.slug)}" style="background:${COLOR_FT}">🍽 Menu &amp; order</a>`:''}
          <a href="${mapsUrl}" target="_blank" rel="noopener" class="ft-pop-ghost">🗺 Directions</a>
          ${v.phone?`<a href="tel:${esc(v.phone)}" class="ft-pop-ghost">📞 Call</a>`:''}
        </div>
      </div>`
      // Above the Google pins, so a FoodTaxi business is never hidden behind one.
      ftMarkers.current.push(L.marker([v.lat,v.lng],{icon, zIndexOffset:1000}).addTo(mapRef.current).bindPopup(popup,{ maxWidth:270 }))
    })
  }, [foodTaxiVans, showFoodTaxi, typeFilters]) // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Sorted cards ───────────────────────────────────────────── */
  // Use search center for distances when provided; fall back to GPS position
  const distRef = (centerLat!=null && centerLng!=null) ? { lat: centerLat, lng: centerLng } : userPos
  const visible = googlePlaces.filter(p => p.lat!=null&&p.lng!=null&&(typeFilters.size===0||typeFilters.has(p.food_type)))
  const sorted  = [...visible].sort((a,b) => {
    if (sortBy==='rating') return (b.rating??0)-(a.rating??0)
    if (!distRef) return 0
    return haversine(distRef.lat,distRef.lng,a.lat!,a.lng!)-haversine(distRef.lat,distRef.lng,b.lat!,b.lng!)
  })

  const tog = (on:boolean, c='#f97316'): React.CSSProperties => ({ padding:'6px 13px', borderRadius:20, border:'none', cursor:'pointer', fontSize:12, fontWeight:700, background:on?c:'rgba(255,255,255,0.08)', color:on?'#fff':'rgba(255,255,255,0.4)' })

  function useMyLocation() {
    if (!navigator.geolocation) { setLocError('Location not supported'); return }
    setLocating(true); setLocError('')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords
        setUserPos({ lat, lng })
        if (mapRef.current) mapRef.current.setView([lat, lng], 14)
        fetchGoogle(lat, lng)
        fetchFoodTaxi(lat, lng)
        setLocating(false)
      },
      (err) => {
        setLocating(false)
        if (err.code === 1) setLocError('Permission denied — enable location in Settings')
        else setLocError('Could not get location, try again')
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  return (
    <div>
      {/* ── Controls ── */}
      <div style={{ marginBottom:8, display:'flex', flexWrap:'wrap', gap:8, alignItems:'center' }}>
        <button onClick={()=>setShowFoodTaxi(v=>!v)} style={tog(showFoodTaxi,COLOR_FT)}>🚐 FoodTaxi{foodTaxiVans.length?` (${foodTaxiVans.length})`:''}</button>
        <button onClick={()=>setShowGoogle(v=>!v)} style={tog(showGoogle,COLOR_GOOGLE)}>🔎 On Google{googlePlaces.length?` (${googlePlaces.length})`:''}</button>
        <button onClick={useMyLocation} disabled={locating} style={{ padding:'6px 13px', borderRadius:20, border:'1.5px solid rgba(96,165,250,0.5)', background:'rgba(96,165,250,0.12)', color:'#93c5fd', fontSize:12, fontWeight:700, cursor:locating?'wait':'pointer', display:'flex', alignItems:'center', gap:5 }}>
          {locating ? '⏳ Locating…' : '📍 My Location'}
        </button>
        {/* Map style toggle */}
        <div style={{ marginLeft:'auto', display:'flex', background:'rgba(255,255,255,0.07)', borderRadius:20, overflow:'hidden', border:'1px solid rgba(255,255,255,0.1)' }}>
          <button onClick={()=>setMapDark(false)} style={{ padding:'6px 14px', border:'none', cursor:'pointer', fontSize:12, fontWeight:700, background:!mapDark?'#fff':'transparent', color:!mapDark?'#111':'rgba(255,255,255,0.5)', transition:'background .15s' }}>☀️ Light</button>
          <button onClick={()=>setMapDark(true)} style={{ padding:'6px 14px', border:'none', cursor:'pointer', fontSize:12, fontWeight:700, background:mapDark?'#334155':'transparent', color:mapDark?'#fff':'rgba(255,255,255,0.5)', transition:'background .15s' }}>🌙 Dark</button>
        </div>
      </div>

      {locError && <div style={{ fontSize:12, color:'#f87171', marginBottom:6 }}>⚠️ {locError}</div>}

      {/* ── Type chips ── */}
      <div style={{ marginBottom:12, display:'flex', flexWrap:'wrap', gap:6 }}>
        {TYPE_FILTERS.map(t => {
          const on = typeFilters.has(t.key)
          return <button key={t.key} onClick={()=>toggleType(t.key)} style={{ padding:'4px 10px', borderRadius:14, border:`1px solid ${on?'#f97316':'rgba(255,255,255,0.1)'}`, background:on?'rgba(249,115,22,0.18)':'transparent', color:on?'#f97316':'rgba(255,255,255,0.4)', fontSize:11, fontWeight:600, cursor:'pointer' }}>{FOOD_EMOJI[t.key]} {t.label}</button>
        })}
        {typeFilters.size>0 && <button onClick={()=>setTypeFilters(new Set())} style={{ padding:'4px 10px', borderRadius:14, border:'1px solid rgba(255,255,255,0.12)', background:'transparent', color:'rgba(255,255,255,0.3)', fontSize:11, cursor:'pointer' }}>✕ Clear</button>}
      </div>

      {/* ── Map ── */}
      <style dangerouslySetInnerHTML={{ __html: MAP_CSS }} />
      <div className={`ft-map ${mapDark?'ft-map-dark':'ft-map-light'}`} style={{ position:'relative', borderRadius:18, overflow:'hidden', border:'1px solid rgba(255,255,255,0.1)', boxShadow:'0 12px 40px rgba(0,0,0,0.35)' }}>
        <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
        <div ref={mapElRef} className="ft-map-el" style={{ ['--ft-map-h' as any]: height, width:'100%' }} />
        {loading && <div style={{ position:'absolute', top:12, left:'50%', transform:'translateX(-50%)', background:'rgba(0,0,0,0.8)', color:'#fff', padding:'8px 18px', borderRadius:20, fontSize:13, fontWeight:600, zIndex:1000, backdropFilter:'blur(8px)', whiteSpace:'nowrap' }}>🔍 Finding food near you…</div>}
      </div>

      {/* ── Key — under the map, so it never covers it on a phone ── */}
      <div style={{ display:'flex', flexWrap:'wrap', gap:'6px 16px', marginTop:10, fontSize:12, color:'rgba(255,255,255,0.6)' }}>
        {[[COLOR_LIVE,'FoodTaxi van — live now'],[COLOR_GOOGLE,'Listed on Google'],[COLOR_YOU,'You are here']].map(([c,l])=>(
          <span key={l} style={{ display:'inline-flex', alignItems:'center', gap:6, whiteSpace:'nowrap' }}>
            <span style={{ width:10, height:10, borderRadius:'50%', background:c, display:'inline-block', boxShadow:'0 0 0 2px rgba(255,255,255,0.15)' }}/>{l}
          </span>
        ))}
      </div>

      {/* ── FoodTaxi registered businesses — premium, first, nearest-sorted ── */}
      {showCards && ftBizList.length > 0 && (
        <div style={{ marginTop:20 }}>
          <div style={{ fontSize:12, fontWeight:800, color:'#f97316', letterSpacing:1, textTransform:'uppercase', marginBottom:10 }}>⭐ Order Online — On FoodTaxi</div>
          {/* On phones the logo/text/button row has no room: the text column
              collapsed to one word per line. Let the text drop under the logo
              when it gets tight and give the button its own full-width row. */}
          <style dangerouslySetInnerHTML={{ __html: `
            .ft-biz-card{flex-wrap:wrap}
            .ft-biz-card .ft-biz-text{flex:1 1 150px!important}
            @media(max-width:520px){.ft-biz-card .ft-biz-cta{flex:1 0 100%!important;text-align:center}}
          ` }} />
          {[...ftBizList]
            .filter((b: any) => typeFilters.size === 0 || typeFilters.has(b.business_type))
            .sort((a: any, b: any) => {
              if (!distRef) return 0
              const da = a.lat != null ? haversine(distRef.lat, distRef.lng, a.lat, a.lng) : 1e9
              const db = b.lat != null ? haversine(distRef.lat, distRef.lng, b.lat, b.lng) : 1e9
              return da - db
            })
            .map((b: any) => {
              const dist = distRef && b.lat != null ? haversine(distRef.lat, distRef.lng, b.lat, b.lng) : null
              return (
                <a key={b.slug} href={`/van/${b.slug}`} className="ft-biz-card"
                  style={{ display:'flex', alignItems:'center', gap:14, background:'linear-gradient(135deg,rgba(249,115,22,0.18),rgba(234,88,12,0.10))', border:'2px solid rgba(249,115,22,0.5)', borderRadius:18, padding:'18px 18px', marginBottom:10, textDecoration:'none', color:'#fff', boxShadow:'0 4px 20px rgba(249,115,22,0.15)' }}>
                  {b.logo ? (
                    <img src={b.logo} alt={b.name} style={{ width:64, height:64, borderRadius:14, objectFit:'cover', border:'2px solid rgba(255,255,255,0.15)', flexShrink:0 }} />
                  ) : (
                    <div style={{ width:64, height:64, borderRadius:14, background:'linear-gradient(135deg,#f97316,#ea580c)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:30, flexShrink:0 }}>🍽️</div>
                  )}
                  <div className="ft-biz-text" style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                      <div style={{ fontWeight:900, fontSize:17 }}>{b.name}</div>
                      <span style={{ background:'#10b981', color:'#fff', fontSize:9, fontWeight:800, padding:'2px 8px', borderRadius:8, letterSpacing:0.5 }}>✓ VERIFIED</span>
                      {b.isLive && <span style={{ background:'#22c55e', color:'#fff', fontSize:9, fontWeight:800, padding:'2px 8px', borderRadius:8, letterSpacing:0.5 }}>🟢 LIVE NOW</span>}
                      {b.closedNote && <span style={{ background:'#dc2626', color:'#fff', fontSize:9, fontWeight:800, padding:'2px 8px', borderRadius:8, letterSpacing:0.5 }}>🔴 {String(b.closedNote).toUpperCase()}</span>}
                    </div>
                    <div style={{ fontSize:12, color:'rgba(255,255,255,0.55)', marginTop:3 }}>
                      📍 {b.isLive ? 'Trading now' : [b.city, b.postcode].filter(Boolean).join(' · ')}{dist != null ? ` · ${dist.toFixed(1)} mi away` : ''}
                    </div>
                    <div style={{ fontSize:11, color:'#6ee7b7', fontWeight:700, marginTop:3 }}>Online ordering · Live schedule · Instant confirmation</div>
                  </div>
                  <div className="ft-biz-cta" style={{ background:'linear-gradient(135deg,#f97316,#ea580c)', color:'#fff', borderRadius:12, padding:'12px 16px', fontSize:14, fontWeight:800, flexShrink:0 }}>Order →</div>
                </a>
              )
            })}
        </div>
      )}

      {/* ── Result cards ── */}
      {showCards && sorted.length>0 && (
        <div style={{ marginTop:24 }}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:14, flexWrap:'wrap', gap:8 }}>
            <h2 style={{ fontSize:18, fontWeight:800, color:'#fff', margin:0 }}>
              {searchLabel?`Also near ${searchLabel}`:'Also nearby'} — listed on Google
              <span style={{ fontSize:13, fontWeight:500, color:'rgba(255,255,255,0.3)', marginLeft:8 }}>({sorted.length})</span>
            </h2>
            <div style={{ display:'flex', gap:6 }}>
              {(['distance','rating'] as const).map(s=><button key={s} onClick={()=>setSortBy(s)} style={tog(sortBy===s)}>{s==='distance'?'📍 Nearest':'⭐ Top Rated'}</button>)}
            </div>
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill,minmax(min(290px,100%),1fr))', gap:14 }}>
            {sorted.map(p => {
              const emoji=FOOD_EMOJI[p.food_type]??'🍽️'
              const dist=distRef?haversine(distRef.lat,distRef.lng,p.lat!,p.lng!):null
              const eta=dist?Math.round((dist/30)*60):null
              const gUrl=`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}&query_place_id=${encodeURIComponent(p.place_id)}`
              return (
                <div key={p.place_id} style={{ background:'rgba(255,255,255,0.04)', border:'1px solid rgba(124,58,237,0.28)', borderRadius:16, padding:18, display:'flex', flexDirection:'column', gap:8, minWidth:0 }}>
                  <div style={{ fontWeight:800, fontSize:15, color:'#fff', lineHeight:1.3, overflowWrap:'anywhere' }}>{emoji} {p.name}</div>
                  <div style={{ fontSize:11, fontWeight:700, color:'#a78bfa', textTransform:'uppercase', letterSpacing:'.05em' }}>{FOOD_LABEL[p.food_type]??'Food business'} · on Google</div>
                  {p.rating!=null && <div style={{ fontSize:13, color:'#f59e0b', fontWeight:600 }}>★ {Number(p.rating).toFixed(1)}</div>}
                  {p.address && <div style={{ fontSize:12, color:'rgba(255,255,255,0.4)', lineHeight:1.5, overflowWrap:'anywhere' }}>{p.address}</div>}
                  {dist!=null && <div style={{ fontSize:12, color:'rgba(255,255,255,0.3)' }}>📍 {dist.toFixed(1)} mi{centerLat!=null ? ` from ${searchLabel??'search'}` : ''} · ~{eta} min drive</div>}
                  <div style={{ display:'flex', flexWrap:'wrap', gap:6, marginTop:4 }}>
                    <a href={gUrl} target="_blank" rel="noopener noreferrer" style={{ padding:'8px 12px', background:'rgba(124,58,237,0.2)', border:'1px solid rgba(124,58,237,0.45)', color:'#c4b5fd', borderRadius:10, textDecoration:'none', fontSize:12, fontWeight:700 }}>View on Google Maps</a>
                    <button onClick={()=>setClaimPlace(p)} style={{ padding:'8px 12px', background:'rgba(249,115,22,0.15)', border:'1px solid rgba(249,115,22,0.35)', color:'#fb923c', borderRadius:10, fontSize:12, fontWeight:700, cursor:'pointer' }}>Your business? Claim it</button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {claimPlace  && <ClaimModal  place={claimPlace}  onClose={()=>setClaimPlace(null)}  />}
    </div>
  )
}
