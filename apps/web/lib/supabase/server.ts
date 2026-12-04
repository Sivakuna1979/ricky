// @ts-nocheck
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://placeholder.supabase.co'
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder-key'
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ANON_KEY

// Database reads must never be served from Next's fetch cache. Next 14 caches
// GET fetches made in a route handler by default — even with
// `dynamic = 'force-dynamic'` — unless cookies()/headers() were read first.
// The admin client below never reads cookies, so its queries were being
// cached for a year: the live-tracking feed kept answering "no position"
// after one had arrived. A database client should always ask the database.
const noStoreFetch: typeof fetch = (input, init) => fetch(input, { ...init, cache: 'no-store' })

export async function createClient() {
  const cookieStore = await cookies()

  return createServerClient(SUPABASE_URL, ANON_KEY, {
    global: { fetch: noStoreFetch },
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        } catch {
          // Server component — cookies can't be set
        }
      },
    },
  })
}

export async function createAdminClient() {
  return createServerClient(SUPABASE_URL, SERVICE_KEY, {
    global: { fetch: noStoreFetch },
    cookies: { getAll: () => [], setAll: () => {} },
    auth: { persistSession: false },
  })
}
