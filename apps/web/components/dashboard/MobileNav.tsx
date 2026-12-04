// @ts-nocheck
'use client'
// The dashboard menu on a phone.
//
// It used to be one long strip you had to swipe sideways: fiddly under a
// thumb (the page tried to scroll up and down at the same time) and most of
// the menu was hidden off the edge. Now it is five fixed buttons that never
// scroll — the four used most, plus "More" — and "More" opens the whole menu
// on one screen, grouped, with large buttons. Nothing is hidden and nothing
// needs a sideways swipe.
import { useEffect, useState } from 'react'
import { NAV_ITEMS, NAV_GROUPS } from './navItems'

const PRIMARY = [
  { icon: '📊', label: 'Home', href: '/dashboard' },
  { icon: '📦', label: 'Orders', href: '/dashboard/orders' },
  { icon: '🧾', label: 'POS', href: '/dashboard/pos' },
  { icon: '🗺️', label: 'Tracking', href: '/dashboard/tracking' },
]

export function MobileNav({ activeHref = '' }: { activeHref?: string }) {
  const [open, setOpen] = useState(false)

  // While the menu is open the page behind must not scroll under the finger.
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [open])

  const inPrimary = PRIMARY.some(p => p.href === activeHref)

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <nav className="ftm-bar" aria-label="Main menu">
        {PRIMARY.map(p => (
          <a key={p.href} href={p.href} className={`ftm-tab${p.href === activeHref ? ' ftm-on' : ''}`} aria-current={p.href === activeHref ? 'page' : undefined}>
            <span className="ftm-ico" aria-hidden="true">{p.icon}</span>
            <span className="ftm-lbl">{p.label}</span>
          </a>
        ))}
        <button type="button" className={`ftm-tab${open || (!inPrimary && activeHref) ? ' ftm-on' : ''}`} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}>
          <span className="ftm-ico" aria-hidden="true">☰</span>
          <span className="ftm-lbl">More</span>
        </button>
      </nav>

      {open && (
        <div className="ftm-sheet" role="dialog" aria-modal="true" aria-label="All menu options">
          <div className="ftm-head">
            <b>Menu</b>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close menu">✕ Close</button>
          </div>
          <div className="ftm-scroll">
            {NAV_GROUPS.map(g => (
              <section key={g}>
                <h3>{g}</h3>
                <div className="ftm-grid">
                  {NAV_ITEMS.filter(i => i.group === g).map(i => (
                    <a key={i.href} href={i.href} className={i.href === activeHref ? 'ftm-here' : ''} aria-current={i.href === activeHref ? 'page' : undefined}>
                      <span aria-hidden="true">{i.icon}</span>
                      <em>{i.label}</em>
                    </a>
                  ))}
                </div>
              </section>
            ))}
            <div className="ftm-foot">
              <a href="/">← Public site</a>
              <a href="/api/auth/logout" className="ftm-out">🚪 Sign out</a>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

const CSS = `
.ftm-bar{display:none}
@media(max-width:700px){
  .ftm-bar{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));position:fixed;left:0;right:0;bottom:0;z-index:200;background:#fff;border-top:1px solid #e5e7eb;padding:4px 4px calc(6px + env(safe-area-inset-bottom));box-shadow:0 -2px 10px rgba(0,0,0,.06);touch-action:manipulation;-webkit-user-select:none;user-select:none}
}
.ftm-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:54px;padding:4px 2px;border:none;background:none;border-radius:12px;color:#6b7280;text-decoration:none;font-family:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;min-width:0}
.ftm-tab:active{background:#f3f4f6}
.ftm-ico{font-size:22px;line-height:1}
.ftm-lbl{font-size:11px;font-weight:700;line-height:1.1;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ftm-on{color:#ea580c;background:#fff7ed}
.ftm-sheet{position:fixed;inset:0;z-index:300;background:#f5f6fa;display:flex;flex-direction:column;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
.ftm-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:calc(12px + env(safe-area-inset-top)) 16px 12px;background:#fff;border-bottom:1px solid #e5e7eb;flex-shrink:0}
.ftm-head b{font-size:19px;font-weight:900;color:#111}
.ftm-head button{min-height:44px;padding:0 16px;border-radius:12px;border:none;background:#111827;color:#fff;font-size:14px;font-weight:800;font-family:inherit;cursor:pointer}
.ftm-scroll{flex:1;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y;padding:6px 14px calc(28px + env(safe-area-inset-bottom))}
.ftm-scroll h3{font-size:11px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:#6b7280;margin:16px 2px 8px}
.ftm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px}
.ftm-grid a{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;min-height:78px;padding:10px 6px;border-radius:14px;background:#fff;border:1px solid #e5e7eb;text-decoration:none;color:#111;text-align:center;-webkit-tap-highlight-color:transparent}
.ftm-grid a:active{background:#f3f4f6}
.ftm-grid a span{font-size:26px;line-height:1}
.ftm-grid a em{font-style:normal;font-size:12.5px;font-weight:700;line-height:1.2;overflow-wrap:anywhere}
.ftm-grid a.ftm-here{border-color:#f97316;background:#fff7ed;color:#c2410c}
.ftm-foot{display:flex;justify-content:space-between;gap:10px;margin-top:22px}
.ftm-foot a{flex:1;text-align:center;padding:14px 10px;border-radius:12px;background:#fff;border:1px solid #e5e7eb;font-size:14px;font-weight:700;color:#4f46e5;text-decoration:none}
.ftm-foot a.ftm-out{color:#dc2626}
`
