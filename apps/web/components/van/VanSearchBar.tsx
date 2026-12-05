'use client'
// @ts-nocheck

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { VAN_TYPES } from '@/lib/utils/constants'
import { MY_LOCATION_LABEL, isLocationPlaceholder, parseLatLng } from '@/lib/search/coords'

export function VanSearchBar({ initialPostcode = '', initialLat, initialLng, initialType = '' }: { initialPostcode?: string; initialLat?: number; initialLng?: number; initialType?: string }) {
  const router = useRouter()
  const [postcode, setPostcode] = useState(initialPostcode)
  const [type, setType] = useState(initialType)
  const [locating, setLocating] = useState(false)
  const [locError, setLocError] = useState('')
  // The device position behind a "use my location" search, and the text the
  // box showed for it. While the box still shows that text the search stays
  // on the exact position; once the customer types something else it's a
  // normal place search again.
  const [coords, setCoords] = useState<{ lat: number; lng: number; text: string } | null>(
    initialLat != null && initialLng != null ? { lat: initialLat, lng: initialLng, text: initialPostcode } : null
  )

  const go = (text: string, at: { lat: number; lng: number } | null, withType: string) => {
    const params = new URLSearchParams()
    if (text) params.set('postcode', text)
    if (at) {
      params.set('lat', String(at.lat))
      params.set('lng', String(at.lng))
    }
    if (withType) params.set('type', withType)
    router.push(`/search?${params.toString()}`)
  }

  const locateMe = () => {
    if (!navigator.geolocation) {
      setLocError('Location not supported on this browser.')
      return
    }
    setLocating(true)
    setLocError('')
    const found = async (pos: GeolocationPosition) => {
      const { latitude: lat, longitude: lng } = pos.coords
      // Show the nearest postcode in the box when we can find one; otherwise
      // a plain "My location" — never raw coordinates.
      let text = MY_LOCATION_LABEL
      try {
        const res = await fetch(`https://api.postcodes.io/postcodes?lon=${lng}&lat=${lat}&limit=1`)
        const data = await res.json()
        const nearest = data?.result?.[0]?.postcode
        if (nearest) text = nearest
      } catch { /* the search works from the position alone */ }
      setPostcode(text)
      setCoords({ lat, lng, text })
      setLocating(false)
      go(text, { lat, lng }, type)
    }
    const failed = (err: GeolocationPositionError) => {
      setLocating(false)
      if (err.code === 1) setLocError('Location access denied. Go to Settings → Safari → Location → Allow.')
      else if (err.code === 3) setLocError('Location timed out. Please try again or enter your postcode.')
      else setLocError('Could not get your location. Please enter your postcode instead.')
    }
    // A position from the last minute is fine for "what's near me" — demanding
    // a brand-new GPS fix times out indoors and while the map is already
    // tracking. If the precise attempt still fails, one quicker, coarser try.
    navigator.geolocation.getCurrentPosition(
      found,
      (err) => {
        if (err.code === 1) { failed(err); return }
        navigator.geolocation.getCurrentPosition(found, failed, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 })
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    )
  }

  const search = (withType: string = type) => {
    const text = postcode.trim()
    const at = coords && text === coords.text ? { lat: coords.lat, lng: coords.lng } : null
    // "My location" with no position behind it means nothing was looked up yet.
    if (!at && isLocationPlaceholder(text) && !parseLatLng(text)) { locateMe(); return }
    go(text, at, withType)
  }

  return (
    <div style={{ maxWidth: 680, margin: '0 auto', width: '100%' }}>
      <style dangerouslySetInnerHTML={{ __html: `@media(max-width:560px){.ft-sb-divider{display:none!important}.ft-sb-type{flex:1 1 100%!important;border-top:1px solid rgba(255,255,255,0.1)}.ft-sb-type select{flex:1;max-width:none!important}.ft-sb-btn{flex:1 1 100%!important}}` }} />
      {/* Search pill */}
      <div style={{
        display: 'flex',
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 0,
        background: 'rgba(255,255,255,0.07)',
        border: '1px solid rgba(255,255,255,0.14)',
        borderRadius: 18,
        padding: 6,
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
        boxShadow: '0 8px 32px rgba(0,0,0,0.3)',
      }}>
        {/* Location input */}
        <div style={{ flex: '1 1 160px', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', minWidth: 0 }}>
          <span style={{ fontSize: 18, flexShrink: 0 }}>📍</span>
          <input
            value={postcode}
            onChange={e => setPostcode(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && search()}
            placeholder="Postcode or town..."
            style={{
              background: 'none',
              border: 'none',
              outline: 'none',
              color: '#fff',
              fontSize: 15,
              fontWeight: 500,
              width: '100%',
              minWidth: 0,
            }}
          />
        </div>

        {/* Use my location button */}
        <button
          onClick={locateMe}
          disabled={locating}
          title="Use my current location"
          style={{ background: 'none', border: 'none', cursor: locating ? 'wait' : 'pointer', padding: '10px 10px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, opacity: locating ? 0.6 : 1 }}
        >
          {locating
            ? <span style={{ fontSize: 18, animation: 'spin 1s linear infinite', display: 'inline-block' }}>⏳</span>
            : <span style={{ fontSize: 20 }} title="Use my location">🎯</span>
          }
        </button>

        {/* Divider */}
        <div className="ft-sb-divider" style={{ width: 1, background: 'rgba(255,255,255,0.1)', margin: '8px 0', flexShrink: 0, alignSelf: 'stretch' }} />

        {/* Type select */}
        <div className="ft-sb-type" style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center', padding: '10px 14px', gap: 8, minWidth: 130 }}>
          <span style={{ fontSize: 16, flexShrink: 0 }}>🍽️</span>
          <select
            value={type}
            onChange={e => setType(e.target.value)}
            style={{
              background: 'none',
              border: 'none',
              outline: 'none',
              color: type ? '#fff' : 'rgba(255,255,255,0.45)',
              fontSize: 14,
              fontWeight: 500,
              cursor: 'pointer',
              minWidth: 100,
              maxWidth: 160,
            }}
          >
            <option value="" style={{ background: '#0a0f1e', color: '#fff' }}>All types</option>
            {VAN_TYPES.map(t => (
              <option key={t.value} value={t.value} style={{ background: '#0a0f1e', color: '#fff' }}>{t.label}</option>
            ))}
          </select>
        </div>

        {/* Search button */}
        <button
          className="ft-sb-btn"
          onClick={() => search()}
          style={{
            flex: '0 0 auto',
            padding: '13px 28px',
            borderRadius: 13,
            border: 'none',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: 15,
            color: '#fff',
            background: 'linear-gradient(135deg,#f97316 0%,#ea580c 100%)',
            boxShadow: '0 4px 18px rgba(249,115,22,0.4)',
            whiteSpace: 'nowrap',
            letterSpacing: '-0.01em',
          }}
        >
          Find Vans 🔍
        </button>
      </div>

      {/* Use my location button — prominent */}
      <div style={{ marginTop: 12, textAlign: 'center' }}>
        <button
          onClick={locateMe}
          disabled={locating}
          style={{
            background: locating ? 'rgba(251,191,36,.15)' : 'rgba(251,191,36,.18)',
            border: '1.5px solid rgba(251,191,36,.5)',
            borderRadius: 12,
            cursor: locating ? 'wait' : 'pointer',
            color: '#fbbf24',
            fontSize: 14,
            fontWeight: 700,
            padding: '10px 22px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
          }}
        >
          {locating ? '⏳ Finding your location…' : '📍 Use my current location'}
        </button>
        {locError && (
          <div style={{ marginTop: 8, fontSize: 12, color: '#f87171', fontWeight: 500 }}>
            ⚠️ {locError}
          </div>
        )}
      </div>

      {/* Quick-filter tags */}
      <div style={{ marginTop: 16, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
        {[
          { label: '🐟 Fish & Chips', value: 'fish_and_chips' },
          { label: '🍔 Burgers',      value: 'burger'         },
          { label: '☕ Coffee',       value: 'coffee'         },
          { label: '🍕 Pizza',        value: 'pizza'          },
          { label: '🍦 Ice Cream',    value: 'ice_cream'      },
        ].map(tag => (
          <button
            key={tag.value}
            onClick={() => { setType(tag.value); search(tag.value) }}
            style={{
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.1)',
              color: 'rgba(255,255,255,0.55)',
              fontSize: 12,
              padding: '6px 14px',
              borderRadius: 20,
              cursor: 'pointer',
              fontWeight: 500,
            }}
          >
            {tag.label}
          </button>
        ))}
      </div>
    </div>
  )
}
