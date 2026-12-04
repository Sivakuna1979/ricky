// Pure decisions for starting and recording a FoodTaxi Business subscription
// through Stripe. Kept free of Stripe and database calls so every rule that
// decides when a customer is charged can be tested directly.
import type { SubscriptionState } from '@/lib/subscriptionAccess'

const HOUR = 60 * 60 * 1000
// Stripe Checkout refuses a trial_end less than 48 hours away.
const STRIPE_MIN_TRIAL_END_MS = 48 * HOUR + 10 * 60 * 1000

type ExistingSub = (NonNullable<SubscriptionState> & { stripe_subscription_id?: string | null }) | null

// True when Stripe is already billing (or trialling) this business — the only
// case where starting another checkout must be refused. A sign-up trial has no
// Stripe subscription, so a business on one can add its card at any time.
export function hasLiveStripeSubscription(sub: ExistingSub): boolean {
  return !!sub?.stripe_subscription_id && (sub.status === 'active' || sub.status === 'trialing')
}

// What free period, if any, Stripe should give when the card is added.
// Returns the fragment for Checkout's subscription_data, or undefined for
// "no trial — the first payment is taken today".
export function checkoutTrial(sub: ExistingSub, trialDays: number, now: number = Date.now()):
  { trial_end: number } | { trial_period_days: number } | undefined {
  // Subscribed through Stripe before (cancelled, coming back): no second trial.
  if (sub?.stripe_subscription_id) return undefined
  // No record at all, or a grandfathered business choosing to start billing:
  // they have never had a trial, so they get the full one.
  if (!sub || sub.grandfathered) return { trial_period_days: trialDays }

  // On a sign-up trial: adding a card must neither restart it nor stack a
  // second one. Stripe carries on to the same end date.
  const end = sub.trial_ends_at ? new Date(sub.trial_ends_at).getTime() : 0
  const remaining = end - now
  if (remaining <= 0) return undefined
  if (remaining >= STRIPE_MIN_TRIAL_END_MS) return { trial_end: Math.floor(end / 1000) }
  // Under two days left: Stripe can't end a trial that soon to the minute, so
  // round up to whole days — in the customer's favour, never against them.
  return { trial_period_days: remaining <= 24 * HOUR ? 1 : 2 }
}

const STRIPE_STATUS: Record<string, string> = {
  trialing: 'trialing',
  active: 'active',
  past_due: 'past_due',
  canceled: 'cancelled',
  unpaid: 'unpaid',
  incomplete: 'past_due',
  incomplete_expired: 'cancelled',
  paused: 'past_due',
}

const iso = (seconds?: number | null) => (seconds ? new Date(seconds * 1000).toISOString() : null)

// The subscriptions-row update for a Stripe subscription event. From the
// moment Stripe has a real subscription for the business, Stripe's status
// governs access — so this is where a grandfathered business stops being
// grandfathered (not when it merely opens the payment page, which used to
// strip its free access even if the owner backed out).
export function subscriptionRowFromStripe(sub: any, eventType: string, now: number = Date.now()) {
  return {
    stripe_subscription_id: sub.id,
    status: STRIPE_STATUS[sub.status as string] ?? 'past_due',
    trial_ends_at: iso(sub.trial_end),
    current_period_start: iso(sub.current_period_start),
    current_period_end: iso(sub.current_period_end),
    cancelled_at: eventType === 'customer.subscription.deleted' ? new Date(now).toISOString() : null,
    grandfathered: false,
  }
}
