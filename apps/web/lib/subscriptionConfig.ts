// @ts-nocheck
// Single source of truth for FoodTaxi's one business subscription. There is
// intentionally only one plan — see docs/FOODTAXI-TECHNICAL-BASELINE.md §5.
export const FOODTAXI_PLAN_NAME = 'FoodTaxi Business'
export const FOODTAXI_MONTHLY_PRICE_GBP = 19.99
export const FOODTAXI_TRIAL_DAYS = 14

// What the plan includes and how its price is written, wherever it is shown
// (homepage, dashboard, admin). Shown prices must come from here: the homepage
// once advertised a hand-typed £29/month while customers were charged £19.99.
// The plan is one van per account (owner, 5 Dec 2026) — so no "Unlimited Vans" here.
export const FOODTAXI_PLAN_FEATURES = ['QR Menu', 'GPS Tracking', 'Online Orders', 'WhatsApp Ordering', 'POS & Kitchen Display']
export const FOODTAXI_MONTHLY_PRICE_LABEL = `£${FOODTAXI_MONTHLY_PRICE_GBP.toFixed(2)}`

// The actual Stripe Price object billed. Never hard-code a price id — this
// must be created once in the Stripe Dashboard (or via the Stripe CLI) as a
// recurring £19.99/month GBP price and its id set here.
export const STRIPE_FOODTAXI_MONTHLY_PRICE_ID = process.env.STRIPE_FOODTAXI_MONTHLY_PRICE_ID ?? ''
