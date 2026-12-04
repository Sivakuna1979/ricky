# FoodTaxi (thefoodtaxi.com) — rules for every Claude session

## Branch and deploy — read this first
- **Work on `main` only.** Pull `main` before you start, commit to `main`, and push to `main`.
  Don't leave FoodTaxi work on `claude/*` session branches: work stranded there is
  how fixes "vanished" and old bugs came back.
- The live site is the Vercel project `food-taxi` (team "food-taxi-s-projects").
  The intended production branch is `main`.
- **Publishing is automatic:** Vercel's `food-taxi` project deploys production from the
  branch `claude/wizardly-heisenberg-melz1` (that setting is dashboard-only). The GitHub
  Action `.github/workflows/sync-production-branch.yml` merges `main` into that branch on
  every push, so pushing to `main` publishes thefoodtaxi.com. Never commit to that
  branch directly, and don't point `www.thefoodtaxi.com` at builds by hand.
  If the Action fails (a merge conflict), fix it rather than going back to manual aliasing.
- After pushing, check the deploy is READY in Vercel, then test the real page
  (Vercel MCP `web_fetch_vercel_url` works on protected preview URLs).

## Layout
- `apps/web` — the FoodTaxi Next.js 14 app (App Router). This is the product.
- `supabase/migrations` — the database schema, the single source of truth for columns.
- `apps/agent`, `apps/youtube` and the other apps are separate products. Don't touch them for FoodTaxi work.
- `docs/STATUS.md` — running log of what was done and what's pending. Read it at
  the start; add to it at the end.

## Database gotchas
- Most files have `// @ts-nocheck`, so nothing catches a wrong column name.
  **Before querying a column, grep `supabase/migrations` to confirm it exists.**
  A wrong column in a PostgREST `select=` makes the whole query fail silently (`null`).
- `businesses` has `address_line1`, `city`, `postcode`, `location` (geography),
  `logo_url`. It has **no** `address`, `latitude` or `longitude`.
- Van branding is `vans.brand` (JSONB). `brand.logo` is a base64 data URL; use
  `/api/van-logo/<business slug>` wherever a real image URL is needed (og:image, emails).
- Public van pages are `/van/<business slug>` (the business slug, not the van's slug).

## Working style
- The owner tests on an iPhone. Check phone layouts (390px wide) for every UI change.
- Explain results in plain English; the owner isn't a developer.
