import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { computeHasAccess, embeddedSubscription, isSignupTrial, signupTrialExpired, trialDaysRemaining, type SubscriptionState } from '@/lib/subscriptionAccess'

describe('embeddedSubscription', () => {
  const row: SubscriptionState = { status: 'active', trial_ends_at: null, current_period_end: null, grandfathered: false }

  it('reads a one-to-one embed returned as a single object (the shape that used to be read as "no subscription")', () => {
    expect(embeddedSubscription(row)).toEqual(row)
    expect(computeHasAccess(embeddedSubscription(row))).toBe(true)
  })

  it('reads a one-to-many embed returned as an array', () => {
    expect(embeddedSubscription([row])).toEqual(row)
  })

  it('treats an empty array, null and a missing embed as no subscription', () => {
    expect(embeddedSubscription([])).toBeNull()
    expect(embeddedSubscription(null)).toBeNull()
    expect(embeddedSubscription(undefined)).toBeNull()
    expect(computeHasAccess(embeddedSubscription(undefined))).toBe(false)
  })

  it('keeps a grandfathered row grandfathered whichever shape it arrives in', () => {
    const gf: SubscriptionState = { status: 'trialing', trial_ends_at: null, current_period_end: null, grandfathered: true }
    expect(computeHasAccess(embeddedSubscription(gf))).toBe(true)
    expect(computeHasAccess(embeddedSubscription([gf]))).toBe(true)
  })
})

describe('computeHasAccess', () => {
  it('denies access when there is no subscription row at all', () => {
    expect(computeHasAccess(null)).toBe(false)
  })

  const NOW = new Date('2026-12-04T12:00:00Z').getTime()
  const inDays = (n: number) => new Date(NOW + n * 86400000).toISOString()

  it('grants access to an active subscription', () => {
    const active: SubscriptionState = { status: 'active', trial_ends_at: null, current_period_end: null, grandfathered: false }
    expect(computeHasAccess(active, NOW)).toBe(true)
  })

  it('grants access during a sign-up trial (no card yet) that has not ended', () => {
    const sub: SubscriptionState = { status: 'trialing', trial_ends_at: inDays(13), current_period_end: null, grandfathered: false, stripe_subscription_id: null }
    expect(computeHasAccess(sub, NOW)).toBe(true)
    expect(isSignupTrial(sub)).toBe(true)
    expect(signupTrialExpired(sub, NOW)).toBe(false)
  })

  it('ENDS a sign-up trial on its end date — the free trial must not run for ever', () => {
    const ended: SubscriptionState = { status: 'trialing', trial_ends_at: inDays(-1), current_period_end: null, grandfathered: false, stripe_subscription_id: null }
    expect(computeHasAccess(ended, NOW)).toBe(false)
    expect(signupTrialExpired(ended, NOW)).toBe(true)
    const exactly: SubscriptionState = { ...ended!, trial_ends_at: new Date(NOW).toISOString() }
    expect(computeHasAccess(exactly, NOW)).toBe(false)
    const oneSecondLeft: SubscriptionState = { ...ended!, trial_ends_at: new Date(NOW + 1000).toISOString() }
    expect(computeHasAccess(oneSecondLeft, NOW)).toBe(true)
  })

  it('denies a "trialing" row with no end date and no Stripe subscription (an abandoned checkout must not be free access)', () => {
    const sub: SubscriptionState = { status: 'trialing', trial_ends_at: null, current_period_end: null, grandfathered: false, stripe_subscription_id: null }
    expect(computeHasAccess(sub, NOW)).toBe(false)
  })

  it('trusts Stripe for a trial with a card on file, even a moment after its end date (Stripe changes the status itself)', () => {
    const sub: SubscriptionState = { status: 'trialing', trial_ends_at: inDays(-0.01), current_period_end: null, grandfathered: false, stripe_subscription_id: 'sub_123' }
    expect(computeHasAccess(sub, NOW)).toBe(true)
    expect(isSignupTrial(sub)).toBe(false)
    expect(signupTrialExpired(sub, NOW)).toBe(false)
  })

  it('still ends by date when a caller did not load the Stripe id', () => {
    const live: SubscriptionState = { status: 'trialing', trial_ends_at: inDays(2), current_period_end: null, grandfathered: false }
    const over: SubscriptionState = { status: 'trialing', trial_ends_at: inDays(-2), current_period_end: null, grandfathered: false }
    expect(computeHasAccess(live, NOW)).toBe(true)
    expect(computeHasAccess(over, NOW)).toBe(false)
  })

  it('a grandfathered business is never treated as an expired trial', () => {
    const sub: SubscriptionState = { status: 'trialing', trial_ends_at: inDays(-100), current_period_end: null, grandfathered: true }
    expect(computeHasAccess(sub, NOW)).toBe(true)
    expect(signupTrialExpired(sub, NOW)).toBe(false)
  })

  it('denies access for every non-granting status', () => {
    const statuses = ['past_due', 'cancelled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused', null, '']
    for (const status of statuses) {
      const sub: SubscriptionState = { status, trial_ends_at: null, current_period_end: null, grandfathered: false }
      expect(computeHasAccess(sub), `status=${status} should deny access`).toBe(false)
    }
  })

  it('grandfathered always overrides status, including a cancelled subscription', () => {
    const sub: SubscriptionState = { status: 'cancelled', trial_ends_at: null, current_period_end: null, grandfathered: true }
    expect(computeHasAccess(sub)).toBe(true)
  })

  it('grandfathered:false with a denying status still denies', () => {
    const sub: SubscriptionState = { status: 'unpaid', trial_ends_at: null, current_period_end: null, grandfathered: false }
    expect(computeHasAccess(sub)).toBe(false)
  })
})

describe('trialDaysRemaining', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns 0 when there is no trial_ends_at', () => {
    expect(trialDaysRemaining(null)).toBe(0)
  })

  it('returns 0 for a trial that already ended', () => {
    expect(trialDaysRemaining('2026-06-10T00:00:00.000Z')).toBe(0)
  })

  it('never returns a negative number for a long-expired trial', () => {
    expect(trialDaysRemaining('2020-01-01T00:00:00.000Z')).toBe(0)
  })

  it('rounds up a partial day so "ends in a few hours" still reads as 1 day left, not 0', () => {
    // 6 hours from the fixed "now" above — rounds up to 1 full day remaining.
    expect(trialDaysRemaining('2026-06-15T18:00:00.000Z')).toBe(1)
  })

  it('counts a full 14-day trial correctly (the actual FOODTAXI_TRIAL_DAYS value)', () => {
    expect(trialDaysRemaining('2026-06-29T12:00:00.000Z')).toBe(14)
  })

  it('handles a far-future trial_ends_at without overflow', () => {
    expect(trialDaysRemaining('2030-01-01T00:00:00.000Z')).toBeGreaterThan(0)
  })
})
