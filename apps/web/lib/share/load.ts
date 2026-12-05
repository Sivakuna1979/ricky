// @ts-nocheck
// Share links: one page + one preview picture for each thing a van owner
// posts on Facebook / WhatsApp. /s/<kind>/<id> and /api/share-image/<kind>/<id>.
//
//   deal  <menu_deals.id>     "DEAL £1.00 · Sauce deal"
//   dish  <menu_items.id>     "£12.50 · Cod & Chips"
//   stop  <van_schedule.id>   "EVERY SATURDAY 16:30–16:50 · The Harrows"
//   today <business slug>     today's stops (or the closure, if closed today)
//   menu  <business slug>     the full menu
//
// Read on the server with the admin client; only public fields leave here.
import { createAdminClient } from '@/lib/supabase/server'
import { londonNow, DAY_NAMES } from '@/lib/tracking/londonTime'
import { loadClosures } from '@/lib/closures/store'
import { closureOn, publicClosure, longDate } from '@/lib/closures/closures'

export const SHARE_KINDS = ['deal', 'dish', 'stop', 'today', 'menu'] as const
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SLUG_RE = /^[a-z0-9-]{1,120}$/
const money = (n: any) => `£${Number(n ?? 0).toFixed(2)}`
const hm = (t: string) => String(t ?? '').slice(0, 5)

export type ShareCard = {
  kind: string
  badge: string          // small coloured label: DEAL, ON THE MENU, …
  headline: string       // the big line on the picture
  title: string          // name of the thing
  message: string        // a sentence or two
  lines?: string[]       // short list (today's stops, menu sections)
  image?: string | null  // dish photo, when there is one
  cta: { label: string; href: string }
  business: { name: string; slug: string; city?: string | null }
  logo: string | null
  hasLogo: boolean
}

/** Notice text without emoji, for the share picture (its font can't draw them). */
export const plainText = (s: string) => String(s ?? '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, '').replace(/\s{2,}/g, ' ').trim()

async function businessForVan(admin: any, vanId: string) {
  const { data: van } = await admin.from('vans').select('id, business_id, brand').eq('id', vanId).maybeSingle()
  if (!van) return null
  const { data: b } = await admin.from('businesses').select('id, name, slug, city, logo_url').eq('id', van.business_id).maybeSingle()
  if (!b?.slug) return null
  return { b, van, vans: [van] }
}

async function businessBySlug(admin: any, slug: string) {
  const { data: b } = await admin.from('businesses').select('id, name, slug, city, logo_url').eq('slug', slug).maybeSingle()
  if (!b) return null
  const { data: vans } = await admin.from('vans').select('id, business_id, brand, created_at').eq('business_id', b.id).order('created_at')
  if (!vans?.length) return null
  return { b, van: vans[0], vans }
}

function base(ctx: any) {
  const logo = ctx.vans.find((v: any) => v?.brand?.logo)?.brand?.logo || ctx.b.logo_url || null
  return { business: { name: ctx.b.name, slug: ctx.b.slug, city: ctx.b.city }, logo, hasLogo: !!logo }
}

export async function loadShare(kind: string, id: string): Promise<ShareCard | null> {
  if (!SHARE_KINDS.includes(kind as any)) return null
  const bySlug = kind === 'today' || kind === 'menu'
  if (bySlug ? !SLUG_RE.test(id ?? '') : !UUID_RE.test(id ?? '')) return null
  try {
    const admin = await createAdminClient()
    const vanPage = (slug: string, extra = '') => `/van/${encodeURIComponent(slug)}${extra}`

    if (kind === 'deal') {
      const { data: d } = await admin.from('menu_deals').select('id, van_id, name, quantity, deal_price, active').eq('id', id).maybeSingle()
      if (!d) return null
      const ctx = await businessForVan(admin, d.van_id); if (!ctx) return null
      const { data: links } = await admin.from('menu_deal_items').select('menu_items(name)').eq('deal_id', d.id)
      const names = (links ?? []).map((l: any) => l.menu_items?.name).filter(Boolean).map((n: string) => String(n).trim())
      const message = !d.active
        ? 'This deal has finished — see the menu for what’s on now.'
        : names.length ? `Any ${d.quantity} of: ${names.join(', ')} — just ${money(d.deal_price)}.` : `${d.quantity} for ${money(d.deal_price)}.`
      return { kind, badge: 'DEAL', headline: `${money(d.deal_price)}`, title: String(d.name).trim(), message, cta: { label: '🛒 Order now', href: vanPage(ctx.b.slug) }, ...base(ctx) }
    }

    if (kind === 'dish') {
      const { data: m } = await admin.from('menu_items').select('id, van_id, name, description, price, image_url').eq('id', id).maybeSingle()
      if (!m?.van_id) return null
      const ctx = await businessForVan(admin, m.van_id); if (!ctx) return null
      return { kind, badge: 'ON THE MENU', headline: money(m.price), title: m.name, message: m.description || `Order ${m.name} from ${ctx.b.name} on FoodTaxi.`, image: m.image_url || null, cta: { label: '🛒 Order now', href: vanPage(ctx.b.slug) }, ...base(ctx) }
    }

    if (kind === 'stop') {
      const { data: s } = await admin.from('van_schedule').select('id, van_id, day_of_week, location_name, arrival_time, departure_time').eq('id', id).maybeSingle()
      if (!s) return null
      const ctx = await businessForVan(admin, s.van_id); if (!ctx) return null
      const day = DAY_NAMES[s.day_of_week] ?? ''
      return {
        kind, badge: `EVERY ${day.toUpperCase()}`, headline: `${hm(s.arrival_time)}–${hm(s.departure_time)}`, title: s.location_name,
        message: `Find ${ctx.b.name} at ${s.location_name} every ${day} from ${hm(s.arrival_time)} to ${hm(s.departure_time)}. Order ahead on FoodTaxi and collect at the van.`,
        cta: { label: '🛒 Order for this stop', href: vanPage(ctx.b.slug, `?stop=${s.id}`) }, ...base(ctx),
      }
    }

    const ctx = await businessBySlug(admin, id); if (!ctx) return null

    if (kind === 'today') {
      const london = londonNow()
      const vanIds = ctx.vans.map((v: any) => v.id)
      const { data: stops } = await admin.from('van_schedule').select('location_name, arrival_time, departure_time, van_id, sort_order')
        .in('van_id', vanIds).eq('day_of_week', london.dow).order('arrival_time')
      const closures = await loadClosures(admin, ctx.van.id)
      const closed = closureOn(closures, london.date)
      const when = longDate(london.date)
      if (closed) {
        const pub = publicClosure(closed, london.date, london.date)
        return { kind, badge: 'TODAY', headline: 'CLOSED TODAY', title: when, message: pub.message, cta: { label: '🍽 See our menu & next stops', href: vanPage(ctx.b.slug) }, ...base(ctx) }
      }
      const lines = (stops ?? []).map((s: any) => `${hm(s.arrival_time)}  ${s.location_name}`)
      return {
        kind, badge: 'TODAY', headline: lines.length ? `${lines.length} stop${lines.length === 1 ? '' : 's'} today` : 'Not out today', title: when,
        message: lines.length ? 'Order ahead on FoodTaxi and collect at your stop.' : 'See the van page for our next stops.',
        lines, cta: { label: '📍 See today’s route & order', href: vanPage(ctx.b.slug, '#track') }, ...base(ctx),
      }
    }

    if (kind === 'menu') {
      const vanIds = ctx.vans.map((v: any) => v.id)
      const { data: items } = await admin.from('menu_items').select('category, available, is_available').in('van_id', vanIds)
      const live = (items ?? []).filter((i: any) => i.available !== false && i.is_available !== false)
      const cats = [...new Set(live.map((i: any) => i.category).filter(Boolean))]
      return {
        kind, badge: 'OUR MENU', headline: 'Order online', title: ctx.b.name,
        message: `${live.length} items${cats.length ? ` — ${cats.slice(0, 5).join(', ')}${cats.length > 5 ? ' and more' : ''}` : ''}. Order ahead on FoodTaxi.`,
        cta: { label: '🛒 See the menu & order', href: vanPage(ctx.b.slug) }, ...base(ctx),
      }
    }
    return null
  } catch {
    return null
  }
}
