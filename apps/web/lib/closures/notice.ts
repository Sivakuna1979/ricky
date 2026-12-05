// @ts-nocheck
// One closure notice, for its own public share page (/closed/<id>) and its
// share picture (/api/closure-image/<id>). Read on the server only: the
// closures table has no public read policy, and only the public wording
// (the reason only when the owner chose to show it) leaves this file.
import { createAdminClient } from '@/lib/supabase/server'
import { londonNow } from '@/lib/tracking/londonTime'
import { publicClosure } from './closures'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function loadNotice(id: string) {
  if (!UUID_RE.test(id ?? '')) return null
  try {
    const admin = await createAdminClient()
    const { data: c } = await admin.from('van_closures')
      .select('id, van_id, business_id, start_date, end_date, reason, reason_text, show_reason, announcement')
      .eq('id', id).maybeSingle()
    if (!c) return null
    const [{ data: business }, { data: van }] = await Promise.all([
      admin.from('businesses').select('name, slug, city, logo_url').eq('id', c.business_id).maybeSingle(),
      admin.from('vans').select('brand').eq('id', c.van_id).maybeSingle(),
    ])
    if (!business?.slug) return null
    const today = londonNow().date
    const pub = publicClosure(c, c.start_date < today && c.end_date >= today ? today : c.start_date, today)
    return {
      notice: { ...pub, title: c.start_date === c.end_date ? pub.title : pub.rangeTitle },
      ended: c.end_date < today,
      business: { name: business.name, slug: business.slug, city: business.city },
      hasLogo: !!(van?.brand?.logo || business.logo_url),
      logo: van?.brand?.logo || business.logo_url || null,
    }
  } catch {
    return null
  }
}

/** Notice text without emoji, for places that can't draw them (the share picture). */
export const plainText = (s: string) => String(s ?? '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu, '').replace(/\s{2,}/g, ' ').trim()
