// @ts-nocheck
'use client'
import { useState } from 'react'

// Share this notice's own link (its preview shows the notice, not the whole
// van page). Uses the phone's share sheet, or copies the link on a computer.
export function ShareNoticeButton({ url, title, style, label = '↗ Share this notice' }: { url: string; title: string; style?: any; label?: string }) {
  const [copied, setCopied] = useState(false)
  const share = async () => {
    if (navigator.share) { navigator.share({ title, url }).catch(() => {}); return }
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2500) } catch {}
  }
  return (
    <button onClick={share} style={{ padding: '12px 18px', borderRadius: 12, border: '1px solid rgba(248,113,113,0.5)', background: 'rgba(220,38,38,0.18)', color: '#fecaca', fontWeight: 800, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', ...style }}>
      {copied ? '✓ Link copied' : label}
    </button>
  )
}
