import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { FOODTAXI_MONTHLY_PRICE_GBP, FOODTAXI_MONTHLY_PRICE_LABEL, FOODTAXI_PLAN_FEATURES, FOODTAXI_TRIAL_DAYS } from '@/lib/subscriptionConfig'

describe('the advertised plan price', () => {
  it('is written from the price that is actually charged', () => {
    expect(FOODTAXI_MONTHLY_PRICE_LABEL).toBe(`£${FOODTAXI_MONTHLY_PRICE_GBP.toFixed(2)}`)
    expect(FOODTAXI_MONTHLY_PRICE_LABEL).toBe('£19.99')
  })

  it('has a feature list and a trial length to show', () => {
    expect(FOODTAXI_PLAN_FEATURES.length).toBeGreaterThan(0)
    expect(FOODTAXI_TRIAL_DAYS).toBeGreaterThan(0)
  })

  // The homepage once advertised a hand-typed "£29/month" and "14-day trial"
  // while customers got £19.99 and 3 days. Pages that show the plan must
  // take both from the config, never type them in.
  it.each([
    'app/(public)/page.tsx',
    'app/admin/plans/page.tsx',
  ])('%s does not hard-code a subscription price or trial length', (file) => {
    const src = readFileSync(join(process.cwd(), file), 'utf8')
    expect(src).toContain("@/lib/subscriptionConfig")
    expect(src).not.toMatch(/price:\s*['"]?£?\d/)
    expect(src).not.toMatch(/\d+-day free trial/)
  })
})
