// @ts-nocheck
'use client'
import { useEffect, useState } from 'react'

// Dashboard → Share: every link worth posting, each with its own preview
// picture. "Share" opens the phone's share sheet (Facebook, WhatsApp…);
// on a computer it copies the link.
export function ShareLinks({ sections }: { sections: { title: string; hint?: string; rows: { label: string; sub?: string; path: string }[] }[] }) {
  const [origin, setOrigin] = useState('https://www.thefoodtaxi.com')
  const [copied, setCopied] = useState('')
  useEffect(() => { setOrigin(window.location.origin) }, [])
  const share = async (path: string, label: string) => {
    const url = origin + path
    if (navigator.share) { navigator.share({ title: label, url }).catch(() => {}); return }
    try { await navigator.clipboard.writeText(url); setCopied(path); setTimeout(() => setCopied(''), 2500) } catch {}
  }
  const copy = async (path: string) => { try { await navigator.clipboard.writeText(origin + path); setCopied(path); setTimeout(() => setCopied(''), 2500) } catch {} }
  const btn = (bg: string, fg: string) => ({ padding: '8px 12px', borderRadius: 10, border: 'none', background: bg, color: fg, fontWeight: 800, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' as const })
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 14, padding: '12px 14px', fontSize: 13, color: '#9a3412', lineHeight: 1.5 }}>
        Each link shows its own picture when you post it on Facebook, WhatsApp or Instagram stories — your logo with the deal, dish, stop or notice. Tap <b>Share</b> on your phone to post it straight away.
      </div>
      {sections.filter(s => s.rows.length).map(s => (
        <div key={s.title} style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 14, padding: '14px 14px 6px' }}>
          <div style={{ fontWeight: 900, fontSize: 15, color: '#111' }}>{s.title}</div>
          {s.hint && <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>{s.hint}</div>}
          <div style={{ marginTop: 8 }}>
            {s.rows.map(r => (
              <div key={r.path} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid #f3f4f6', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 160px', minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: '#111', overflowWrap: 'anywhere' }}>{r.label}</div>
                  {r.sub && <div style={{ fontSize: 12, color: '#6b7280', overflowWrap: 'anywhere' }}>{r.sub}</div>}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <a href={r.path} target="_blank" rel="noopener" style={{ ...btn('#f3f4f6', '#374151'), textDecoration: 'none' }}>View</a>
                  <button onClick={() => copy(r.path)} style={btn('#eef2ff', '#3730a3')}>{copied === r.path ? '✓ Copied' : 'Copy link'}</button>
                  <button onClick={() => share(r.path, r.label)} style={btn('#f97316', '#fff')}>↗ Share</button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
