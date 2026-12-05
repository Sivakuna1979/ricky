// @ts-nocheck
'use client'
// Closures & Holidays — the owner's (or an authorised driver's) screen for
// saying "the van is not out on this date". Saving publishes straight away:
// the public van page, the tracking page and checkout all read the same
// closure. The weekly schedule is never changed by anything here.
import { useCallback, useEffect, useState } from 'react'

const card = { borderRadius: 14, background: '#fff', border: '1px solid #e5e7eb', padding: 16, marginBottom: 14 }
const label = { fontSize: 12, fontWeight: 700, color: '#374151', display: 'block', marginBottom: 5 }
const input = { width: '100%', padding: '11px 12px', borderRadius: 10, border: '1px solid #d1d5db', fontSize: 16, background: '#fff', boxSizing: 'border-box', fontFamily: 'inherit', color: '#111' } as any
const btn = (bg = '#f3f4f6', color = '#374151') => ({ padding: '9px 13px', borderRadius: 10, border: 'none', background: bg, color, fontWeight: 700, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' } as any)

const fmt = (d: string, o: any) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }).format(new Date(`${d}T12:00:00Z`))
const long = (d: string) => fmt(d, { weekday: 'long', day: 'numeric', month: 'long' })
const short = (d: string) => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' })
const range = (a: string, b: string) => (a === b ? long(a) : `${short(a)} – ${short(b)}`)
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
const daysIn = (a: string, b: string) => { const out: string[] = []; for (let d = a; d <= b && out.length < 62; d = plus(d, 1)) out.push(d); return out }

const EMPTY = { start_date: '', end_date: '', reason: 'holiday', reason_text: '', show_reason: false, announcement: '' }

export function ClosuresManager({ vans }: { vans: { id: string; name: string }[] }) {
  const [vanId, setVanId] = useState(vans[0]?.id ?? '')
  // Each closure has its own public page (/closed/<id>) whose link preview
  // shows the logo and the notice — that's the link to post on Facebook.
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const shareNotice = async (c: any) => {
    const url = `${window.location.origin}/closed/${c.id}`
    if (navigator.share) { navigator.share({ title: 'Closure notice', url }).catch(() => {}); return }
    try { await navigator.clipboard.writeText(url); setCopiedId(c.id); setTimeout(() => setCopiedId(null), 2500) } catch {}
  }
  const [state, setState] = useState<any>(null)        // { ready, today, reasons, closures }
  const [form, setForm] = useState<any>(EMPTY)
  const [editing, setEditing] = useState<string | null>(null)
  const [isRange, setIsRange] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<any>(null)        // the closure just published, with any orders still booked
  const [showPast, setShowPast] = useState(false)
  const [openDays, setOpenDays] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!vanId) return
    try {
      const r = await fetch(`/api/closures?van_id=${vanId}`, { cache: 'no-store' })
      const d = await r.json()
      if (r.ok) setState(d); else setError(d.error ?? 'Could not load closures.')
    } catch { setError('No connection — please try again.') }
  }, [vanId])
  useEffect(() => { setState(null); setSaved(null); setEditing(null); setForm(EMPTY); load() }, [load])

  const today = state?.today ?? ''
  const reasons = state?.reasons ?? {}
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }))
  const quick = (offset: number) => { const d = plus(today, offset); setIsRange(false); setEditing(null); setForm({ ...EMPTY, start_date: d, end_date: d, reason: offset === 0 ? 'emergency' : 'holiday' }); setSaved(null); setError(''); document.getElementById('closure-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  const submit = async () => {
    setError(''); setSaved(null)
    if (!form.start_date) { setError('Choose the date the van is closed.'); return }
    const body = { ...form, end_date: isRange ? (form.end_date || form.start_date) : form.start_date, van_id: vanId }
    setBusy('save')
    try {
      const r = await fetch(editing ? `/api/closures/${editing}` : '/api/closures', { method: editing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) { setError(d.error ?? 'Could not save the closure.'); return }
      setSaved({ ...d.closure, wasEdit: !!editing })
      setForm(EMPTY); setEditing(null); setIsRange(false)
      await load()
    } catch { setError('No connection — please try again.') } finally { setBusy('') }
  }

  const startEdit = (c: any) => {
    setEditing(c.id); setSaved(null); setError('')
    setIsRange(c.start_date !== c.end_date)
    setForm({ start_date: c.start_date, end_date: c.end_date, reason: c.reason ?? 'other', reason_text: c.reason_text ?? '', show_reason: !!c.show_reason, announcement: c.announcement ?? '' })
    document.getElementById('closure-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const remove = async (c: any) => {
    if (!confirm(`Reopen ${range(c.start_date, c.end_date)}? Customers will be able to order for ${c.start_date === c.end_date ? 'that day' : 'those days'} again.`)) return
    setBusy(c.id); setSaved(null)
    await fetch(`/api/closures/${c.id}`, { method: 'DELETE' }).catch(() => {})
    setBusy(''); await load()
  }
  const reopenDay = async (c: any, date: string) => {
    if (!confirm(`Reopen ${long(date)} only? The other days stay closed.`)) return
    setBusy(c.id)
    await fetch(`/api/closures/${c.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'reopen_date', date }) }).catch(() => {})
    setBusy(''); await load()
  }

  if (!vans.length) return <div style={card}>Add a van first, then you can set its closures here.</div>

  const closures = state?.closures ?? []
  const upcoming = closures.filter((c: any) => c.end_date >= today)
  const past = closures.filter((c: any) => c.end_date < today).reverse()
  const preview = form.announcement.trim()
    || (form.start_date ? `We will not be operating ${isRange && form.end_date && form.end_date !== form.start_date ? `from ${long(form.start_date)} to ${long(form.end_date)}` : form.start_date === today ? 'today' : form.start_date === plus(today, 1) ? 'tomorrow' : `on ${long(form.start_date)}`}. We apologise for any inconvenience and look forward to seeing you on our next scheduled visit.` : '')

  const ordersWarning = (c: any) => c.openOrders?.length > 0 && (
    <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', fontSize: 13, color: '#991b1b', lineHeight: 1.5 }}>
      <b>⚠️ {c.openOrders.length} order{c.openOrders.length === 1 ? ' is' : 's are'} already booked for {c.start_date === c.end_date ? 'this date' : 'these dates'}.</b> Closing does not cancel them. Contact each customer and cancel or refund the order from your Orders screen.
      <div style={{ marginTop: 6 }}>
        {c.openOrders.slice(0, 6).map((o: any) => (
          <div key={o.id}>• #{o.order_number ?? String(o.id).slice(0, 6)} — {o.guest_name ?? 'Customer'}{o.pickup_location ? `, ${o.pickup_location}` : ''} ({short(o.service_date)}) · £{Number(o.total ?? 0).toFixed(2)}</div>
        ))}
        {c.openOrders.length > 6 && <div>…and {c.openOrders.length - 6} more</div>}
      </div>
      <a href="/dashboard/orders" style={{ display: 'inline-block', marginTop: 8, ...btn('#991b1b', '#fff'), textDecoration: 'none' }}>Open Orders →</a>
    </div>
  )

  return (
    <div>
      {vans.length > 1 && (
        <div style={card}>
          <label style={label}>Which van?</label>
          <select value={vanId} onChange={e => setVanId(e.target.value)} style={input}>
            {vans.map(v => <option key={v.id} value={v.id}>{v.name || 'Unnamed van'}</option>)}
          </select>
          <div style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>A closure only ever applies to the van chosen here. Your other vans carry on as normal.</div>
        </div>
      )}

      {state && !state.ready && (
        <div style={{ ...card, background: '#fef3c7', border: '1px solid #fcd34d', color: '#92400e', fontSize: 13, lineHeight: 1.55 }}>
          <b>One step needed before closures can be saved.</b> This feature needs a small database update that has not been run yet. Until it is, nothing you enter here can be published.
        </div>
      )}

      {/* Close a date */}
      <div style={card} id="closure-form">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: '#111' }}>{editing ? '✏️ Edit closure' : '🔴 Close the van'}</div>
          {!editing && today && (
            <div style={{ display: 'flex', gap: 6 }}>
              <button onClick={() => quick(0)} style={btn('#fee2e2', '#991b1b')}>Close today</button>
              <button onClick={() => quick(1)} style={btn('#ffedd5', '#9a3412')}>Close tomorrow</button>
            </div>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <div>
            <label style={label} htmlFor="cl-start">{isRange ? 'First day closed' : 'Date closed'}</label>
            <input id="cl-start" type="date" value={form.start_date} min={editing ? undefined : today} onChange={e => set('start_date', e.target.value)} style={input} />
          </div>
          {isRange && (
            <div>
              <label style={label} htmlFor="cl-end">Last day closed</label>
              <input id="cl-end" type="date" value={form.end_date} min={form.start_date || today} onChange={e => set('end_date', e.target.value)} style={input} />
            </div>
          )}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#374151', margin: '10px 0 14px', cursor: 'pointer' }}>
          <input type="checkbox" checked={isRange} onChange={e => { setIsRange(e.target.checked); if (!e.target.checked) set('end_date', form.start_date) }} style={{ width: 18, height: 18 }} />
          Closed for more than one day (a holiday)
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <div>
            <label style={label} htmlFor="cl-reason">Reason <span style={{ fontWeight: 400, color: '#9ca3af' }}>(optional)</span></label>
            <select id="cl-reason" value={form.reason} onChange={e => set('reason', e.target.value)} style={input}>
              {Object.entries(reasons).map(([k, v]: any) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label style={label} htmlFor="cl-reason-text">Or in your own words</label>
            <input id="cl-reason-text" value={form.reason_text} maxLength={80} onChange={e => set('reason_text', e.target.value)} placeholder="e.g. Family wedding" style={input} />
          </div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#374151', margin: '10px 0 14px', cursor: 'pointer' }}>
          <input type="checkbox" checked={form.show_reason} onChange={e => set('show_reason', e.target.checked)} style={{ width: 18, height: 18 }} />
          Show the reason to customers
        </label>

        <label style={label} htmlFor="cl-msg">Message to customers <span style={{ fontWeight: 400, color: '#9ca3af' }}>(leave empty to use the standard one)</span></label>
        <textarea id="cl-msg" value={form.announcement} maxLength={500} rows={3} onChange={e => set('announcement', e.target.value)} placeholder="We will not be operating tomorrow. We apologise for any inconvenience…" style={{ ...input, resize: 'vertical' }} />

        {form.start_date && (
          <div style={{ marginTop: 12, padding: '12px 14px', borderRadius: 12, background: '#0d1427', color: '#fff' }}>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '.06em', color: '#9ca3af', marginBottom: 4 }}>WHAT CUSTOMERS WILL SEE</div>
            <div style={{ fontSize: 14, fontWeight: 900, color: '#fca5a5' }}>🔴 CLOSED — {(isRange && form.end_date && form.end_date !== form.start_date ? `${long(form.start_date)} to ${long(form.end_date)}` : long(form.start_date)).toUpperCase()}</div>
            <div style={{ fontSize: 13, color: '#e5e7eb', marginTop: 4, lineHeight: 1.5 }}>{preview}</div>
            {form.show_reason && <div style={{ fontSize: 12, color: '#9ca3af', marginTop: 4 }}>Reason: {form.reason_text.trim() || reasons[form.reason] || 'Other'}</div>}
          </div>
        )}

        {error && <div style={{ marginTop: 12, fontSize: 13, fontWeight: 700, color: '#b91c1c' }}>⚠️ {error}</div>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
          <button onClick={submit} disabled={busy === 'save' || (state && !state.ready)} style={{ ...btn('#dc2626', '#fff'), padding: '13px 20px', fontSize: 15, opacity: busy === 'save' || (state && !state.ready) ? 0.6 : 1 }}>
            {busy === 'save' ? 'Saving…' : editing ? 'Save changes' : 'Close & publish now'}
          </button>
          {editing && <button onClick={() => { setEditing(null); setForm(EMPTY); setIsRange(false); setError('') }} style={{ ...btn(), padding: '13px 16px' }}>Cancel</button>}
        </div>
        <div style={{ fontSize: 12, color: '#6b7280', marginTop: 10, lineHeight: 1.5 }}>
          Published straight away on your van page, tracking page and checkout. Your weekly schedule is not changed — the round is back as normal on the next day you are open.
        </div>
      </div>

      {saved && (
        <div style={{ ...card, background: '#ecfdf5', border: '1px solid #6ee7b7' }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: '#065f46' }}>✅ {saved.wasEdit ? 'Closure updated' : 'Closed and published'} — {range(saved.start_date, saved.end_date)}</div>
          <div style={{ fontSize: 13, color: '#047857', marginTop: 4 }}>Customers can no longer order for {saved.start_date === saved.end_date ? 'that day' : 'those days'}.</div>
          {ordersWarning(saved)}
        </div>
      )}

      {/* Upcoming */}
      <div style={card}>
        <div style={{ fontWeight: 800, fontSize: 15, color: '#111', marginBottom: 4 }}>📅 Upcoming closures</div>
        {!state ? <div style={{ fontSize: 13, color: '#9ca3af' }}>Loading…</div>
          : upcoming.length === 0 ? <div style={{ fontSize: 13, color: '#6b7280' }}>None. The van is open on every scheduled day.</div>
          : upcoming.map((c: any) => (
            <div key={c.id} style={{ padding: '12px 0', borderTop: '1px solid #f3f4f6', opacity: busy === c.id ? 0.5 : 1 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 180px', minWidth: 0 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: '#111' }}>
                    {range(c.start_date, c.end_date)}
                    {c.start_date <= today && <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 800, color: '#fff', background: '#dc2626', padding: '2px 7px', borderRadius: 7 }}>CLOSED NOW</span>}
                  </div>
                  <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>
                    {(c.reason_text || reasons[c.reason] || 'Other')} · reason {c.show_reason ? 'shown to customers' : 'kept private'}
                  </div>
                  {c.announcement && <div style={{ fontSize: 12, color: '#374151', marginTop: 4, fontStyle: 'italic', overflowWrap: 'anywhere' }}>"{c.announcement}"</div>}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button onClick={() => shareNotice(c)} style={btn('#fef2f2', '#991b1b')}>{copiedId === c.id ? '✓ Link copied' : '↗ Share notice'}</button>
                  <button onClick={() => startEdit(c)} style={btn()}>Edit</button>
                  <button onClick={() => remove(c)} style={btn('#dcfce7', '#166534')}>Reopen{c.start_date !== c.end_date ? ' all' : ''}</button>
                </div>
              </div>
              {c.start_date !== c.end_date && (
                <div style={{ marginTop: 8 }}>
                  <button onClick={() => setOpenDays(openDays === c.id ? null : c.id)} style={{ background: 'none', border: 'none', padding: 0, color: '#4f46e5', fontWeight: 700, fontSize: 12, cursor: 'pointer', fontFamily: 'inherit' }}>{openDays === c.id ? 'Hide days ▲' : 'Reopen just one day ▼'}</button>
                  {openDays === c.id && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                      {daysIn(c.start_date < today ? today : c.start_date, c.end_date).map(d => <button key={d} onClick={() => reopenDay(c, d)} style={btn('#f0fdf4', '#166534')}>Reopen {short(d)}</button>)}
                    </div>
                  )}
                </div>
              )}
              {ordersWarning(c)}
            </div>
          ))}
      </div>

      {/* Past */}
      {past.length > 0 && (
        <div style={card}>
          <button onClick={() => setShowPast(s => !s)} style={{ background: 'none', border: 'none', padding: 0, fontWeight: 800, fontSize: 15, color: '#111', cursor: 'pointer', fontFamily: 'inherit', width: '100%', textAlign: 'left' }}>🗂 Past closures ({past.length}) {showPast ? '▲' : '▼'}</button>
          {showPast && past.map((c: any) => (
            <div key={c.id} style={{ padding: '10px 0', borderTop: '1px solid #f3f4f6', marginTop: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#374151' }}>{range(c.start_date, c.end_date)}</div>
              <div style={{ fontSize: 12, color: '#6b7280' }}>{c.reason_text || reasons[c.reason] || 'Other'}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
