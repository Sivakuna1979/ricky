// @ts-nocheck
// Centralised FoodTaxi Business subscription access check (Phase B5) — the
// single place that knows which subscription states grant access, mirroring
// how lib/isSuperAdmin.ts centralised admin authorization in Phase A.
//
// Edge-safe: only uses the passed-in Supabase client, no Node-only APIs, so
// it can run in both middleware.ts and ordinary server routes/pages.
//
// There is only one plan today, so this is a boolean gate rather than a
// tier system — but callers pass a business id, not a plan, so a future
// plan/feature system can be layered in here without touching call sites.

export type SubscriptionState = {
  status: string | null
  trial_ends_at: string | null
  current_period_end: string | null
  grandfathered: boolean
  // Present once the business has put a card in through Stripe.
  stripe_subscription_id?: string | null
} | null

const SUBSCRIPTION_FIELDS = 'status, trial_ends_at, current_period_end, grandfathered, stripe_subscription_id'

export async function getSubscriptionState(supabase: any, businessId: string): Promise<SubscriptionState> {
  if (!businessId) return null
  const { data } = await supabase
    .from('subscriptions')
    .select(SUBSCRIPTION_FIELDS)
    .eq('business_id', businessId)
    .maybeSingle()
  return data ?? null
}

// A `subscriptions(...)` embed on a businesses query comes back as an array
// while the relation is one-to-many, but as a single object once
// subscriptions.business_id is unique (one-to-one). Reading `[0]` of that
// object yields undefined — i.e. "no subscription" for a business that has
// one — so every reader of the embed goes through here.
export function embeddedSubscription(raw: any): SubscriptionState {
  if (Array.isArray(raw)) return raw[0] ?? null
  return raw ?? null
}

// A sign-up trial: the free trial every new business gets without giving a
// card. Stripe knows nothing about it, so nothing ever changes its status —
// only its end date can end it.
export function isSignupTrial(sub: SubscriptionState): boolean {
  return !!sub && !sub.grandfathered && sub.status === 'trialing' && !sub.stripe_subscription_id
}

export function signupTrialExpired(sub: SubscriptionState, now: number = Date.now()): boolean {
  if (!isSignupTrial(sub)) return false
  if (!sub!.trial_ends_at) return true
  return new Date(sub!.trial_ends_at).getTime() <= now
}

// Who may use the business dashboard:
//  - a grandfathered business, always;
//  - a business Stripe reports as active;
//  - a trial run by Stripe (card on file) — Stripe ends it by changing the status;
//  - a sign-up trial, until its end date. This date check is what makes the
//    free trial actually end: before it, a 'trialing' row granted access for
//    ever and no new customer was ever asked to pay.
export function computeHasAccess(sub: SubscriptionState, now: number = Date.now()): boolean {
  if (!sub) return false
  if (sub.grandfathered) return true
  if (sub.status === 'active') return true
  if (sub.status === 'trialing') return !signupTrialExpired(sub, now)
  return false
}

export async function hasActiveFoodTaxiAccess(supabase: any, businessId: string): Promise<boolean> {
  const sub = await getSubscriptionState(supabase, businessId)
  return computeHasAccess(sub)
}

export function trialDaysRemaining(trialEndsAt: string | null): number {
  if (!trialEndsAt) return 0
  const ms = new Date(trialEndsAt).getTime() - Date.now()
  return Math.max(0, Math.ceil(ms / 86400000))
}
