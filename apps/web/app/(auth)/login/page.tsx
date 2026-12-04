// @ts-nocheck
'use client'

import { useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'


export default function LoginPage() {
  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw]     = useState(false)
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState('')
  const [debug, setDebug]       = useState<any>(null)

  // Phase J9 — a low-friction alternative to password sign-in, reusing
  // Supabase Auth's own magic-link mechanism (no new auth system, no
  // custom passwords/OTP storage). Kept fully separate from the password
  // flow above so it cannot regress it.
  const [magicMode, setMagicMode]     = useState(false)
  const [magicEmail, setMagicEmail]   = useState('')
  const [magicSent, setMagicSent]     = useState(false)
  const [magicLoading, setMagicLoading] = useState(false)
  const [magicError, setMagicError]   = useState('')

  const sendMagicLink = async (e: React.FormEvent) => {
    e.preventDefault()
    setMagicError('')
    if (!magicEmail.trim()) { setMagicError('Enter your email address.'); return }
    setMagicLoading(true)
    const supabase = createClient()
    const { error: sbError } = await supabase.auth.signInWithOtp({
      email: magicEmail.trim(),
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback?next=/account`,
        shouldCreateUser: true,
      },
    })
    setMagicLoading(false)
    if (sbError) { setMagicError(sbError.message); return }
    setMagicSent(true)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!email || !password) { setError('Please enter your email and password.'); return }
    setLoading(true)

    const supabase = createClient()
    const dbg: any = {
      step: 'start',
      url: typeof window !== 'undefined' ? window.location.href : '',
      supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '(missing)',
      anonKeySet: !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      email,
    }
    setDebug({ ...dbg })

    // 1. Sign in
    const { data, error: sbError } = await supabase.auth.signInWithPassword({ email, password })
    dbg.step          = 'after-signin'
    dbg.errorMessage  = sbError?.message ?? null
    dbg.errorStatus   = sbError?.status ?? null
    dbg.errorName     = sbError?.name ?? null
    dbg.userExists    = !!data?.user
    dbg.userEmail     = data?.user?.email ?? null
    dbg.emailConfirmed= data?.user?.email_confirmed_at ? true : (data?.user ? false : 'unknown')
    setDebug({ ...dbg })

    if (sbError) {
      console.error('[FoodTaxi login] auth error:', sbError)
      setError(sbError.message)
      setLoading(false)
      return
    }

    // 2. Confirm session is set client-side after sign-in
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      dbg.clientSessionExists = !!sessionData?.session
      dbg.clientSessionEmail  = sessionData?.session?.user?.email ?? null
    } catch (e) {
      dbg.clientSessionError = String(e)
    }
    setDebug({ ...dbg })

    // 3. Also probe server-side session (tells us if the cookie is readable by the server)
    //    — dev/preview diagnostics only, see the debug-box gate below.
    if (process.env.NODE_ENV !== 'production') {
      try {
        const probe = await fetch('/api/debug/session', { cache: 'no-store' })
        const pd = await probe.json()
        dbg.serverCookies   = pd.sbCookieNames
        dbg.serverSession   = pd.sessionExists
        dbg.serverSessionEmail = pd.sessionEmail
        dbg.serverUser      = pd.userExists
        dbg.serverUserError = pd.userError
        dbg.totalCookies    = pd.totalCookies
      } catch (e) {
        dbg.probeError = String(e)
      }
    }

    // 4. Redirect — super admin → /admin, everyone else → /dashboard.
    // Same DB-role truth source as lib/isSuperAdmin.ts (never a hardcoded
    // email) — this is only a UX convenience for which page to land on;
    // /admin's own middleware gate is the actual authorization boundary
    // regardless of what this redirects to.
    const { data: profileRow } = await supabase.from('users').select('role').eq('auth_id', data.user.id).maybeSingle()
    // Honour ?next= (e.g. the Driver icon, or a customer who tapped ❤️ on a
    // van page) — only same-site paths, never another site ("//x", "/\\x").
    const rawNext = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('next') : null
    const safeNext = rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') && !rawNext.startsWith('/\\') ? rawNext : null
    // Customers have no business: send them to their account, not to the
    // business dashboard (which bounces them to "Register Your Food Business").
    const role = profileRow?.role
    const redirect = role === 'super_admin' ? (safeNext ?? '/admin')
      : role === 'customer' ? (safeNext && !safeNext.startsWith('/dashboard') ? safeNext : '/account')
      : (safeNext ?? '/dashboard')
    dbg.step         = 'redirecting'
    dbg.finalRedirect = redirect
    setDebug({ ...dbg })
    if (process.env.NODE_ENV !== 'production') {
      setTimeout(() => window.location.replace(redirect), 500) // pause so debug is visible
    } else {
      window.location.replace(redirect)
    }
  }

  const inp: React.CSSProperties = {
    width: '100%', padding: '12px 14px',
    background: 'rgba(255,255,255,.08)', border: '1px solid rgba(255,255,255,.15)',
    borderRadius: 10, color: '#fff', fontSize: 15, outline: 'none', boxSizing: 'border-box',
  }

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a14', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', fontFamily: '-apple-system,BlinkMacSystemFont,sans-serif' }}>
      <div style={{ width: '100%', maxWidth: 420 }}>

        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <div style={{ width: 42, height: 42, borderRadius: 12, background: 'linear-gradient(135deg,#f97316,#dc2626)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ color: '#fff', fontSize: 15, fontWeight: 900 }}>FT</span>
            </div>
            <span style={{ fontSize: 22, fontWeight: 800, color: '#fff', letterSpacing: '-0.04em' }}>
              Food<span style={{ color: '#f97316' }}>Taxi</span>
            </span>
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: '#fff', margin: 0 }}>Sign in to your account</h1>
          <p style={{ color: 'rgba(255,255,255,.4)', marginTop: 6, fontSize: 14 }}>
            Don&apos;t have an account?{' '}
            <Link href="/register" style={{ color: '#fbbf24', textDecoration: 'none', fontWeight: 600 }}>Register free</Link>
          </p>
        </div>

        {/* Error */}
        {error && (
          <div style={{ background: 'rgba(239,68,68,.2)', border: '2px solid rgba(239,68,68,.5)', borderRadius: 12, padding: '14px 16px', marginBottom: 16, color: '#fca5a5', fontSize: 14, lineHeight: 1.5 }}>
            ⚠️ {error}
            <div style={{ marginTop: 10 }}>
              <Link href="/forgot-password" style={{ color: '#fbbf24', textDecoration: 'none', fontWeight: 700, fontSize: 13 }}>
                → Reset your password
              </Link>
            </div>
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.1)', borderRadius: 16, padding: 28 }}>
          <div style={{ marginBottom: 18 }}>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,.6)', marginBottom: 6 }}>Email address</label>
            <input
              type="email" value={email} onChange={e => setEmail(e.target.value.trim())}
              autoComplete="email" placeholder="you@example.com" style={inp}
            />
          </div>
          <div style={{ marginBottom: 8 }}>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,.6)', marginBottom: 6 }}>Password</label>
            <div style={{ position: 'relative' }}>
              <input
                type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                autoComplete="current-password" placeholder="••••••••" style={{ ...inp, paddingRight: 64 }}
              />
              <button type="button" onClick={() => setShowPw(s => !s)}
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,.1)', border: 'none', borderRadius: 7, color: '#fbbf24', fontSize: 12, fontWeight: 700, padding: '6px 10px', cursor: 'pointer' }}>
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          <div style={{ textAlign: 'right', marginBottom: 22 }}>
            <Link href="/forgot-password" style={{ fontSize: 13, color: 'rgba(255,255,255,.35)', textDecoration: 'none' }}>Forgot password?</Link>
          </div>
          <button
            type="submit" disabled={loading}
            style={{ width: '100%', padding: '14px', background: loading ? 'rgba(251,191,36,.5)' : 'linear-gradient(135deg,#fbbf24,#f59e0b)', border: 'none', borderRadius: 50, color: '#0a0a14', fontWeight: 800, fontSize: 15, cursor: loading ? 'not-allowed' : 'pointer', fontFamily: 'inherit' }}
          >
            {loading ? 'Signing in…' : 'Sign In'}
          </button>
        </form>

        {/* Phase J9 — magic-link alternative, customers especially */}
        <div style={{ marginTop: 16, background: 'rgba(255,255,255,.05)', border: '1px solid rgba(255,255,255,.1)', borderRadius: 16, padding: 20 }}>
          {!magicMode ? (
            <button type="button" onClick={() => setMagicMode(true)} style={{ width: '100%', background: 'none', border: 'none', color: '#fbbf24', fontWeight: 700, fontSize: 13, cursor: 'pointer', padding: 0 }}>
              ✉️ Or email me a sign-in link (no password)
            </button>
          ) : magicSent ? (
            <div style={{ textAlign: 'center', color: '#a7f3d0', fontSize: 13, lineHeight: 1.6 }}>
              📬 Check <strong>{magicEmail}</strong> for a sign-in link — it'll bring you straight to your account.
            </div>
          ) : (
            <form onSubmit={sendMagicLink}>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: 'rgba(255,255,255,.6)', marginBottom: 6 }}>Email address</label>
              <input type="email" value={magicEmail} onChange={e => setMagicEmail(e.target.value.trim())} autoComplete="email" placeholder="you@example.com" style={{ ...inp, marginBottom: 10 }} />
              {magicError && <div style={{ color: '#fca5a5', fontSize: 12, marginBottom: 10 }}>⚠️ {magicError}</div>}
              <button type="submit" disabled={magicLoading} style={{ width: '100%', padding: '12px', background: 'rgba(251,191,36,.15)', border: '1px solid rgba(251,191,36,.4)', borderRadius: 10, color: '#fbbf24', fontWeight: 700, fontSize: 13, cursor: magicLoading ? 'not-allowed' : 'pointer' }}>
                {magicLoading ? 'Sending…' : 'Send sign-in link'}
              </button>
            </form>
          )}
        </div>

        {/* Dev/preview-only diagnostics — was unconditionally rendered on
            the production sign-in page for every visitor (Phase O finding):
            leaked Supabase URL/anon-key-configured state, auth error detail,
            session/cookie info to anyone who attempted to sign in. Never
            shown once NODE_ENV is production. */}
        {process.env.NODE_ENV !== 'production' && (
          <div style={{ marginTop: 16, background: 'rgba(0,0,0,.4)', border: '1px solid rgba(255,255,255,.1)', borderRadius: 12, padding: '12px 14px' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,.45)', textTransform: 'uppercase', letterSpacing: '.08em', marginBottom: 8 }}>
              🐞 Test Login Debug (dev/preview only)
            </div>
            {debug ? (
              <pre style={{ margin: 0, color: '#a7f3d0', fontSize: 11, lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
{JSON.stringify(debug, null, 2)}
              </pre>
            ) : (
              <div style={{ fontSize: 12, color: 'rgba(255,255,255,.3)' }}>Press “Sign In” to run diagnostics…</div>
            )}
          </div>
        )}

        <p style={{ textAlign: 'center', marginTop: 18, fontSize: 13, color: 'rgba(255,255,255,.25)' }}>
          Food business?{' '}
          <Link href="/register/business" style={{ color: '#fbbf24', textDecoration: 'none', fontWeight: 600 }}>Register your business →</Link>
        </p>

      </div>
    </div>
  )
}
