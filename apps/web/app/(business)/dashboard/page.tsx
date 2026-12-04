// @ts-nocheck
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { NewOrderWatcher } from '@/components/orders/NewOrderWatcher'
import { FOODTAXI_MONTHLY_PRICE_GBP, FOODTAXI_PLAN_FEATURES } from '@/lib/subscriptionConfig'
import { computeHasAccess, embeddedSubscription, getSubscriptionState, isSignupTrial, trialDaysRemaining } from '@/lib/subscriptionAccess'
import { getFreshVanIds } from '@/lib/tracking/liveness'
import { OperationsSummary } from '@/components/operations/OperationsSummary'

const PLAN_FEATURES = FOODTAXI_PLAN_FEATURES

export default async function BusinessDashboardPage() {
  const supabase = await createClient()
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) redirect('/login')
  const user = session.user

  const { createAdminClient } = await import('@/lib/supabase/server')

  // Use session client for reads (RLS: user sees their own rows)
  // Use admin client only for writes/repairs (bypasses RLS for inserts/updates)
  let { data: userData } = await supabase
    .from('users').select('id, role').eq('auth_id', user.id).maybeSingle()

  if (!userData) {
    // Try admin for repair — falls back gracefully if service key missing
    const admin = await createAdminClient()
    const { data: existingByEmail } = await admin
      .from('users').select('id, role').eq('email', user.email).maybeSingle()
    if (existingByEmail) {
      await admin.from('users').update({ auth_id: user.id }).eq('id', existingByEmail.id)
      userData = existingByEmail
    } else {
      await admin.from('users').insert({
        auth_id: user.id,
        email: user.email,
        full_name: user.user_metadata?.full_name ?? user.email?.split('@')[0] ?? 'User',
        role: 'business_owner',
      })
      // Re-fetch via session client after insert
      const { data: refetched } = await supabase
        .from('users').select('id, role').eq('auth_id', user.id).maybeSingle()
      userData = refetched
    }
  }

  // Session client for business read — try without subscriptions first to avoid RLS errors on those tables
  let business: any = null
  if (userData?.id) {
    const { data: bizData } = await supabase
      .from('businesses')
      .select('*')
      .eq('owner_id', userData.id)
      .maybeSingle()
    business = bizData
    // If found, try to add subscription data (non-fatal if it fails)
    if (bizData) {
      const { data: bizWithSub } = await supabase
        .from('businesses')
        .select('*, subscriptions(status, trial_ends_at, current_period_end, grandfathered, stripe_subscription_id)')
        .eq('owner_id', userData.id)
        .maybeSingle()
      if (bizWithSub) business = bizWithSub
    }
  }

  if (!business && user.email) {
    const admin = await createAdminClient()
    const { data: bizByEmail } = await admin
      .from('businesses')
      .select('*')
      .eq('email', user.email)
      .maybeSingle()
    if (bizByEmail) {
      if (userData?.id) {
        await admin.from('businesses').update({ owner_id: userData.id }).eq('id', bizByEmail.id)
      }
      business = bizByEmail
    }
  }

  // Last resort: call the get_my_business RPC (SECURITY DEFINER, bypasses all RLS)
  if (!business) {
    const { data: rpcBiz } = await supabase.rpc('get_my_business').maybeSingle()
    if (rpcBiz) business = rpcBiz
  }

  // A platform admin with no business of their own goes to the admin area,
  // not the sign-up form. (/admin is guarded separately in middleware.)
  if (!business && userData?.role === 'super_admin') redirect('/admin')
  if (!business) redirect('/register/business')

  const { data: vans } = await supabase
    .from('vans').select('*').eq('business_id', business.id)

  // Onboarding progress (Phase B10) — reuses data already fetched elsewhere
  // for other features, no new tables.
  const vanIdsForOnboarding = (vans ?? []).map(v => v.id)
  const { count: menuItemCount } = vanIdsForOnboarding.length
    ? await supabase.from('menu_items').select('id', { count: 'exact', head: true }).in('van_id', vanIdsForOnboarding)
    : { count: 0 }
  const { count: scheduleCount } = vanIdsForOnboarding.length
    ? await supabase.from('van_schedule').select('id', { count: 'exact', head: true }).in('van_id', vanIdsForOnboarding)
    : { count: 0 }

  const today = new Date().toISOString().split('T')[0]
  const vanIds = (vans ?? []).map(v => v.id)

  const { data: todayOrders } = vanIds.length
    ? await supabase.from('orders').select('id, total, status, created_at')
        .in('van_id', vanIds).gte('created_at', `${today}T00:00:00`).not('status', 'eq', 'cancelled')
    : { data: [] }

  // Last-7-days insights
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
  const { data: weekOrders } = vanIds.length
    ? await supabase.from('orders').select('id, total, status').in('van_id', vanIds).gte('created_at', weekAgo).not('status', 'eq', 'cancelled')
    : { data: [] }
  const weekIds = (weekOrders ?? []).map(o => o.id)
  const { data: weekItems } = weekIds.length
    ? await supabase.from('order_items').select('name, quantity, order_id').in('order_id', weekIds.slice(0, 200))
    : { data: [] }
  const weekSales = (weekOrders ?? []).reduce((s, o) => s + (o.total ?? 0), 0)
  const itemTally: Record<string, number> = {}
  for (const it of weekItems ?? []) itemTally[it.name] = (itemTally[it.name] ?? 0) + (it.quantity ?? 1)
  const topItems = Object.entries(itemTally).sort((a, b) => b[1] - a[1]).slice(0, 3)

  const todaySales    = (todayOrders ?? []).reduce((s, o) => s + (o.total ?? 0), 0)
  const pendingOrders = (todayOrders ?? []).filter(o => ['pending','accepted','preparing'].includes(o.status)).length
  const freshVanIds   = await getFreshVanIds(supabase, vanIds)
  const isVanLive     = (v: any) => v.tracking_status === 'live' && freshVanIds.has(v.id)
  const liveVans      = (vans ?? []).filter(isVanLive).length

  // Falls back to a direct read when the business row arrived without the
  // embed (the plain/RPC lookups above) — the same read the middleware gate uses.
  const sub         = embeddedSubscription(business.subscriptions) ?? await getSubscriptionState(supabase, business.id)
  const subStatus   = sub?.status ?? null
  const trialEnd    = sub?.trial_ends_at ? new Date(sub.trial_ends_at) : null
  const isTrialing  = subStatus === 'trialing' && !sub?.grandfathered
  const daysRemaining = isTrialing ? trialDaysRemaining(sub?.trial_ends_at) : 0
  const hasAccess   = computeHasAccess(sub)
  const features    = PLAN_FEATURES

  const onboarding = [
    { label: 'Business created',    done: true },
    { label: 'Subscription/trial started', done: !!sub },
    { label: 'First van added',     done: (vans?.length ?? 0) > 0 },
    { label: 'Menu created',        done: (menuItemCount ?? 0) > 0 },
    { label: 'Weekly schedule added', done: (scheduleCount ?? 0) > 0 },
  ]
  const onboardingComplete = onboarding.every(s => s.done)

  const NAV = [
    { icon: '📊', label: 'Dashboard',    href: '/dashboard',          active: true  },
    { icon: '📦', label: 'Orders',       href: '/dashboard/orders',   active: false },
    { icon: '🧾', label: 'POS',          href: '/dashboard/pos',      active: false },
    { icon: '🍳', label: 'Kitchen',      href: '/dashboard/kitchen',  active: false },
    { icon: '🎪', label: 'Events',       href: '/van/events',         active: false },
    { icon: '🧼', label: 'Hygiene',      href: '/dashboard/hygiene',  active: false },
    { icon: '🗓️', label: 'Schedule',     href: '/dashboard/schedule', active: false },
    { icon: '📋', label: 'Menu',         href: '/dashboard/menu',     active: false },
    { icon: '🤖', label: 'FoodTaxi AI',  href: '/dashboard/ai',       active: false },
    { icon: '🧠', label: 'Memory',       href: '/dashboard/memory',   active: false },
    { icon: '🚐', label: 'My Vans',      href: '/dashboard/vans',     active: false },
    { icon: '📦', label: 'Stock',        href: '/dashboard/stock',    active: false },
    { icon: '🚚', label: 'Suppliers',    href: '/dashboard/suppliers',active: false },
    { icon: '👥', label: 'Team',         href: '/dashboard/team',     active: false },
    { icon: '🔧', label: 'Fleet',        href: '/dashboard/fleet',    active: false },
    { icon: '🔔', label: 'Notifications', href: '/dashboard/notifications', active: false },
    { icon: '⚡', label: 'Automations',  href: '/dashboard/automations', active: false },
    { icon: '📈', label: 'Analytics',    href: '/dashboard/analytics',active: false },
    { icon: '💳', label: 'My Plan',      href: '/dashboard/billing',  active: false },
    { icon: '🗺️', label: 'Tracking',     href: '/dashboard/tracking', active: false },
    { icon: '🔴', label: 'Closures', href: '/dashboard/closures', active: false },
    { icon: '💬', label: 'WhatsApp',     href: '/dashboard/whatsapp', active: false },
    { icon: '📣', label: 'Marketing', href: '/dashboard/marketing' },
    { icon: '⚙️', label: 'Settings',     href: '/dashboard/settings', active: false },
  ]

  return (
    <>
      <style>{`
        html,body{margin:0;padding:0}
        .biz-wrap{display:flex;flex-direction:column;min-height:100vh;background:#f5f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
        .biz-topbar{background:#fff;border-bottom:1px solid #e5e7eb;height:56px;display:flex;align-items:center;justify-content:space-between;padding:0 20px;position:sticky;top:0;z-index:100;box-shadow:0 1px 3px rgba(0,0,0,0.06)}
        .biz-sidebar{width:220px;flex-shrink:0;background:#fff;border-right:1px solid #e5e7eb;padding:16px 10px;min-height:calc(100vh - 56px)}
        .biz-main{flex:1;min-width:0;padding:24px;overflow-x:hidden;max-width:900px}
        .biz-body{display:flex;flex:1}
        .stat-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:24px}
        .biz-bottom{display:none;position:fixed;bottom:0;left:0;right:0;background:#fff;border-top:1px solid #e5e7eb;z-index:100;padding:8px 10px 18px;overflow-x:auto;-webkit-overflow-scrolling:touch;gap:14px;scroll-snap-type:x proximity;overscroll-behavior-x:contain;scrollbar-width:none}
        .bottom::-webkit-scrollbar,.biz-bottom::-webkit-scrollbar{display:none}
        .pub-site-link{display:inline-block}
        @media(max-width:700px){
          .biz-sidebar{display:none}
          .biz-main{padding:16px 14px 90px}
          .biz-bottom{display:flex;justify-content:flex-start}
          .stat-grid{grid-template-columns:1fr 1fr}
          .pub-site-link{display:none}
        }
      `}</style>

      <div className="biz-wrap">
        {/* Top bar */}
        <div className="biz-topbar">
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <div style={{ width:32, height:32, borderRadius:8, background:'linear-gradient(135deg,#f97316,#dc2626)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, fontWeight:900, color:'#fff', flexShrink:0 }}>FT</div>
            <div>
              <div style={{ fontWeight:800, fontSize:15, color:'#111', lineHeight:1 }}>FoodTaxi</div>
              <div style={{ fontSize:11, color:'#888' }}>{business.name}</div>
            </div>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            <span style={{ background: hasAccess ? (isTrialing ? '#fef3c7' : '#d1fae5') : '#fee2e2', color: hasAccess ? (isTrialing ? '#92400e' : '#065f46') : '#991b1b', fontSize:11, fontWeight:700, padding:'3px 10px', borderRadius:20, textTransform:'uppercase' }}>
              {isTrialing ? `⏳ Trial · ${daysRemaining}d left` : hasAccess ? '✅ FoodTaxi Business' : '⚠️ Subscription needed'}
            </span>
            <a href="/" className="pub-site-link" style={{ fontSize:12, color:'#6366f1', textDecoration:'none', padding:'5px 12px', border:'1px solid #e5e7eb', borderRadius:8, fontWeight:600 }}>← Public Site</a>
          </div>
        </div>

        <div className="biz-body">
          {/* Sidebar */}
          <div className="biz-sidebar">
            {NAV.map(n => (
              <a key={n.href} href={n.href} style={{ display:'flex', alignItems:'center', gap:9, padding:'10px 12px', borderRadius:10, marginBottom:3, fontSize:14, fontWeight:600, textDecoration:'none', color: n.active ? '#f97316' : '#555', background: n.active ? '#fff7ed' : 'transparent', border: n.active ? '1px solid #fed7aa' : '1px solid transparent' }}>
                <span style={{ fontSize:16 }}>{n.icon}</span>{n.label}
              </a>
            ))}
            <div style={{ margin:'16px 0 0', paddingTop:12, borderTop:'1px solid #f3f4f6' }}>
              <a href="/api/auth/logout" style={{ display:'flex', alignItems:'center', gap:9, padding:'10px 12px', borderRadius:10, fontSize:13, fontWeight:600, textDecoration:'none', color:'#ef4444' }}>🚪 Sign Out</a>
            </div>
          </div>

          {/* Main content */}
          <div className="biz-main">
            <div style={{ marginBottom:24 }}>
              <h1 style={{ fontSize:22, fontWeight:800, margin:'0 0 4px', color:'#111' }}>Dashboard</h1>
              <p style={{ color:'#888', margin:0, fontSize:13 }}>Welcome back — {business.name}</p>
            </div>

            {/* Trial / subscription banner */}
            {isTrialing && hasAccess && (
              <div style={{ background:'#fef3c7', border:'1px solid #fcd34d', borderRadius:12, padding:'14px 18px', marginBottom:20, display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap' }}>
                <div>
                  <div style={{ fontWeight:700, fontSize:14, color:'#92400e' }}>⏳ FoodTaxi Free Trial — {daysRemaining} day{daysRemaining === 1 ? '' : 's'} remaining</div>
                  {trialEnd && <div style={{ fontSize:12, color:'#b45309', marginTop:2 }}>Ends {trialEnd.toLocaleDateString('en-GB')} · then £{FOODTAXI_MONTHLY_PRICE_GBP.toFixed(2)}/month</div>}
                </div>
                <a href="/dashboard/billing" style={{ padding:'8px 18px', borderRadius:8, background:'#f59e0b', color:'#fff', fontWeight:700, fontSize:13, textDecoration:'none', whiteSpace:'nowrap' }}>{isSignupTrial(sub) ? 'Add card →' : 'Manage Plan →'}</a>
              </div>
            )}
            {!hasAccess && (
              <div style={{ background:'#fee2e2', border:'1px solid #fca5a5', borderRadius:12, padding:'14px 18px', marginBottom:20, display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap' }}>
                <div>
                  <div style={{ fontWeight:700, fontSize:14, color:'#991b1b' }}>⚠️ Your FoodTaxi subscription has ended</div>
                  <div style={{ fontSize:12, color:'#991b1b', marginTop:2 }}>Reactivate to keep using the full dashboard — your business data is safe.</div>
                </div>
                <a href="/dashboard/billing" style={{ padding:'8px 18px', borderRadius:8, background:'#dc2626', color:'#fff', fontWeight:700, fontSize:13, textDecoration:'none', whiteSpace:'nowrap' }}>Reactivate →</a>
              </div>
            )}
            {!onboardingComplete && (
              <div style={{ background:'#fff', border:'1px solid #e5e7eb', borderRadius:12, padding:'16px 18px', marginBottom:20 }}>
                <div style={{ fontWeight:700, fontSize:14, color:'#111', marginBottom:10 }}>🚀 Get set up on FoodTaxi</div>
                <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  {onboarding.map(s => (
                    <div key={s.label} style={{ display:'flex', alignItems:'center', gap:8, fontSize:13, color: s.done ? '#059669' : '#888' }}>
                      <span>{s.done ? '✓' : '○'}</span>{s.label}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* FoodTaxi AI */}
            <a href="/dashboard/ai" style={{ display:'flex', alignItems:'center', gap:14, background:'linear-gradient(135deg,#111827,#374151)', borderRadius:14, padding:'16px 20px', marginBottom:20, textDecoration:'none', boxShadow:'0 2px 8px rgba(17,24,39,0.25)' }}>
              <span style={{ fontSize:28 }}>🤖</span>
              <div style={{ flex:1 }}>
                <div style={{ fontWeight:800, fontSize:14, color:'#fff' }}>Ask FoodTaxi AI</div>
                <div style={{ fontSize:12, color:'rgba(255,255,255,0.65)', marginTop:2 }}>"How are we doing today?" · "What needs my attention?"</div>
              </div>
              <span style={{ color:'#fff', fontSize:18 }}>→</span>
            </a>

            <OperationsSummary />

            {/* Stats */}
            <div className="stat-grid">
              {[
                { label: "Today's Sales",  value: `£${todaySales.toFixed(2)}`, icon: '💰', color: '#059669' },
                { label: 'Orders Today',   value: String(todayOrders?.length ?? 0), icon: '📦', color: '#3b82f6' },
                { label: 'Pending Orders', value: String(pendingOrders), icon: '⏳', color: '#f59e0b' },
                { label: 'Vans Live',      value: `${liveVans}/${vans?.length ?? 0}`, icon: '🚐', color: '#f97316' },
              ].map(s => (
                <div key={s.label} style={{ background:'#fff', borderRadius:12, padding:'16px 18px', boxShadow:'0 1px 3px rgba(0,0,0,0.07)' }}>
                  <div style={{ fontSize:24, marginBottom:4 }}>{s.icon}</div>
                  <div style={{ fontSize:22, fontWeight:800, color: s.color }}>{s.value}</div>
                  <div style={{ fontSize:12, color:'#888', marginTop:2 }}>{s.label}</div>
                </div>
              ))}
            </div>

            {/* My Plan */}
            <div style={{ background:'#fff', borderRadius:14, padding:'20px 22px', boxShadow:'0 1px 3px rgba(0,0,0,0.07)', marginBottom:20 }}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
                <div>
                  <div style={{ fontSize:11, fontWeight:700, color:'#888', textTransform:'uppercase', marginBottom:4 }}>Current Plan</div>
                  <div style={{ fontSize:20, fontWeight:800, color:'#111' }}>FoodTaxi Business</div>
                  <div style={{ fontSize:13, color:'#888', marginTop:2 }}>Status: <span style={{ color: hasAccess ? '#059669' : '#dc2626', fontWeight:700 }}>{sub?.grandfathered ? 'active' : (subStatus ?? 'not started')}</span></div>
                </div>
                <div style={{ display:'flex', gap:8 }}>
                  <a href="/dashboard/analytics" style={{ padding:'9px 18px', borderRadius:10, background:'#f5f6fa', border:'1px solid #e5e7eb', color:'#374151', fontSize:13, fontWeight:700, textDecoration:'none' }}>Analytics</a>
                  <a href="/dashboard/billing" style={{ padding:'9px 18px', borderRadius:10, background:'#f97316', color:'#fff', fontSize:13, fontWeight:700, textDecoration:'none' }}>Manage Plan</a>
                </div>
              </div>
              <div style={{ display:'flex', flexWrap:'wrap', gap:8, marginTop:14 }}>
                {features.map(f => (
                  <span key={f} style={{ padding:'4px 12px', borderRadius:20, background:'#f0fdf4', color:'#065f46', fontSize:12, fontWeight:600, border:'1px solid #bbf7d0' }}>✓ {f}</span>
                ))}
              </div>
            </div>

            <NewOrderWatcher />

            {/* This week insights */}
            <div style={{ background:'#fff', borderRadius:14, padding:'18px 20px', boxShadow:'0 1px 3px rgba(0,0,0,0.07)', marginBottom:20 }}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:10 }}>
                <h2 style={{ fontSize:16, fontWeight:700, color:'#111', margin:0 }}>📈 This Week</h2>
                <span style={{ fontSize:12, color:'#888' }}>last 7 days</span>
              </div>
              <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
                <div style={{ flex:1, minWidth:110, background:'#f9fafb', borderRadius:10, padding:'12px', textAlign:'center' }}>
                  <div style={{ fontSize:20, fontWeight:900, color:'#059669' }}>£{weekSales.toFixed(2)}</div>
                  <div style={{ fontSize:11, fontWeight:700, color:'#888' }}>SALES</div>
                </div>
                <div style={{ flex:1, minWidth:110, background:'#f9fafb', borderRadius:10, padding:'12px', textAlign:'center' }}>
                  <div style={{ fontSize:20, fontWeight:900, color:'#f97316' }}>{(weekOrders ?? []).length}</div>
                  <div style={{ fontSize:11, fontWeight:700, color:'#888' }}>ORDERS</div>
                </div>
                <div style={{ flex:2, minWidth:160, background:'#f9fafb', borderRadius:10, padding:'12px' }}>
                  <div style={{ fontSize:11, fontWeight:700, color:'#888', marginBottom:4 }}>TOP SELLERS</div>
                  {topItems.length === 0
                    ? <div style={{ fontSize:12, color:'#bbb', fontStyle:'italic' }}>No sales yet this week</div>
                    : topItems.map(([name, qty], i) => (
                        <div key={name} style={{ fontSize:12, color:'#333', fontWeight:600 }}>{['🥇','🥈','🥉'][i]} {name} <span style={{ color:'#999' }}>×{qty}</span></div>
                      ))}
                </div>
              </div>
            </div>

            {/* Events banner */}
            <a href="/van/events" style={{ display:'flex', alignItems:'center', gap:14, background:'linear-gradient(135deg,#312e81,#4c1d95)', borderRadius:14, padding:'18px 20px', marginBottom:20, textDecoration:'none', boxShadow:'0 2px 8px rgba(49,46,129,0.3)' }}>
              <span style={{ fontSize:34 }}>🎪</span>
              <div style={{ flex:1 }}>
                <div style={{ fontWeight:800, fontSize:15, color:'#fff' }}>Event Opportunities Across the UK</div>
                <div style={{ fontSize:12, color:'rgba(255,255,255,0.7)', marginTop:2 }}>Festivals, markets & private events looking for food vans — browse and book your pitch</div>
              </div>
              <span style={{ color:'#fff', fontSize:20 }}>→</span>
            </a>

            {/* My Vans */}
            <div style={{ background:'#fff', borderRadius:14, padding:'20px 22px', boxShadow:'0 1px 3px rgba(0,0,0,0.07)', marginBottom:20 }}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14 }}>
                <h2 style={{ fontSize:16, fontWeight:700, color:'#111', margin:0 }}>My Vans</h2>
                <a href="/dashboard/vans" style={{ fontSize:13, color:'#6366f1', fontWeight:600, textDecoration:'none' }}>Manage →</a>
              </div>
              {(vans ?? []).length === 0 ? (
                <div style={{ textAlign:'center', padding:'24px 0' }}>
                  <div style={{ fontSize:36, marginBottom:8 }}>🚐</div>
                  <div style={{ fontSize:14, color:'#888', marginBottom:12 }}>No vans added yet</div>
                  <a href="/dashboard/vans/new" style={{ padding:'9px 20px', borderRadius:10, background:'#f97316', color:'#fff', fontSize:13, fontWeight:700, textDecoration:'none' }}>+ Add Your First Van</a>
                </div>
              ) : (
                <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                  {(vans ?? []).map(van => (
                    <div key={van.id} style={{ display:'flex', alignItems:'center', gap:12, padding:'12px 14px', borderRadius:10, background:'#f9fafb', border:'1px solid #e5e7eb' }}>
                      <div style={{ width:10, height:10, borderRadius:'50%', background: isVanLive(van) ? '#10b981' : '#d1d5db', flexShrink:0 }} />
                      <div style={{ flex:1 }}>
                        <div style={{ fontWeight:700, fontSize:14, color:'#111' }}>{van.name || 'Unnamed Van'}</div>
                        <div style={{ fontSize:12, color:'#888' }}>{van.van_type || 'Van'} · {isVanLive(van) ? '🟢 Live' : '⚫ Offline'}</div>
                      </div>
                      <a href={`/dashboard/vans/${van.id}`} style={{ fontSize:12, color:'#6366f1', fontWeight:600, textDecoration:'none' }}>Edit →</a>
                    </div>
                  ))}
                  <a href="/dashboard/vans/new" style={{ display:'block', padding:'12px', borderRadius:10, border:'2px dashed #e5e7eb', textAlign:'center', color:'#888', fontSize:13, fontWeight:600, textDecoration:'none' }}>+ Add another van</a>
                </div>
              )}
            </div>

            {/* Recent Orders */}
            <div style={{ background:'#fff', borderRadius:14, padding:'20px 22px', boxShadow:'0 1px 3px rgba(0,0,0,0.07)', marginBottom:20 }}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14 }}>
                <h2 style={{ fontSize:16, fontWeight:700, color:'#111', margin:0 }}>Today's Orders</h2>
                <a href="/dashboard/orders" style={{ fontSize:13, color:'#6366f1', fontWeight:600, textDecoration:'none' }}>View all →</a>
              </div>
              {(todayOrders ?? []).length === 0 ? (
                <div style={{ textAlign:'center', padding:'20px 0', color:'#bbb', fontSize:14 }}>No orders today yet</div>
              ) : (
                <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
                  {(todayOrders ?? []).slice(0,5).map(o => (
                    <div key={o.id} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 12px', borderRadius:8, background:'#f9fafb' }}>
                      <span style={{ fontSize:13, color:'#555', fontFamily:'monospace' }}>{o.id?.slice(0,8)}…</span>
                      <span style={{
                        padding:'2px 10px', borderRadius:10, fontSize:11, fontWeight:700,
                        background: o.status === 'completed' ? '#d1fae5' : o.status === 'pending' ? '#fef3c7' : '#eff6ff',
                        color: o.status === 'completed' ? '#059669' : o.status === 'pending' ? '#b45309' : '#3b82f6',
                      }}>{o.status}</span>
                      <span style={{ fontSize:13, fontWeight:700, color:'#111' }}>£{(o.total ?? 0).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Event Opportunities */}
            <div style={{ background:'linear-gradient(135deg,#1e1b4b,#312e81)', borderRadius:14, padding:'20px 22px', color:'#fff' }}>
              <div style={{ fontWeight:700, fontSize:15, marginBottom:6 }}>🎪 Event Opportunities</div>
              <p style={{ fontSize:13, color:'rgba(255,255,255,0.65)', margin:'0 0 14px', lineHeight:1.6 }}>
                FoodTaxi publishes event catering jobs for registered vans. Check the board to find events near you and apply.
              </p>
              <a href="/van/events" style={{ display:'inline-block', padding:'9px 20px', borderRadius:10, background:'#f97316', color:'#fff', fontWeight:700, fontSize:13, textDecoration:'none' }}>
                View Event Board →
              </a>
            </div>
          </div>
        </div>

        {/* Mobile bottom nav */}
        <nav className="biz-bottom">
          {NAV.map(n => (
            <a key={n.href} href={n.href} style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:2, textDecoration:'none', color: n.active ? '#f97316' : '#9ca3af', fontSize:10, fontWeight:600, minWidth:56, flexShrink:0, padding:'2px 4px', scrollSnapAlign:'start' }}>
              <span style={{ fontSize:20 }}>{n.icon}</span>
              {n.label}
            </a>
          ))}
        </nav>
      </div>
    </>
  )
}
