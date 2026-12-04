// @ts-nocheck
'use client'
// The phone's own GPS, sent to FoodTaxi while a FoodTaxi screen is open.
// Shared by the dashboard Tracking page and the Driver screen so there is
// exactly one implementation of "go live".
//
// What a web page can and cannot do: it can keep the screen awake and send a
// position every few seconds for as long as it is the screen in front. The
// phone stops it the moment the screen locks or another app is opened — that
// is the operating system's rule, not something this code can get round. So
// everything here is about (a) keeping the screen on, (b) noticing the moment
// sending stops, and (c) picking straight back up without being asked.
import { useCallback, useEffect, useRef, useState } from 'react'

const MIN_SEND_GAP_MS = 5000
const MAX_ACCURACY_M = 150

export function useVanGps(vanId: string) {
  const [sharing, setSharing] = useState(false)
  const [sent, setSent] = useState(0)
  const [failed, setFailed] = useState(0)
  const [accuracy, setAccuracy] = useState<number | null>(null)
  const [lastSentAt, setLastSentAt] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [gap, setGap] = useState('')
  const [awake, setAwake] = useState(false)

  const watchRef = useRef<any>(null)
  const wakeRef = useRef<any>(null)
  const lastSentRef = useRef(0)
  const lastFixRef = useRef(0)
  const lastAccRef = useRef(99999)
  const hiddenAtRef = useRef<number | null>(null)
  const sharingRef = useRef(false)
  useEffect(() => { sharingRef.current = sharing }, [sharing])

  const storeKey = `ft-live-${vanId}`
  const remember = (on: boolean) => { try { on ? localStorage.setItem(storeKey, '1') : localStorage.removeItem(storeKey) } catch {} }

  const acquireWake = useCallback(async () => {
    try {
      const lock = await (navigator as any).wakeLock?.request?.('screen')
      if (lock) {
        wakeRef.current = lock
        setAwake(true)
        lock.addEventListener?.('release', () => { setAwake(false); if (wakeRef.current === lock) wakeRef.current = null })
      }
    } catch { setAwake(false) }
  }, [])

  const startWatch = useCallback(() => {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current)
    watchRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const acc = pos.coords.accuracy ?? 9999
        const now = Date.now()
        lastFixRef.current = now
        // Coarse fixes (Wi-Fi / mast guesses) can be miles out — wait for real GPS.
        if (acc > MAX_ACCURACY_M) return
        const throttled = now - lastSentRef.current < MIN_SEND_GAP_MS
        const bigImprovement = acc < lastAccRef.current - 40
        if (throttled && !bigImprovement) return
        lastSentRef.current = now
        lastAccRef.current = acc
        setAccuracy(Math.round(acc))
        try {
          const res = await fetch(`/api/tracking/${vanId}/location`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, heading: pos.coords.heading ?? null, speed: pos.coords.speed ?? null, accuracy: acc, timestamp: pos.timestamp }),
          })
          if (res.ok) { setSent(n => n + 1); setFailed(0); setLastSentAt(Date.now()); setError('') }
          else {
            setFailed(n => n + 1)
            if (res.status === 401) setError('You have been signed out. Sign in again to keep sending.')
            else if (res.status === 403) setError('This account is not allowed to send positions for this van.')
          }
        } catch { setFailed(n => n + 1) }   // no signal: the next fix is sent as soon as it returns
      },
      (err) => setError(err.code === 1 ? 'Location is switched off for FoodTaxi. Allow location for this site in your phone settings, then try again.' : `GPS problem: ${err.message}`),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    )
  }, [vanId])

  const goLive = useCallback(async () => {
    setError(''); setGap('')
    if (!navigator.geolocation) { setError('This phone does not support GPS in the browser.'); return }
    try {
      await fetch(`/api/tracking/${vanId}/start`, { method: 'POST' }).catch(() => {})
      await acquireWake()
      lastFixRef.current = Date.now()
      startWatch()
      setSharing(true)
      remember(true)
    } catch (e: any) { setError(e.message) }
  }, [vanId, acquireWake, startWatch]) // eslint-disable-line react-hooks/exhaustive-deps

  const stop = useCallback(async () => {
    if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current)
    watchRef.current = null
    try { await wakeRef.current?.release?.() } catch {}
    wakeRef.current = null
    remember(false)
    setSharing(false)
    await fetch(`/api/tracking/${vanId}/stop`, { method: 'POST' }).catch(() => {})
  }, [vanId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Was live when this screen was last closed (phone restarted the app,
    // page reloaded, driver came back from another app)? Carry on by itself.
    try { if (localStorage.getItem(storeKey) === '1') goLive() } catch {}

    // The phone drops the screen-on lock and stops GPS whenever this page goes
    // to the background. Say that it happened, and pick straight back up.
    const onVis = () => {
      if (!sharingRef.current) return
      if (document.visibilityState === 'hidden') { hiddenAtRef.current = Date.now(); return }
      const from = hiddenAtRef.current
      hiddenAtRef.current = null
      if (from && Date.now() - from > 20000) {
        const f = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        setGap(`Tracking stopped from ${f(from)} to ${f(Date.now())} because this screen was not open. Customers saw the van's last position during that time.`)
      }
      acquireWake(); startWatch()
    }
    // Some phones only grant the screen-on lock after a touch.
    const onTouch = () => { if (sharingRef.current && !wakeRef.current) acquireWake() }
    // If GPS goes quiet for 30 seconds while the page is on screen, restart it.
    const watchdog = setInterval(() => {
      if (sharingRef.current && document.visibilityState === 'visible' && Date.now() - lastFixRef.current > 30000) { lastFixRef.current = Date.now(); startWatch() }
    }, 10000)
    document.addEventListener('visibilitychange', onVis)
    document.addEventListener('pointerdown', onTouch)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      document.removeEventListener('pointerdown', onTouch)
      clearInterval(watchdog)
      if (watchRef.current != null) navigator.geolocation.clearWatch(watchRef.current)
      try { wakeRef.current?.release?.() } catch {}
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return { sharing, sent, failed, accuracy, lastSentAt, error, gap, awake, goLive, stop, clearGap: () => setGap('') }
}
