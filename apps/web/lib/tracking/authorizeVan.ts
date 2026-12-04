// @ts-nocheck
// "May this signed-in person act for this van?" — the same rule the database
// itself applies (my_van_ids(): vans of businesses I own + vans I am active
// staff on), plus platform admins. Returns the caller's users.id on success.
import { createClient } from '@/lib/supabase/server'
import { isSuperAdmin } from '@/lib/isSuperAdmin'

export async function authorizeVan(vanId: string): Promise<{ ok: true; userId: string | null } | { ok: false; status: number; error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, status: 401, error: 'Please sign in.' }
  const { data: userRow } = await supabase.from('users').select('id').eq('auth_id', user.id).maybeSingle()
  if (await isSuperAdmin(supabase, user)) return { ok: true, userId: userRow?.id ?? null }
  const { data: myVans, error } = await supabase.rpc('my_van_ids')
  const ids = (myVans ?? []).map((v: any) => (typeof v === 'string' ? v : v.my_van_ids ?? v.id))
  if (!error && ids.includes(vanId)) return { ok: true, userId: userRow?.id ?? null }
  if (userRow?.id) {
    const { data: van } = await supabase.from('vans').select('id, businesses!inner(owner_id)').eq('id', vanId).maybeSingle()
    if (van && (van as any).businesses?.owner_id === userRow.id) return { ok: true, userId: userRow.id }
  }
  return { ok: false, status: 403, error: 'You do not have permission for this van.' }
}
