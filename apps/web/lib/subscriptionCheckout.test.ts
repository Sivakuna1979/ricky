import { describe, it, expect } from 'vitest'
import { checkoutTrial, hasLiveStripeSubscription, subscriptionRowFromStripe } from '@/lib/subscriptionCheckout'
import { computeHasAccess } from '@/lib/subscriptionAccess'
import { FOODTAXI_TRIAL_DAYS } from '@/lib/subscriptionConfig'

const NOW = new Date('2026-12-04T12:00:00Z').getTime()
const HOUR = 3600000
const at = (ms: number) => new Date(NOW + ms).toISOString()
const signupTrial = (endsInMs: number) => ({ status: 'trialing', trial_ends_at: at(endsInMs), current_period_end: null, grandfathered: false, stripe_subscription_id: null })

describe('checkoutTrial — what free period Stripe gives when the card is added', () => {
  it('the trial length on offer is 14 days', () => {
    expect(FOODTAXI_TRIAL_DAYS).toBe(14)
  })

  it('adding a card mid-trial keeps the SAME end date (no restart, no second trial stacked on top)', () => {
    const endsIn10Days = 10 * 24 * HOUR
    expect(checkoutTrial(signupTrial(endsIn10Days), 14, NOW)).toEqual({ trial_end: Math.floor((NOW + endsIn10Days) / 1000) })
  })

  it('adding a card on day one does not hand out more than the 14 days', () => {
    const t = checkoutTrial(signupTrial(14 * 24 * HOUR), 14, NOW) as any
    expect(t.trial_end * 1000).toBeLessThanOrEqual(NOW + 14 * 24 * HOUR)
  })

  it('with under two days left, rounds up to whole days (Stripe cannot end a trial sooner than 48h to the minute)', () => {
    expect(checkoutTrial(signupTrial(47 * HOUR), 14, NOW)).toEqual({ trial_period_days: 2 })
    expect(checkoutTrial(signupTrial(30 * HOUR), 14, NOW)).toEqual({ trial_period_days: 2 })
    expect(checkoutTrial(signupTrial(24 * HOUR), 14, NOW)).toEqual({ trial_period_days: 1 })
    expect(checkoutTrial(signupTrial(1 * HOUR), 14, NOW)).toEqual({ trial_period_days: 1 })
  })

  it('never passes Stripe a trial_end closer than 48 hours', () => {
    for (let h = 1; h <= 24 * 15; h++) {
      const t = checkoutTrial(signupTrial(h * HOUR), 14, NOW) as any
      if (t?.trial_end) expect(t.trial_end * 1000 - NOW).toBeGreaterThanOrEqual(48 * HOUR)
    }
  })

  it('once the trial has ended there is no more free time — the first payment is taken at checkout', () => {
    expect(checkoutTrial(signupTrial(-1 * HOUR), 14, NOW)).toBeUndefined()
    expect(checkoutTrial(signupTrial(0), 14, NOW)).toBeUndefined()
    expect(checkoutTrial({ status: 'trialing', trial_ends_at: null, current_period_end: null, grandfathered: false, stripe_subscription_id: null }, 14, NOW)).toBeUndefined()
  })

  it('a customer who subscribed through Stripe before never gets a second trial', () => {
    const cancelled = { status: 'cancelled', trial_ends_at: at(5 * 24 * HOUR), current_period_end: null, grandfathered: false, stripe_subscription_id: 'sub_old' }
    expect(checkoutTrial(cancelled, 14, NOW)).toBeUndefined()
  })

  it('a business with no record, or a grandfathered one starting real billing, gets the full trial once', () => {
    expect(checkoutTrial(null, 14, NOW)).toEqual({ trial_period_days: 14 })
    const grandfathered = { status: 'trialing', trial_ends_at: null, current_period_end: null, grandfathered: true, stripe_subscription_id: null }
    expect(checkoutTrial(grandfathered, 14, NOW)).toEqual({ trial_period_days: 14 })
  })
})

describe('hasLiveStripeSubscription — when starting another checkout is refused', () => {
  it('a sign-up trial is NOT a live Stripe subscription, so the card can be added during it', () => {
    expect(hasLiveStripeSubscription(signupTrial(5 * 24 * HOUR))).toBe(false)
  })

  it('refuses only when Stripe is already billing or trialling the business', () => {
    expect(hasLiveStripeSubscription({ status: 'active', trial_ends_at: null, current_period_end: null, grandfathered: false, stripe_subscription_id: 'sub_1' })).toBe(true)
    expect(hasLiveStripeSubscription({ status: 'trialing', trial_ends_at: at(HOUR), current_period_end: null, grandfathered: false, stripe_subscription_id: 'sub_1' })).toBe(true)
    expect(hasLiveStripeSubscription({ status: 'cancelled', trial_ends_at: null, current_period_end: null, grandfathered: false, stripe_subscription_id: 'sub_1' })).toBe(false)
    expect(hasLiveStripeSubscription(null)).toBe(false)
  })
})

describe('subscriptionRowFromStripe — what a Stripe event writes to our record', () => {
  const stripeSub = { id: 'sub_9', status: 'trialing', customer: 'cus_1', trial_end: 1800000000, current_period_start: 1799000000, current_period_end: 1800000000 }

  it('records the Stripe subscription and its dates', () => {
    const row = subscriptionRowFromStripe(stripeSub, 'customer.subscription.created', NOW)
    expect(row.stripe_subscription_id).toBe('sub_9')
    expect(row.status).toBe('trialing')
    expect(row.trial_ends_at).toBe(new Date(1800000000 * 1000).toISOString())
    expect(row.cancelled_at).toBeNull()
  })

  it('a real Stripe subscription is what ends "grandfathered" free access — and it leaves the business with access', () => {
    const row = subscriptionRowFromStripe(stripeSub, 'customer.subscription.created', NOW)
    expect(row.grandfathered).toBe(false)
    expect(computeHasAccess(row as any, NOW)).toBe(true)
  })

  it('maps every Stripe status, and an unknown one never grants access', () => {
    const map: Record<string, string> = { trialing: 'trialing', active: 'active', past_due: 'past_due', canceled: 'cancelled', unpaid: 'unpaid', incomplete: 'past_due', incomplete_expired: 'cancelled', paused: 'past_due' }
    for (const [stripe, ours] of Object.entries(map)) {
      expect(subscriptionRowFromStripe({ ...stripeSub, status: stripe }, 'customer.subscription.updated', NOW).status).toBe(ours)
    }
    const odd = subscriptionRowFromStripe({ ...stripeSub, status: 'something_new' }, 'customer.subscription.updated', NOW)
    expect(odd.status).toBe('past_due')
    expect(computeHasAccess(odd as any, NOW)).toBe(false)
  })

  it('a cancelled subscription is stamped and loses access', () => {
    const row = subscriptionRowFromStripe({ ...stripeSub, status: 'canceled', trial_end: null }, 'customer.subscription.deleted', NOW)
    expect(row.cancelled_at).toBe(new Date(NOW).toISOString())
    expect(computeHasAccess(row as any, NOW)).toBe(false)
  })
})
