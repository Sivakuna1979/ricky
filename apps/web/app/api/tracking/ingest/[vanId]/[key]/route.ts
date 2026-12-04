// @ts-nocheck
// The private address a van's background tracking app sends positions to:
//   https://www.thefoodtaxi.com/api/tracking/ingest/<van id>/<key>
//
// The driver's browser can only send GPS while the page is open and the
// screen is on. A tracking app (Traccar Client, OwnTracks) keeps sending with
// the phone locked. The key in the address is the credential — it is derived
// from a server-only secret (lib/tracking/token.ts), shown only to the van's
// owner in the dashboard, and never appears in any public page.
import { NextRequest, NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { trackingKeyValid } from '@/lib/tracking/token'
import { parseFix } from '@/lib/tracking/ingestFormat'
import { recordPosition } from '@/lib/tracking/record'

export const dynamic = 'force-dynamic'

async function handle(req: NextRequest, params: { vanId: string; key: string }) {
  // Same answer for a wrong key and an unknown van: nothing to probe.
  if (!/^[0-9a-f-]{36}$/i.test(params.vanId) || !trackingKeyValid(params.vanId, params.key)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  let body: any = null
  if (req.method === 'POST') {
    const text = await req.text().catch(() => '')
    if (text.length > 20000) return NextResponse.json({ error: 'Too large' }, { status: 413 })
    try { body = text ? JSON.parse(text) : null } catch {
      body = Object.fromEntries(new URLSearchParams(text))   // form-encoded
    }
  }
  const query = Object.fromEntries(req.nextUrl.searchParams)
  const parsed = parseFix(query, body)
  // Tracking apps retry anything that isn't a success, so a message we choose
  // to ignore still gets a 200 — with the reason, for anyone setting it up.
  if (!parsed.ok) return NextResponse.json(req.method === 'POST' && body?._type ? [] : { ok: true, stored: false, reason: parsed.reason })

  const admin = await createAdminClient()
  const result = await recordPosition(admin, params.vanId, parsed.fix)
  if (!result.ok) return NextResponse.json({ error: result.reason }, { status: result.status ?? 500 })
  // OwnTracks expects a JSON array back.
  return NextResponse.json(body?._type ? [] : { ok: true, stored: result.stored, reason: result.reason ?? null })
}

export async function POST(req: NextRequest, { params }: { params: { vanId: string; key: string } }) { return handle(req, params) }
export async function GET(req: NextRequest, { params }: { params: { vanId: string; key: string } }) { return handle(req, params) }
