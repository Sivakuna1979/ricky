// @ts-nocheck
'use client'
import { useState, useEffect, useMemo, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useWakeLock } from '@/lib/useWakeLock'
import { sortCategories } from '@/lib/categoryOrder'
import { speakAnnouncement } from '@/lib/speak'
import { shortOrderNumber } from '@/lib/orderNumber'
import { CurrentStopBanner } from '@/components/routes/CurrentStopBanner'
import { PosLoyaltyWidget } from '@/components/crm/PosLoyaltyWidget'
import { useStripeTerminal } from '@/lib/pos/useStripeTerminal'

// Never lose a completed sale to a dropped connection: if the till can't
// reach the server, the sale is saved here and retried automatically once
// back online, instead of failing outright.
const OFFLINE_QUEUE_KEY = 'pos-offline-queue'
const readOfflineQueue = (): any[] => {
  try { return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]') } catch { return [] }
}
const writeOfflineQueue = (q: any[]) => { try { localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q)) } catch {} }

const NAV = [
  { icon: '📊', label: 'Dashboard', href: '/dashboard' },
  { icon: '🚐', label: 'My Vans',   href: '/dashboard/vans' },
  { icon: '📦', label: 'Orders',    href: '/dashboard/orders' },
  { icon: '🧾', label: 'POS',       href: '/dashboard/pos', active: true },
  { icon: '🍳', label: 'Kitchen',   href: '/dashboard/kitchen' },
  { icon: '🎪', label: 'Events',    href: '/van/events' },
  { icon: '📋', label: 'Menu',      href: '/dashboard/menu' },
  { icon: '🧼', label: 'Hygiene',   href: '/dashboard/hygiene' },
  { icon: '💬', label: 'WhatsApp',  href: '/dashboard/whatsapp' },
  { icon: '📣', label: 'Marketing', href: '/dashboard/marketing' },
  { icon: '⚙️', label: 'Settings',  href: '/dashboard/settings' },
]

export default function PosPage() {
  useWakeLock()
  const [loading, setLoading]     = useState(true)
  const [biz, setBiz]             = useState<any>(null)
  const [vans, setVans]           = useState<any[]>([])
  const [vanId, setVanId]         = useState<string | null>(null)
  const [menuItems, setMenuItems] = useState<any[]>([])
  const [menuLoading, setMenuLoading] = useState(false)
  const [deals, setDeals]         = useState<any[]>([])
  const [category, setCategory]   = useState<string | null>(null)
  const [cart, setCart]           = useState<Record<string, number>>({})
  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [discountCode, setDiscountCode] = useState('')
  const [servedBy, setServedBy]   = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'cash_at_van' | 'card_at_van'>('cash_at_van')
  const [cashTendered, setCashTendered] = useState('')
  const [placing, setPlacing]     = useState(false)
  const [error, setError]         = useState('')
  const [lastSale, setLastSale]   = useState<any>(null)
  const [showSales, setShowSales] = useState(false)
  const [recentSales, setRecentSales] = useState<any[]>([])
  const [salesSearch, setSalesSearch] = useState('')
  const [readyOrders, setReadyOrders] = useState<any[]>([])
  const [handingOver, setHandingOver] = useState<string | null>(null)
  const [voiceOn, setVoiceOn] = useState(true)
  const [offlineQueue, setOfflineQueue] = useState<any[]>([])
  const [syncing, setSyncing] = useState(false)
  const [pickupStopId, setPickupStopId] = useState<string | null>(null)
  // L-B — Stripe Terminal. `terminalReady` reflects the current van having
  // a real, connected Stripe Terminal location set up in Integrations; a
  // business that hasn't connected Stripe Terminal sees no change at all
  // to the existing cash/card-label flow below.
  const [terminalReady, setTerminalReady] = useState(false)
  const [terminalLabel, setTerminalLabel] = useState<string | null>(null)
  const [useSimulatedReader, setUseSimulatedReader] = useState(false)
  const [chargingCard, setChargingCard] = useState(false)
  const channelRef = useRef<any>(null)
  const announcedRef = useRef<Set<string>>(new Set())
  const firstReadyFetchRef = useRef(true)
  const syncingRef = useRef(false)

  // Retries queued offline sales one at a time, stopping at the first
  // failure (still offline, or a real server error) and leaving the rest
  // queued for the next attempt — reads straight from localStorage each
  // time so it's never working off a stale in-memory copy.
  const syncOfflineQueue = async () => {
    if (syncingRef.current) return
    const queue = readOfflineQueue()
    if (!queue.length) return
    syncingRef.current = true
    setSyncing(true)
    for (const item of queue) {
      try {
        const res = await fetch('/api/orders/pos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(item.payload),
        })
        if (!res.ok) break
        const data = await res.json().catch(() => ({}))
        const remaining = readOfflineQueue().filter(q => q.localId !== item.localId)
        writeOfflineQueue(remaining)
        setOfflineQueue(remaining)
        // Swap the placeholder "Pending sync" row for the real synced order
        // once it exists, so it's no longer marked offline / receipt-less.
        setRecentSales(prev => prev.map(s => s.id === item.localId
          ? { ...s, id: data.id, order_number: data.order_number, guest_name: data.guest_name, created_at: data.created_at ?? s.created_at, offline: false }
          : s))
      } catch {
        break
      }
    }
    syncingRef.current = false
    setSyncing(false)
  }

  useEffect(() => {
    setOfflineQueue(readOfflineQueue())
    syncOfflineQueue()
    const onOnline = () => syncOfflineQueue()
    window.addEventListener('online', onOnline)
    // Bluetooth tethering can reconnect without ever firing the browser's
    // online event, so also just retry periodically.
    const interval = setInterval(syncOfflineQueue, 20000)
    return () => { window.removeEventListener('online', onOnline); clearInterval(interval) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const voiceOnRef = useRef(true)
  useEffect(() => {
    const saved = localStorage.getItem('pos-voice-collection')
    if (saved != null) setVoiceOn(saved === '1')
    const savedSim = localStorage.getItem('pos-terminal-simulated')
    if (savedSim != null) setUseSimulatedReader(savedSim === '1')
  }, [])

  // L-B — re-checked every time the selected van changes (each van can
  // have its own Stripe Terminal location, or none at all).
  useEffect(() => {
    if (!vanId) { setTerminalReady(false); return }
    fetch(`/api/pos/terminal/status?van_id=${vanId}`).then(r => r.json()).then(d => {
      setTerminalReady(Boolean(d.ready))
      setTerminalLabel(d.terminal_label ?? null)
    }).catch(() => setTerminalReady(false))
  }, [vanId])
  useEffect(() => {
    voiceOnRef.current = voiceOn
    localStorage.setItem('pos-voice-collection', voiceOn ? '1' : '0')
  }, [voiceOn])

  // Speaks the customer's name (or just the last 2 digits of the order
  // number — quicker to say and hear than the full "FT-20260729-0033" —
  // if no name was taken) out loud so staff don't have to shout across the
  // counter every time an order comes off the fryer. The same announcement
  // also plays on the customer-facing display screen. Reads voiceOnRef/
  // channelRef (not the state directly) so it stays correct even though
  // it's captured once by the ready-orders subscription effect below.
  const announceReady = (order: any) => {
    const who = order.guest_name && order.guest_name !== 'Walk-in customer'
      ? order.guest_name
      : `Order ${shortOrderNumber(order.order_number)}`
    const text = `${who}, your order is ready for collection!`
    channelRef.current?.send({ type: 'broadcast', event: 'order_ready', payload: { text } })
    if (voiceOnRef.current) speakAnnouncement(text)
  }

  useEffect(() => {
    const supabase = createClient()
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) { window.location.href = '/login'; return }
      const { data: userData } = await supabase.from('users').select('id').eq('auth_id', user.id).maybeSingle()
      let b: any = null
      if (userData?.id) {
        const { data } = await supabase.from('businesses').select('id, name').eq('owner_id', userData.id).maybeSingle()
        b = data
      }
      if (!b) { const { data: r } = await supabase.rpc('get_my_business'); if (r) b = r }
      if (!b) { window.location.href = '/register/business'; return }
      setBiz(b)
      const { data: vs } = await supabase.from('vans')
        .select('id, name, accepts_cash, accepts_card_at_van, category_order')
        .eq('business_id', b.id).eq('is_active', true)
      setVans(vs ?? [])
      if (vs?.length) setVanId(vs[0].id)
      setLoading(false)
    })
  }, [])

  useEffect(() => {
    if (!vanId) return
    setMenuLoading(true)
    setCart({})
    const supabase = createClient()
    const itemsKey = `pos-cache-menu-${vanId}`
    const dealsKey = `pos-cache-deals-${vanId}`
    // A weak/no signal (common with the Bluetooth-tethered display setup)
    // can leave a Supabase query hanging far longer than a cashier can
    // wait — race it against a timeout and fall back to whatever menu/deals
    // were last cached, so the till still works with no connection at all.
    const withTimeout = (p: any, ms = 7000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))])

    withTimeout(supabase.from('menu_items').select('*').eq('van_id', vanId).eq('available', true).order('category').order('name'))
      .then((res: any) => {
        if (!res?.data) throw new Error('no data')
        setMenuItems(res.data)
        try { localStorage.setItem(itemsKey, JSON.stringify(res.data)) } catch {}
      })
      .catch(() => {
        try { const cached = JSON.parse(localStorage.getItem(itemsKey) || 'null'); if (cached) setMenuItems(cached) } catch {}
      })
      .finally(() => setMenuLoading(false))

    withTimeout(supabase.from('menu_deals').select('*, menu_deal_items(menu_item_id)').eq('van_id', vanId).eq('active', true))
      .then((res: any) => {
        if (!res?.data) throw new Error('no data')
        setDeals(res.data.map((d: any) => ({ ...d, itemIds: new Set(d.menu_deal_items.map((di: any) => di.menu_item_id)) })))
        try { localStorage.setItem(dealsKey, JSON.stringify(res.data)) } catch {}
      })
      .catch(() => {
        try {
          const cached = JSON.parse(localStorage.getItem(dealsKey) || 'null')
          if (cached) setDeals(cached.map((d: any) => ({ ...d, itemIds: new Set(d.menu_deal_items.map((di: any) => di.menu_item_id)) })))
        } catch {}
      })
  }, [vanId])

  // Applies "any N of these for £X" deals to the cart: greedily forms as many
  // complete bundles as possible per deal (processed in a fixed order so the
  // same unit is never claimed by two deals), discounting the most expensive
  // qualifying units first so the customer always gets the better outcome.
  const computeDealPricing = (cartLines: any[], cartQtys: Record<string, number>) => {
    const remaining: Record<string, number> = {}
    for (const line of cartLines) remaining[line.id] = cartQtys[line.id] ?? 0

    let discount = 0
    const breakdown: { name: string; bundles: number }[] = []

    for (const deal of deals) {
      const units: { id: string; price: number }[] = []
      for (const line of cartLines) {
        if (!deal.itemIds.has(line.id)) continue
        for (let i = 0; i < (remaining[line.id] ?? 0); i++) units.push({ id: line.id, price: line.price })
      }
      const bundles = Math.floor(units.length / deal.quantity)
      if (bundles <= 0) continue
      units.sort((a, b) => b.price - a.price)
      const used = units.slice(0, bundles * deal.quantity)
      const usedSum = used.reduce((s, u) => s + u.price, 0)
      discount += usedSum - bundles * Number(deal.deal_price)
      breakdown.push({ name: deal.name, bundles })
      const usedCount: Record<string, number> = {}
      for (const u of used) usedCount[u.id] = (usedCount[u.id] ?? 0) + 1
      for (const id in usedCount) remaining[id] -= usedCount[id]
    }
    return { discount: Math.max(0, discount), breakdown }
  }

  // Orders the kitchen has finished — waiting for the customer to be handed
  // their food and the sale to actually complete.
  useEffect(() => {
    if (!vanId) return
    const supabase = createClient()
    const fetchReady = () => {
      supabase.from('orders').select('id, order_number, guest_name, total, created_at, order_items(*)')
        .eq('van_id', vanId).eq('status', 'ready')
        .order('created_at', { ascending: true })
        .then(({ data }) => {
          const orders = data ?? []
          if (!firstReadyFetchRef.current) {
            for (const o of orders) {
              if (!announcedRef.current.has(o.id)) announceReady(o)
            }
          }
          for (const o of orders) announcedRef.current.add(o.id)
          firstReadyFetchRef.current = false
          setReadyOrders(orders)
        })
    }
    fetchReady()
    const channel = supabase.channel(`pos-ready-${vanId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `van_id=eq.${vanId}` }, fetchReady)
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [vanId])

  const handOver = async (orderId: string) => {
    setHandingOver(orderId)
    // Phase I audit finding: this used to update the order directly from
    // the browser, silently bypassing PATCH /api/orders/[id]/status — the
    // one place stock deduction (Phase C8) and now loyalty earning/CRM
    // tracking (Phase I) are triggered. Routing through the API instead
    // fixes both in one change.
    await fetch(`/api/orders/${orderId}/status`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'collected' }),
    })
    setHandingOver(null)
  }

  const loadRecentSales = () => {
    if (!vanId) return
    const supabase = createClient()
    const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0)
    supabase.from('orders').select('id, order_number, guest_name, total, created_at, source')
      .eq('van_id', vanId).gte('created_at', startOfToday.toISOString())
      .order('created_at', { ascending: false }).limit(100)
      .then(({ data }) => setRecentSales(data ?? []))
  }
  useEffect(() => { if (showSales) loadRecentSales() }, [vanId, showSales]) // eslint-disable-line react-hooks/exhaustive-deps

  // Live broadcast to the customer-facing display screen (public, no auth) —
  // an ephemeral Realtime channel, nothing written to the database.
  useEffect(() => {
    if (!vanId) return
    const supabase = createClient()
    const channel = supabase.channel(`pos-display-${vanId}`)
    channel.subscribe()
    channelRef.current = channel
    return () => { supabase.removeChannel(channel) }
  }, [vanId]) // eslint-disable-line react-hooks/exhaustive-deps

  const van = vans.find(v => v.id === vanId)
  // Categories follow the owner's chosen order (set in Menu → Category
  // Order), falling back to alphabetical-with-Drinks-last for anything not
  // yet placed.
  const categories = useMemo(() => {
    const set = new Set(menuItems.map(i => i.category).filter(Boolean))
    return sortCategories(Array.from(set), van?.category_order)
  }, [menuItems, van?.category_order])
  const visibleItems = category ? menuItems.filter(i => i.category === category) : menuItems
  // Group into sections (e.g. Chips / Drinks / Extras / Fish) so the menu
  // reads like an actual menu board instead of one long jumbled list —
  // items already arrive sorted by category from the query.
  const groupedItems = useMemo(() => {
    const byCategory = new Map<string, any[]>()
    for (const item of visibleItems) {
      const key = item.category || 'Other'
      if (!byCategory.has(key)) byCategory.set(key, [])
      byCategory.get(key)!.push(item)
    }
    const order = sortCategories(Array.from(byCategory.keys()), van?.category_order)
    return order.map(category => ({ category, items: byCategory.get(category)! }))
  }, [visibleItems, van?.category_order])

  const cartLines = menuItems.filter(i => cart[i.id])
  const cartSubtotal = cartLines.reduce((s, i) => s + i.price * cart[i.id], 0)
  const dealPricing = useMemo(() => computeDealPricing(cartLines, cart), [cartLines, cart, deals]) // eslint-disable-line react-hooks/exhaustive-deps
  const cartTotal = Math.max(0, cartSubtotal - dealPricing.discount)
  const cartCount = Object.values(cart).reduce((s: number, n: any) => s + n, 0)

  const addItem = (id: string) => setCart(c => ({ ...c, [id]: (c[id] ?? 0) + 1 }))
  const decItem = (id: string) => setCart(c => {
    const n = (c[id] ?? 0) - 1
    const next = { ...c }
    if (n <= 0) delete next[id]; else next[id] = n
    return next
  })

  // L-B — a no-op hook (status stays 'unavailable') for any business that
  // hasn't connected Stripe Terminal, so this line changes nothing for
  // the vast majority of installs.
  const terminal = useStripeTerminal({ ready: terminalReady, simulated: useSimulatedReader })
  useEffect(() => { localStorage.setItem('pos-terminal-simulated', useSimulatedReader ? '1' : '0') }, [useSimulatedReader])

  const tendered = paymentMethod === 'cash_at_van' ? Number(cashTendered) || 0 : null
  const changeDue = tendered != null ? Math.max(0, tendered - cartTotal) : null
  const shortBy = tendered != null && tendered < cartTotal ? cartTotal - tendered : 0

  // Push the live sale state to the customer-facing screen on every change.
  useEffect(() => {
    channelRef.current?.send({
      type: 'broadcast',
      event: 'sale_update',
      payload: {
        lines: cartLines.map(i => ({ name: i.name, price: i.price, qty: cart[i.id] })),
        total: cartTotal,
        paymentMethod,
        tendered,
        changeDue,
      },
    })
  }, [cart, cartTotal, paymentMethod, tendered]) // eslint-disable-line react-hooks/exhaustive-deps

  const completeSale = async () => {
    if (!cartLines.length || !vanId) return
    setPlacing(true); setError('')
    const payload = {
      van_id: vanId,
      payment_method: paymentMethod,
      customer_name: customerName || undefined,
      customer_email: customerEmail || undefined,
      customer_phone: customerPhone || undefined,
      discount_code: discountCode || undefined,
      served_by: servedBy || undefined,
      cash_tendered: paymentMethod === 'cash_at_van' ? tendered ?? undefined : undefined,
      discount_amount: dealPricing.discount || undefined,
      pickup_stop_id: pickupStopId || undefined,
      items: cartLines.map(i => ({ menu_item_id: i.id, name: i.name, price: i.price, quantity: cart[i.id], item_total: i.price * cart[i.id] })),
    }
    try {
      // A weak/no signal can leave this hanging far longer than a cashier
      // can wait at the counter — cap it so a bad connection falls through
      // to the offline queue instead of just spinning forever.
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 8000)
      const res = await fetch('/api/orders/pos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
      clearTimeout(timeoutId)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data.error?.formErrors?.join?.(', ') ?? data.error ?? 'Could not complete the sale'); setPlacing(false); return }
      // Phase I — the server may have applied a promo/voucher code
      // on top of the till's own deal discount, so its returned total is
      // authoritative, not the client-computed cartTotal.
      const finalTotal = data.total ?? cartTotal
      setLastSale({ id: data.id, order_number: data.order_number, total: finalTotal, count: cartCount })
      setRecentSales(s => [{ id: data.id, order_number: data.order_number, guest_name: data.guest_name, total: finalTotal, created_at: data.created_at, source: 'pos' }, ...s])
      channelRef.current?.send({
        type: 'broadcast', event: 'sale_complete',
        payload: { order_number: data.order_number, total: cartTotal, changeDue },
      })
      setCart({}); setCustomerName(''); setCustomerEmail(''); setCustomerPhone(''); setDiscountCode(''); setCashTendered('')
    } catch {
      // No connection at all (or too slow to matter) — never lose a
      // completed sale: queue it locally, keep serving customers, and sync
      // automatically once back online.
      const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const queued = [...readOfflineQueue(), { localId, payload, queuedAt: new Date().toISOString() }]
      writeOfflineQueue(queued)
      setOfflineQueue(queued)
      setLastSale({ id: null, order_number: 'Pending sync', total: cartTotal, count: cartCount, offline: true })
      setRecentSales(s => [{ id: localId, order_number: 'Pending sync', guest_name: customerName || undefined, total: cartTotal, created_at: new Date().toISOString(), source: 'pos', offline: true }, ...s])
      channelRef.current?.send({
        type: 'broadcast', event: 'sale_complete',
        payload: { order_number: 'Pending sync', total: cartTotal, changeDue },
      })
      setCart({}); setCustomerName(''); setCustomerEmail(''); setCustomerPhone(''); setDiscountCode(''); setCashTendered('')
    }
    setPlacing(false)
  }

  // L-B — the real Stripe Terminal path. Only ever called when
  // `terminalReady && terminal.status === 'connected'` (see the payment
  // buttons below) — completeSale() above is completely untouched and
  // still handles every cash sale and every card_at_van sale at a van
  // with no Stripe Terminal connected.
  const chargeViaTerminal = async () => {
    if (!cartLines.length || !vanId) return
    setChargingCard(true); setError('')
    const payload = {
      van_id: vanId,
      customer_name: customerName || undefined,
      customer_email: customerEmail || undefined,
      customer_phone: customerPhone || undefined,
      discount_code: discountCode || undefined,
      served_by: servedBy || undefined,
      discount_amount: dealPricing.discount || undefined,
      pickup_stop_id: pickupStopId || undefined,
      items: cartLines.map(i => ({ menu_item_id: i.id, name: i.name, price: i.price, quantity: cart[i.id], item_total: i.price * cart[i.id] })),
    }
    const result = await terminal.chargeCard(payload)
    if (!result.ok) {
      setError(result.error ?? 'Card payment failed.')
      setChargingCard(false)
      return
    }
    setLastSale({ id: result.orderId, order_number: null, total: cartTotal, count: cartCount, terminalCharge: true })
    channelRef.current?.send({ type: 'broadcast', event: 'sale_complete', payload: { order_number: 'Card payment', total: cartTotal, changeDue: 0 } })
    setCart({}); setCustomerName(''); setCustomerEmail(''); setCustomerPhone(''); setDiscountCode('')
    setChargingCard(false)
  }

  const inp = { padding: '10px 12px', borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 14, outline: 'none', boxSizing: 'border-box' as const }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        html,body{margin:0;padding:0}
        .wrap{display:flex;flex-direction:column;min-height:100vh;background:#f5f6fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif}
        .topbar{background:#fff;border-bottom:1px solid #e5e7eb;height:56px;display:flex;align-items:center;justify-content:space-between;padding:0 20px;position:sticky;top:0;z-index:100;box-shadow:0 1px 3px rgba(0,0,0,0.06)}
        .sidebar{width:200px;flex-shrink:0;background:#fff;border-right:1px solid #e5e7eb;padding:16px 10px;min-height:calc(100vh - 56px)}
        .main{flex:1;min-width:0;padding:20px;display:flex;gap:20px;align-items:flex-start}
        .body{display:flex;flex:1}
        .bottom{display:none;position:fixed;bottom:0;left:0;right:0;background:#fff;border-top:1px solid #e5e7eb;z-index:100;padding:8px 10px 18px;overflow-x:auto;-webkit-overflow-scrolling:touch;gap:14px}
        .bottom::-webkit-scrollbar{display:none}
        @media(max-width:800px){.sidebar{display:none}.main{padding:12px;padding-bottom:90px;flex-direction:column}.pos-cart{width:100%!important;position:static!important}.bottom{display:flex;justify-content:flex-start}}
      ` }} />
      <div className="wrap">
        <div className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 32, height: 32, borderRadius: 8, background: 'linear-gradient(135deg,#f97316,#dc2626)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 900, color: '#fff' }}>FT</div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 15, color: '#111', lineHeight: 1 }}>FoodTaxi</div>
              {biz?.name && <div style={{ fontSize: 11, color: '#888' }}>{biz.name}</div>}
            </div>
          </div>
          {vans.length > 1 && (
            <select value={vanId ?? ''} onChange={e => setVanId(e.target.value)} style={{ ...inp, padding: '6px 10px', fontSize: 13 }}>
              {vans.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          )}
        </div>
        <div className="body">
          <div className="sidebar">
            {NAV.map(n => (
              <a key={n.href} href={n.href} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '10px 12px', borderRadius: 10, marginBottom: 3, fontSize: 14, fontWeight: 600, textDecoration: 'none', color: n.active ? '#f97316' : '#555', background: n.active ? '#fff7ed' : 'transparent', border: n.active ? '1px solid #fed7aa' : '1px solid transparent' }}>
                <span style={{ fontSize: 16 }}>{n.icon}</span>{n.label}
              </a>
            ))}
          </div>

          <div className="main">
            {loading ? (
              <div style={{ textAlign: 'center', padding: 40, color: '#888', width: '100%' }}>Loading…</div>
            ) : vans.length === 0 ? (
              <div style={{ textAlign: 'center', padding: 40, color: '#888', width: '100%' }}>
                No active van yet. <a href="/dashboard/vans/new" style={{ color: '#f97316', fontWeight: 700 }}>Add a van</a> before taking POS sales.
              </div>
            ) : (
              <>
                {/* ── Menu grid ── */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  {readyOrders.length > 0 && (
                    <div style={{ background: '#ecfdf5', border: '2px solid #10b981', borderRadius: 14, padding: 14, marginBottom: 14 }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <div style={{ fontWeight: 800, fontSize: 13, color: '#065f46' }}>🔔 Ready for Pickup — {readyOrders.length}</div>
                        <button onClick={() => setVoiceOn(v => !v)} title={voiceOn ? 'Voice announcements on' : 'Voice announcements off'}
                          style={{ padding: '4px 10px', borderRadius: 8, border: '1px solid #10b981', background: voiceOn ? '#10b981' : '#fff', color: voiceOn ? '#fff' : '#10b981', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>
                          {voiceOn ? '🔊 Voice On' : '🔇 Voice Off'}
                        </button>
                      </div>
                      {readyOrders.map(o => (
                        <div key={o.id} style={{ padding: '9px 0', borderBottom: '1px solid rgba(16,185,129,0.2)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <span style={{ fontWeight: 800, fontSize: 13, color: '#111' }}>#{(o.order_number ?? o.id.slice(0, 8)).toUpperCase()}</span>
                              {o.guest_name && <span style={{ fontSize: 12, color: '#666' }}> · {o.guest_name}</span>}
                              <span style={{ fontSize: 12, color: '#666' }}> · £{Number(o.total).toFixed(2)}</span>
                            </div>
                            <button onClick={() => announceReady(o)} title="Call out again"
                              style={{ padding: '7px 10px', borderRadius: 8, border: '1px solid #10b981', background: '#fff', color: '#059669', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                              📢
                            </button>
                            <button onClick={() => handOver(o.id)} disabled={handingOver === o.id}
                              style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: '#059669', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer', opacity: handingOver === o.id ? 0.6 : 1, whiteSpace: 'nowrap' }}>
                              {handingOver === o.id ? '…' : '✅ Hand Over'}
                            </button>
                          </div>
                          <div style={{ background: '#fff', borderRadius: 8, padding: '8px 10px' }}>
                            <div style={{ fontSize: 10, fontWeight: 800, color: '#059669', marginBottom: 3, letterSpacing: 0.3 }}>CHECK BEFORE HANDING OVER</div>
                            {(o.order_items ?? []).map((it: any, i: number) => (
                              <div key={it.id ?? i} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '2px 0' }}>
                                <span style={{ fontWeight: 800, color: '#0e7490', minWidth: 22 }}>{it.quantity}×</span>
                                <span style={{ color: '#111', fontWeight: 600 }}>{it.name}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {offlineQueue.length > 0 && (
                    <div style={{ background: '#fef3c7', border: '1px solid #f59e0b', borderRadius: 12, padding: '10px 14px', marginBottom: 14, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#92400e' }}>📴 {offlineQueue.length} sale{offlineQueue.length !== 1 ? 's' : ''} saved offline — will sync automatically once connected</div>
                      <button onClick={syncOfflineQueue} disabled={syncing}
                        style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: '#f59e0b', color: '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer', opacity: syncing ? 0.6 : 1 }}>
                        {syncing ? 'Syncing…' : '🔄 Sync now'}
                      </button>
                    </div>
                  )}

                  <CurrentStopBanner vanId={vanId} onStopChange={setPickupStopId} />
                  <PosLoyaltyWidget onVoucherIssued={(code) => setDiscountCode(code)} />

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                    <h1 style={{ fontSize: 20, fontWeight: 800, margin: 0, color: '#111' }}>🧾 Till — {van?.name}</h1>
                    <button onClick={() => setShowSales(v => !v)}
                      style={{ padding: '7px 14px', borderRadius: 10, border: '1px solid #e5e7eb', background: showSales ? '#ecfeff' : '#fff', color: '#0e7490', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                      🧾 Sales & Receipts {showSales ? '▲' : '▼'}
                    </button>
                  </div>

                  {showSales && (
                    <div style={{ background: '#fff', borderRadius: 14, padding: 14, boxShadow: '0 1px 4px rgba(0,0,0,0.08)', marginBottom: 16 }}>
                      <div style={{ fontWeight: 800, fontSize: 14, color: '#111', marginBottom: 10 }}>Today's Sales — {recentSales.length}</div>
                      <input value={salesSearch} onChange={e => setSalesSearch(e.target.value)} placeholder="Search by name or order #"
                        style={{ ...inp, width: '100%', marginBottom: 10 }} />
                      <div style={{ maxHeight: 280, overflowY: 'auto' }}>
                        {recentSales.length === 0 && <div style={{ color: '#bbb', fontSize: 13, padding: '10px 0' }}>No sales yet today.</div>}
                        {recentSales
                          .filter(s => {
                            const q = salesSearch.trim().toLowerCase()
                            if (!q) return true
                            return (s.guest_name ?? '').toLowerCase().includes(q) || (s.order_number ?? '').toLowerCase().includes(q)
                          })
                          .map(s => (
                            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid #f3f4f6' }}>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 13, fontWeight: 700, color: '#111' }}>
                                  {s.offline ? 'Pending sync' : `#${(s.order_number ?? s.id.slice(0, 8)).toUpperCase()}`}
                                  {s.source === 'pos' && <span style={{ marginLeft: 6, fontSize: 9, fontWeight: 800, color: '#0e7490', background: '#ecfeff', padding: '1px 6px', borderRadius: 8 }}>TILL</span>}
                                </div>
                                <div style={{ fontSize: 11, color: '#999' }}>
                                  {s.guest_name ? `${s.guest_name} · ` : ''}{new Date(s.created_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                                </div>
                              </div>
                              <div style={{ fontWeight: 800, fontSize: 13, color: '#111' }}>£{Number(s.total).toFixed(2)}</div>
                              {s.offline && <span style={{ fontSize: 10, fontWeight: 800, color: '#b45309', whiteSpace: 'nowrap' }}>📴 pending</span>}
                              <a href={`/receipt/${s.id}`} target="_blank" rel="noopener noreferrer"
                                style={{ padding: '6px 12px', borderRadius: 8, background: '#0e7490', color: '#fff', fontWeight: 700, fontSize: 11, textDecoration: 'none', whiteSpace: 'nowrap', opacity: s.offline ? 0.4 : 1, pointerEvents: s.offline ? 'none' : 'auto' }}>
                                🖨️ Receipt
                              </a>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                  {categories.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
                      <button onClick={() => setCategory(null)} style={{ padding: '6px 14px', borderRadius: 16, border: category === null ? '2px solid #0e7490' : '1px solid #e5e7eb', background: category === null ? '#ecfeff' : '#fff', color: category === null ? '#0e7490' : '#555', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>All</button>
                      {categories.map(c => (
                        <button key={c} onClick={() => setCategory(c)} style={{ padding: '6px 14px', borderRadius: 16, border: category === c ? '2px solid #0e7490' : '1px solid #e5e7eb', background: category === c ? '#ecfeff' : '#fff', color: category === c ? '#0e7490' : '#555', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>{c}</button>
                      ))}
                    </div>
                  )}

                  {menuLoading ? (
                    <div style={{ color: '#999', padding: 20 }}>Loading menu…</div>
                  ) : visibleItems.length === 0 ? (
                    <div style={{ color: '#999', padding: 20 }}>No available menu items. Add some in <a href="/dashboard/menu" style={{ color: '#f97316' }}>Menu</a>.</div>
                  ) : (
                    groupedItems.map(group => (
                      <div key={group.category} style={{ marginBottom: 22 }}>
                        <div style={{ fontSize: 12, fontWeight: 800, color: '#f97316', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8, paddingBottom: 6, borderBottom: '2px solid #fed7aa' }}>
                          {group.category} <span style={{ color: '#c4c9d4', fontWeight: 600 }}>({group.items.length})</span>
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', gap: 10 }}>
                          {group.items.map(item => {
                            const itemDeal = deals.find(d => d.itemIds.has(item.id))
                            return (
                            <button key={item.id} onClick={() => addItem(item.id)}
                              style={{ textAlign: 'left', padding: '14px', borderRadius: 14, border: cart[item.id] ? '2px solid #0e7490' : '1px solid #e5e7eb', background: cart[item.id] ? '#ecfeff' : '#fff', cursor: 'pointer', position: 'relative' }}>
                              {cart[item.id] > 0 && (
                                <span style={{ position: 'absolute', top: 8, right: 8, background: '#0e7490', color: '#fff', borderRadius: 999, minWidth: 22, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 800, padding: '0 6px' }}>{cart[item.id]}</span>
                              )}
                              {itemDeal && (
                                <div style={{ display: 'inline-block', marginBottom: 5, padding: '2px 7px', borderRadius: 8, background: '#fef3c7', color: '#92400e', fontSize: 10, fontWeight: 800 }}>
                                  🏷️ {itemDeal.quantity} for £{Number(itemDeal.deal_price).toFixed(2)}
                                </div>
                              )}
                              <div style={{ fontWeight: 700, fontSize: 14, color: '#111', marginBottom: 4 }}>{item.name}</div>
                              <div style={{ fontWeight: 800, fontSize: 15, color: '#0e7490' }}>£{Number(item.price).toFixed(2)}</div>
                            </button>
                            )
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* ── Cart / checkout ── */}
                <div className="pos-cart" style={{ width: 340, maxWidth: '100%', boxSizing: 'border-box', flexShrink: 0, background: '#fff', borderRadius: 14, padding: 18, boxShadow: '0 1px 4px rgba(0,0,0,0.08)', position: 'sticky', top: 76 }}>
                  {lastSale ? (
                    <div style={{ textAlign: 'center', padding: '20px 0' }}>
                      <div style={{ fontSize: 40, marginBottom: 10 }}>{lastSale.offline ? '📴' : '🍳'}</div>
                      <div style={{ fontWeight: 800, fontSize: 17, color: lastSale.offline ? '#b45309' : '#059669', marginBottom: 4 }}>{lastSale.offline ? 'Saved offline — payment taken' : lastSale.terminalCharge ? 'Card charged — now preparing' : 'Payment taken — now preparing'}</div>
                      <div style={{ fontSize: 13, color: '#666', marginBottom: 2 }}>{lastSale.offline ? 'No connection right now' : lastSale.order_number ? `Order #${lastSale.order_number}` : 'Verified by Stripe Terminal'}</div>
                      <div style={{ fontSize: 11, color: '#999', marginBottom: 2 }}>{lastSale.offline ? 'This sale will sync to the kitchen and your records automatically once back online.' : 'It\'ll show on the Kitchen screen, then land in "Ready for Pickup" above once made.'}</div>
                      <div style={{ fontSize: 22, fontWeight: 900, color: '#111', margin: '10px 0' }}>£{lastSale.total.toFixed(2)}</div>
                      {lastSale.id && (
                        <a href={`/receipt/${lastSale.id}`} target="_blank" rel="noopener noreferrer"
                          style={{ display: 'block', padding: '11px', borderRadius: 10, border: '1px solid #e5e7eb', color: '#0e7490', fontWeight: 700, fontSize: 13, textDecoration: 'none', marginBottom: 8 }}>
                          🧾 View / Print / Email Receipt
                        </a>
                      )}
                      <button onClick={() => {
                        setLastSale(null)
                        channelRef.current?.send({ type: 'broadcast', event: 'sale_update', payload: { lines: [], total: 0, paymentMethod: 'cash_at_van', tendered: null, changeDue: null } })
                      }} style={{ width: '100%', padding: '12px', borderRadius: 10, border: 'none', background: '#0e7490', color: '#fff', fontWeight: 800, fontSize: 14, cursor: 'pointer' }}>
                        🧾 New Sale
                      </button>
                    </div>
                  ) : (
                    <>
                      <div style={{ fontWeight: 800, fontSize: 15, color: '#111', marginBottom: 10 }}>Current Sale</div>
                      {cartLines.length === 0 ? (
                        <div style={{ color: '#bbb', fontSize: 13, padding: '20px 0', textAlign: 'center' }}>Tap items to add them</div>
                      ) : (
                        <div style={{ marginBottom: 12, maxHeight: 260, overflowY: 'auto' }}>
                          {cartLines.map(item => (
                            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 0', borderBottom: '1px solid #f3f4f6' }}>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ fontSize: 13, fontWeight: 600, color: '#333', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</div>
                                <div style={{ fontSize: 11, color: '#999' }}>£{(item.price * cart[item.id]).toFixed(2)}</div>
                              </div>
                              <button onClick={() => decItem(item.id)} style={{ width: 26, height: 26, borderRadius: '50%', border: '1px solid #e5e7eb', background: '#fff', cursor: 'pointer', fontWeight: 800 }}>−</button>
                              <span style={{ fontSize: 13, fontWeight: 700, minWidth: 16, textAlign: 'center' }}>{cart[item.id]}</span>
                              <button onClick={() => addItem(item.id)} style={{ width: 26, height: 26, borderRadius: '50%', border: 'none', background: '#0e7490', color: '#fff', cursor: 'pointer', fontWeight: 800 }}>+</button>
                            </div>
                          ))}
                        </div>
                      )}

                      {dealPricing.discount > 0 && (
                        <div style={{ borderTop: '2px solid #f3f4f6', paddingTop: 10 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#666' }}>
                            <span>Subtotal</span><span>£{cartSubtotal.toFixed(2)}</span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#059669', fontWeight: 700, marginTop: 2 }}>
                            <span>🏷️ Deal savings{dealPricing.breakdown.length ? ` (${dealPricing.breakdown.map(b => `${b.name} ×${b.bundles}`).join(', ')})` : ''}</span>
                            <span>−£{dealPricing.discount.toFixed(2)}</span>
                          </div>
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: 16, padding: '10px 0', borderTop: dealPricing.discount > 0 ? 'none' : '2px solid #f3f4f6', marginBottom: 12 }}>
                        <span>Total</span><span>£{cartTotal.toFixed(2)}</span>
                      </div>

                      <input value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="Customer name (optional)" style={{ ...inp, width: '100%', marginBottom: 8 }} />
                      <input value={customerEmail} onChange={e => setCustomerEmail(e.target.value)} type="email" placeholder="Email — for emailed receipt (optional)" style={{ ...inp, width: '100%', marginBottom: 8 }} />
                      <input value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} placeholder="Phone — for loyalty (optional)" style={{ ...inp, width: '100%', marginBottom: 8 }} />
                      <input value={discountCode} onChange={e => setDiscountCode(e.target.value.toUpperCase())} placeholder="Promo/voucher code (optional)" style={{ ...inp, width: '100%', marginBottom: 8 }} />
                      <input value={servedBy} onChange={e => setServedBy(e.target.value)} placeholder="Served by (optional)" style={{ ...inp, width: '100%', marginBottom: 10 }} />

                      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
                        <button onClick={() => setPaymentMethod('cash_at_van')} style={{ flex: 1, padding: '10px', borderRadius: 10, cursor: 'pointer', fontWeight: 700, fontSize: 13, border: paymentMethod === 'cash_at_van' ? '2px solid #0e7490' : '1px solid #e5e7eb', background: paymentMethod === 'cash_at_van' ? '#ecfeff' : '#fff', color: paymentMethod === 'cash_at_van' ? '#0e7490' : '#555' }}>💷 Cash</button>
                        <button onClick={() => setPaymentMethod('card_at_van')} style={{ flex: 1, padding: '10px', borderRadius: 10, cursor: 'pointer', fontWeight: 700, fontSize: 13, border: paymentMethod === 'card_at_van' ? '2px solid #0e7490' : '1px solid #e5e7eb', background: paymentMethod === 'card_at_van' ? '#ecfeff' : '#fff', color: paymentMethod === 'card_at_van' ? '#0e7490' : '#555' }}>💳 Card</button>
                      </div>

                      {/* L-B — only shown at all when this van has a real,
                          connected Stripe Terminal set up; otherwise Card
                          behaves exactly as it always has (a staff-recorded
                          label, "Complete Sale" below). */}
                      {paymentMethod === 'card_at_van' && terminalReady && (
                        <div style={{ marginBottom: 12, padding: '8px 10px', borderRadius: 8, background: terminal.status === 'connected' ? '#ecfdf5' : '#fef3c7', fontSize: 12, fontWeight: 700, color: terminal.status === 'connected' ? '#059669' : '#92400e' }}>
                          {terminal.status === 'connected' && `🟢 ${terminalLabel ?? 'Card reader'} connected`}
                          {terminal.status === 'connecting' && '🟡 Connecting to card reader…'}
                          {terminal.status === 'loading' && '🟡 Starting card reader…'}
                          {terminal.status === 'error' && '🔴 Card reader unavailable — check Integrations'}
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontWeight: 600, cursor: 'pointer' }}>
                            <input type="checkbox" checked={useSimulatedReader} onChange={e => setUseSimulatedReader(e.target.checked)} />
                            Use test (simulated) reader
                          </label>
                        </div>
                      )}

                      {paymentMethod === 'cash_at_van' && (
                        <div style={{ marginBottom: 12 }}>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                            <button type="button" onClick={() => setCashTendered(String(cartTotal))}
                              style={{ flex: '1 1 auto', padding: '9px 6px', borderRadius: 8, border: '2px solid #059669', background: '#ecfdf5', color: '#059669', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>
                              Exact £{cartTotal.toFixed(2)}
                            </button>
                            {[5, 10, 20, 50].filter(n => n >= cartTotal).map(n => (
                              <button key={n} type="button" onClick={() => setCashTendered(String(n))}
                                style={{ flex: '1 1 auto', padding: '9px 6px', borderRadius: 8, border: '1px solid #e5e7eb', background: '#fff', color: '#0e7490', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>
                                £{n}
                              </button>
                            ))}
                          </div>
                          <input type="number" step="0.01" inputMode="decimal" value={cashTendered} onChange={e => setCashTendered(e.target.value)}
                            placeholder="Cash received" style={{ ...inp, width: '100%', fontSize: 16, fontWeight: 700, textAlign: 'center' }} />
                          {cashTendered !== '' && (
                            shortBy > 0 ? (
                              <div style={{ marginTop: 6, textAlign: 'center', fontSize: 13, fontWeight: 700, color: '#b45309' }}>£{shortBy.toFixed(2)} short</div>
                            ) : (
                              <div style={{ marginTop: 6, textAlign: 'center', fontSize: 14, fontWeight: 800, color: '#059669' }}>Change due: £{(changeDue ?? 0).toFixed(2)}</div>
                            )
                          )}
                        </div>
                      )}

                      {error && <div style={{ fontSize: 12, color: '#ef4444', fontWeight: 700, marginBottom: 8 }}>⚠️ {error}</div>}

                      {paymentMethod === 'card_at_van' && terminalReady ? (
                        <button onClick={chargeViaTerminal} disabled={!cartLines.length || chargingCard || terminal.status !== 'connected'}
                          style={{ width: '100%', padding: '14px', borderRadius: 10, border: 'none', background: '#059669', color: '#fff', fontWeight: 800, fontSize: 15, cursor: 'pointer', opacity: (!cartLines.length || chargingCard || terminal.status !== 'connected') ? 0.5 : 1 }}>
                          {chargingCard ? '💳 Tap or insert card…' : `💳 Charge Card · £${cartTotal.toFixed(2)}`}
                        </button>
                      ) : (
                        <button onClick={completeSale} disabled={!cartLines.length || placing || (paymentMethod === 'cash_at_van' && shortBy > 0)}
                          style={{ width: '100%', padding: '14px', borderRadius: 10, border: 'none', background: '#059669', color: '#fff', fontWeight: 800, fontSize: 15, cursor: 'pointer', opacity: (!cartLines.length || placing || (paymentMethod === 'cash_at_van' && shortBy > 0)) ? 0.5 : 1 }}>
                          {placing ? 'Processing…' : `✅ Complete Sale · £${cartTotal.toFixed(2)}`}
                        </button>
                      )}

                      {vanId && (
                        <>
                          <a href={`/pos-display/${vanId}`} target="_blank" rel="noopener noreferrer"
                            style={{ display: 'block', textAlign: 'center', marginTop: 10, fontSize: 12, fontWeight: 700, color: '#6366f1', textDecoration: 'none' }}>
                            📺 Open Customer Display (mirrors the till)
                          </a>
                          <a href={`/order-status/${vanId}`} target="_blank" rel="noopener noreferrer"
                            style={{ display: 'block', textAlign: 'center', marginTop: 6, fontSize: 12, fontWeight: 700, color: '#6366f1', textDecoration: 'none' }}>
                            🔔 Open Order Status Board (Preparing / Ready)
                          </a>
                        </>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
        <nav className="bottom">
          {NAV.map(n => (
            <a key={n.href} href={n.href} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, textDecoration: 'none', color: n.active ? '#f97316' : '#9ca3af', fontSize: 10, fontWeight: 600, minWidth: 56, flexShrink: 0, padding: '2px 4px' }}>
              <span style={{ fontSize: 20 }}>{n.icon}</span>{n.label}
            </a>
          ))}
        </nav>
      </div>
    </>
  )
}
