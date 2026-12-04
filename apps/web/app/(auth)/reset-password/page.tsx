// @ts-nocheck
'use client'

import { useState, useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'

export default function ResetPasswordPage() {
  const [password, setPassword]   = useState('')
  const [confirm, setConfirm]     = useState('')
  const [loading, setLoading]     = useState(false)
  const [done, setDone]           = useState(false)
  const [error, setError]         = useState('')
  const [ready, setReady]         = useState(false)
  const [linkDead, setLinkDead]   = useState(false)

  useEffect(() => {
    // Reset links (see lib/supabase/recovery.ts) arrive with the session in
    // the URL fragment: #access_token=…&refresh_token=…&type=recovery. The
    // app's client is PKCE-only and refuses to read that by itself, so the
    // session is set here by hand. An expired or reused link arrives with
    // error_description instead.
    const query = new URLSearchParams(window.location.search)
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
    const accessToken = hash.get('access_token')
    const refreshToken = hash.get('refresh_token')
    const supabase = createClient()
    ;(async () => {
      try {
        if (query.get('error_description') || hash.get('error_description')) { setLinkDead(true); return }
        if (accessToken && refreshToken) {
          const { error: sessionError } = await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken })
          // Don't leave live tokens sitting in the address bar / history.
          window.history.replaceState(null, '', window.location.pathname)
          if (sessionError) setLinkDead(true)
          return
        }
        // No tokens in the URL: fine if already signed in (or an older
        // ?code= link opened in the browser that requested it, which the
        // client exchanges itself while initialising) — otherwise there is
        // nothing to reset with.
        const { data } = await supabase.auth.getSession()
        if (!data?.session) setLinkDead(true)
      } catch {
        setLinkDead(true)
      } finally {
        setReady(true)
      }
    })()
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!password) { setError('Please enter a new password.'); return }
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return }
    if (password !== confirm) { setError('Passwords do not match.'); return }
    setLoading(true); setError('')
    const supabase = createClient()
    const { error: err } = await supabase.auth.updateUser({ password })
    setLoading(false)
    if (err) { setError(err.message); return }
    setDone(true)
    setTimeout(() => { window.location.href = '/login' }, 2500)
  }

  return (
    <div style={{ minHeight:'100vh', background:'#0a0a14', display:'flex', alignItems:'center', justifyContent:'center', padding:'24px', fontFamily:'-apple-system,BlinkMacSystemFont,sans-serif' }}>
      <div style={{ width:'100%', maxWidth:420 }}>
        <div style={{ textAlign:'center', marginBottom:32 }}>
          <a href="/" style={{ display:'inline-flex', alignItems:'center', gap:10, marginBottom:16, textDecoration:'none' }}>
            <div style={{ width:42, height:42, borderRadius:12, background:'linear-gradient(135deg,#f97316,#dc2626)', display:'flex', alignItems:'center', justifyContent:'center' }}>
              <span style={{ color:'#fff', fontSize:15, fontWeight:900 }}>FT</span>
            </div>
            <span style={{ fontSize:22, fontWeight:800, color:'#fff', letterSpacing:'-0.04em' }}>Food<span style={{ color:'#f97316' }}>Taxi</span></span>
          </a>
          <h1 style={{ fontSize:24, fontWeight:800, color:'#fff', margin:0 }}>Set new password</h1>
          <p style={{ color:'rgba(255,255,255,.4)', marginTop:6, fontSize:14 }}>Enter and confirm your new password below</p>
        </div>

        {done ? (
          <div style={{ background:'rgba(16,185,129,.15)', border:'1px solid rgba(16,185,129,.4)', borderRadius:14, padding:'24px', textAlign:'center' }}>
            <div style={{ fontSize:40, marginBottom:12 }}>✅</div>
            <div style={{ color:'#6ee7b7', fontWeight:700, fontSize:16, marginBottom:8 }}>Password updated!</div>
            <div style={{ color:'rgba(255,255,255,.5)', fontSize:14 }}>Redirecting you to sign in…</div>
          </div>
        ) : linkDead ? (
          <div style={{ background:'rgba(239,68,68,.12)', border:'1px solid rgba(239,68,68,.35)', borderRadius:14, padding:'24px', textAlign:'center' }}>
            <div style={{ color:'#fca5a5', fontWeight:700, fontSize:16, marginBottom:8 }}>This reset link no longer works</div>
            <div style={{ color:'rgba(255,255,255,.5)', fontSize:14, lineHeight:1.6 }}>
              Reset links can only be used once and expire after a while. Request a new one and use the newest email.
            </div>
            <a href="/forgot-password" style={{ display:'inline-block', marginTop:20, padding:'12px 24px', borderRadius:50, background:'linear-gradient(135deg,#fbbf24,#f59e0b)', color:'#0a0a14', fontWeight:800, fontSize:14, textDecoration:'none' }}>
              Send me a new link
            </a>
          </div>
        ) : (
          <form onSubmit={submit} style={{ background:'rgba(255,255,255,.05)', border:'1px solid rgba(255,255,255,.1)', borderRadius:16, padding:28 }}>
            {error && (
              <div style={{ background:'rgba(239,68,68,.2)', border:'1px solid rgba(239,68,68,.4)', borderRadius:10, padding:'12px 14px', marginBottom:16, color:'#fca5a5', fontSize:14 }}>
                ⚠️ {error}
              </div>
            )}
            <div style={{ marginBottom:16 }}>
              <label style={{ display:'block', fontSize:13, fontWeight:600, color:'rgba(255,255,255,.6)', marginBottom:6 }}>New Password</label>
              <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password"
                style={{ width:'100%', padding:'12px 14px', background:'rgba(255,255,255,.08)', border:'1px solid rgba(255,255,255,.15)', borderRadius:10, color:'#fff', fontSize:15, outline:'none', boxSizing:'border-box' }} />
            </div>
            <div style={{ marginBottom:24 }}>
              <label style={{ display:'block', fontSize:13, fontWeight:600, color:'rgba(255,255,255,.6)', marginBottom:6 }}>Confirm Password</label>
              <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Repeat your new password" autoComplete="new-password"
                style={{ width:'100%', padding:'12px 14px', background:'rgba(255,255,255,.08)', border:'1px solid rgba(255,255,255,.15)', borderRadius:10, color:'#fff', fontSize:15, outline:'none', boxSizing:'border-box' }} />
            </div>
            <button type="submit" disabled={loading || !ready}
              style={{ width:'100%', padding:'14px', background:'linear-gradient(135deg,#fbbf24,#f59e0b)', border:'none', borderRadius:50, color:'#0a0a14', fontWeight:800, fontSize:15, cursor: (loading || !ready) ? 'wait' : 'pointer', opacity: (loading || !ready) ? 0.7 : 1, fontFamily:'inherit' }}>
              {!ready ? 'Verifying link…' : loading ? 'Updating…' : 'Set New Password'}
            </button>
            <div style={{ textAlign:'center', marginTop:18 }}>
              <a href="/login" style={{ fontSize:13, color:'rgba(255,255,255,.35)', textDecoration:'none' }}>← Back to Sign In</a>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
