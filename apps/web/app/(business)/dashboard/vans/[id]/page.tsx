// @ts-nocheck
'use client'
// Edit a van's basic details. Reads and writes go through the signed-in
// browser client, so the database's own row-level security decides whose
// van this is — an owner can only ever load or change their own vans.
import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import { DASHBOARD_VAN_TYPES } from '../vanTypes'

export default function EditVanPage({ params }: { params: { id: string } }) {
  const [form, setForm]       = useState({ name: '', van_type: 'fish_and_chips', phone: '', description: '' })
  const [loading, setLoading] = useState(true)
  const [missing, setMissing] = useState(false)
  const [saving, setSaving]   = useState(false)
  const [error, setError]     = useState('')

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) { window.location.href = '/login'; return }
      const { data: van } = await supabase.from('vans')
        .select('id, name, van_type, phone, description')
        .eq('id', params.id).maybeSingle()
      if (!van) { setMissing(true); setLoading(false); return }
      setForm({
        name: van.name ?? '',
        van_type: van.van_type ?? 'fish_and_chips',
        phone: van.phone ?? '',
        description: van.description ?? '',
      })
      setLoading(false)
    })
  }, [params.id])

  const save = async () => {
    const name = form.name.trim()
    if (!name) { setError('Van name is required'); return }
    setSaving(true); setError('')
    const supabase = createClient()
    const { data, error: err } = await supabase.from('vans')
      .update({
        name,
        van_type: form.van_type || null,
        phone: form.phone.trim() || null,
        description: form.description.trim() || null,
      })
      .eq('id', params.id)
      .select('id')
    if (err) { setError(err.message); setSaving(false); return }
    // Row-level security filters silently: no row back means nothing was saved.
    if (!data?.length) { setError('Could not save — you may not have permission to edit this van.'); setSaving(false); return }
    window.location.href = '/dashboard/vans'
  }

  // Keep a van's existing type selectable even if it isn't one of the standard options.
  const types = DASHBOARD_VAN_TYPES.some(t => t.value === form.van_type)
    ? DASHBOARD_VAN_TYPES
    : [...DASHBOARD_VAN_TYPES, { value: form.van_type, label: String(form.van_type).replace(/_/g, ' ') }]

  const inp: React.CSSProperties = { width:'100%', padding:'11px 14px', borderRadius:10, border:'1px solid #e5e7eb', fontSize:16, outline:'none', boxSizing:'border-box', fontFamily:'inherit' }
  const lbl: React.CSSProperties = { fontSize:12, fontWeight:700, color:'#555', display:'block', marginBottom:6 }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `html,body{margin:0;padding:0;background:#f5f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}` }} />
      <div style={{ minHeight:'100vh', background:'#f5f6fa' }}>
        <div style={{ background:'#fff', borderBottom:'1px solid #e5e7eb', height:56, display:'flex', alignItems:'center', justifyContent:'space-between', gap:10, padding:'0 20px', position:'sticky', top:0, zIndex:100, boxShadow:'0 1px 3px rgba(0,0,0,0.06)' }}>
          <div style={{ display:'flex', alignItems:'center', gap:10, minWidth:0 }}>
            <div style={{ width:32, height:32, borderRadius:8, background:'linear-gradient(135deg,#f97316,#dc2626)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, fontWeight:900, color:'#fff', flexShrink:0 }}>FT</div>
            <span style={{ fontWeight:800, fontSize:15, color:'#111', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>Edit Van</span>
          </div>
          <a href="/dashboard/vans" style={{ fontSize:13, color:'#6366f1', textDecoration:'none', fontWeight:600, flexShrink:0 }}>← Back</a>
        </div>

        <div style={{ maxWidth:520, margin:'32px auto', padding:'0 16px 80px' }}>
          <div style={{ background:'#fff', borderRadius:16, padding:'28px 20px', boxShadow:'0 1px 4px rgba(0,0,0,0.08)' }}>
            {loading ? (
              <p style={{ fontSize:14, color:'#888', margin:0, textAlign:'center' }}>Loading van…</p>
            ) : missing ? (
              <div style={{ textAlign:'center' }}>
                <div style={{ fontSize:28, marginBottom:6 }}>🚐</div>
                <h1 style={{ fontSize:18, fontWeight:800, color:'#111', margin:'0 0 6px' }}>We couldn&apos;t find that van</h1>
                <p style={{ fontSize:13, color:'#888', margin:'0 0 20px' }}>It may have been removed, or it belongs to a different business.</p>
                <a href="/dashboard/vans" style={{ display:'inline-block', padding:'12px 24px', borderRadius:12, background:'linear-gradient(135deg,#f97316,#ea580c)', color:'#fff', fontSize:14, fontWeight:800, textDecoration:'none' }}>Back to My Vans</a>
              </div>
            ) : (
              <>
                <div style={{ fontSize:24, marginBottom:4 }}>🚐</div>
                <h1 style={{ fontSize:20, fontWeight:800, color:'#111', margin:'0 0 6px' }}>Edit Van Details</h1>
                <p style={{ fontSize:13, color:'#888', margin:'0 0 24px' }}>Customers see these details on your FoodTaxi page.</p>

                {error && <div style={{ background:'#fee2e2', color:'#991b1b', borderRadius:10, padding:'10px 14px', fontSize:13, fontWeight:600, marginBottom:16 }}>⚠️ {error}</div>}

                <div style={{ marginBottom:16 }}>
                  <label style={lbl}>Van Name *</label>
                  <input value={form.name} onChange={e => setForm(p => ({...p, name: e.target.value}))} placeholder="e.g. Howe & Co Van 45" style={inp} />
                </div>

                <div style={{ marginBottom:16 }}>
                  <label style={lbl}>Van Type</label>
                  <select value={form.van_type} onChange={e => setForm(p => ({...p, van_type: e.target.value}))} style={{ ...inp, cursor:'pointer' }}>
                    {types.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>

                <div style={{ marginBottom:16 }}>
                  <label style={lbl}>Phone Number</label>
                  <input value={form.phone} onChange={e => setForm(p => ({...p, phone: e.target.value}))} placeholder="e.g. 07961929557" type="tel" style={inp} />
                </div>

                <div style={{ marginBottom:24 }}>
                  <label style={lbl}>Description (optional)</label>
                  <textarea value={form.description} onChange={e => setForm(p => ({...p, description: e.target.value}))} placeholder="Brief description of your van..." rows={3} style={{ ...inp, resize:'vertical' }} />
                </div>

                <button onClick={save} disabled={saving} style={{ width:'100%', padding:'14px', borderRadius:12, border:'none', background: saving ? 'rgba(249,115,22,0.5)' : 'linear-gradient(135deg,#f97316,#ea580c)', color:'#fff', fontSize:16, fontWeight:800, cursor: saving ? 'wait' : 'pointer' }}>
                  {saving ? 'Saving…' : 'Save Changes'}
                </button>

                <div style={{ marginTop:18, paddingTop:16, borderTop:'1px solid #f0f0f0', display:'flex', flexWrap:'wrap', gap:'8px 18px', justifyContent:'center', fontSize:13 }}>
                  <a href="/dashboard/menu" style={{ color:'#6366f1', fontWeight:600, textDecoration:'none' }}>Edit menu →</a>
                  <a href="/dashboard/schedule" style={{ color:'#6366f1', fontWeight:600, textDecoration:'none' }}>Edit schedule →</a>
                  <a href="/dashboard/vans" style={{ color:'#6366f1', fontWeight:600, textDecoration:'none' }}>Logo &amp; colours →</a>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
