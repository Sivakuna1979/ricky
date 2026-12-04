// @ts-nocheck
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

// Shared by /qr/<code> (the address printed inside every QR code) and the older
// /api/qr/<code>. Sends the scan to the BUSINESS page (/van/<business slug>),
// which is what the public van page looks up.
//
// Works on a database without the `qr_codes.context` columns too (migration
// 20240057 not applied): it retries without them and falls back to the van page.
export async function handleQrScan(req: NextRequest, code: string) {
  const origin = req.nextUrl.origin
  const supabase = await createClient()

  let { data: qr, error } = await supabase
    .from('qr_codes')
    .select('url, van_id, context, context_id, vans(slug, businesses(slug))')
    .eq('code', code)
    .maybeSingle()
  if (error) {
    ;({ data: qr } = await supabase
      .from('qr_codes')
      .select('url, van_id, vans(slug, businesses(slug))')
      .eq('code', code)
      .maybeSingle())
  }

  if (!qr) return NextResponse.redirect(new URL('/', origin))

  // Count the scan without delaying the redirect.
  supabase.rpc('increment_qr_scan', { code_value: code }).then(() => {}, () => {})

  const bizSlug = (qr.vans as any)?.businesses?.slug
  if (!bizSlug) return NextResponse.redirect(new URL('/', origin))

  // The stored context decides the destination; the destination page
  // re-validates everything itself (e.g. a stop against the live schedule).
  let path = `/van/${encodeURIComponent(bizSlug)}`
  if (qr.context === 'board') path += '/board'
  else if (qr.context === 'stop' && qr.context_id) path += `?stop=${encodeURIComponent(qr.context_id)}`
  return NextResponse.redirect(new URL(path, origin))
}
