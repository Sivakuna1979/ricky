// @ts-nocheck
'use client'
import { useState } from 'react'

export function StopAlertOff({ id, off }: { id: string; off: boolean }) {
  const [done, setDone] = useState(off)
  const [busy, setBusy] = useState(false)
  if (done) return <p style={{ marginTop: 16, color: '#86efac', fontWeight: 700 }}>✓ Alerts for this stop are off.</p>
  return (
    <button disabled={busy} onClick={async () => { setBusy(true); await fetch(`/api/stop-alerts?id=${id}`, { method: 'DELETE' }).catch(() => {}); setDone(true); setBusy(false) }}
      style={{ marginTop: 16, width: '100%', padding: 14, borderRadius: 12, border: 'none', background: '#ef4444', color: '#fff', fontWeight: 800, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }}>
      {busy ? 'Turning off…' : '🔕 Turn off these alerts'}
    </button>
  )
}
