// @ts-nocheck
import { createClient } from '@supabase/supabase-js'

// Password-reset emails have to work when the link is opened in a different
// browser or device from the one that asked for it — phone mail apps do
// exactly that. The app's normal clients (@supabase/ssr) always use the PKCE
// flow, whose link only works where a verifier was saved at request time.
// A request sent without PKCE gets a link that carries the session itself,
// which /reset-password picks up from the URL fragment.
export function createRecoveryRequestClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://placeholder.supabase.co',
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'placeholder-key',
    { auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
  )
}
