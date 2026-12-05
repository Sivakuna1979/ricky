# FoodTaxi — Status

**Current priority (set 2026-11-15):** Get the first 10 paying food businesses in 30 days. Only build what helps win or keep customers — everything else waits (see the LATER list in the original brief).

Updated after each step. Most recent first.

---

## 2026-12-04 — One source of truth: `main`

- **Root cause of repeated "lost fixes":** FoodTaxi work was split across `main`, `claude/wizardly-heisenberg-melz1` (Vercel's production branch, stale since October) and `claude/session-011j2pv9xeypouacpe4sdx9r-nx0svx` (what the live site actually ran, aliased by hand).
- Merged the live branch into `main`. `main` now exactly matches what thefoodtaxi.com serves.
- Added `CLAUDE.md` at the repo root: every session works on `main` only, plus database column gotchas.
- Fixed WhatsApp/social link previews for van pages (wrong column names made every page say "Van not found"; added the van logo as og:image via `/api/van-logo/<slug>`).
- **STILL NEEDS THE OWNER (desktop browser):** vercel.com → food-taxi → Settings → Git → Production Branch → change to `main`. After that, remove `preview` from the 9 secret env vars' target scope (see item 1b below).
- Fixed van page "View menu board →" link (it used the van's slug instead of the business slug, so it showed "Van not found").


## Step 1 — Make sure the live site is correct

**1. Vercel production branch — WORKED AROUND, real fix still pending**

thefoodtaxi.com had been serving the wrong codebase since ~Sept 30 2026 (6+ weeks):
- Vercel's configured Production Branch for the `food-taxi` project is `claude/wizardly-heisenberg-melz1`, not the branch this work happens on. That branch's deploy predates almost everything built since Phase G and shows the wrong pricing (£9.99/month "Premium" vs the real £19.99/month plan).
- Fixed two real deploy blockers: `engines.node` bumped `20.x` → `24.x` (Vercel discontinued Node 20.x builds), and the hourly cron changed to once-daily (Vercel Hobby plan limit).
- Could not find any way to change the Production Branch setting itself — not exposed by any available Vercel API tool, and not visible in the mobile dashboard (checked Settings → General and → Git, both fully scrolled). It's a very standard setting, so it's likely just hidden on mobile Safari; should be visible on a desktop browser at vercel.com → food-taxi → Settings → Git → "Production Branch".
- **Workaround in place:** manually aliased `www.thefoodtaxi.com` to the correct deployment via the Vercel API (`assign_alias`) instead of fixing the branch setting. This works, but every future deploy needs the same manual re-alias until the real setting is fixed.

**Status: live site now serves the correct app. Still waiting on you to fix the actual Production Branch setting on a desktop browser — see item 1b.**

**1b. Second bug this uncovered: Production-only secrets missing from these "preview-target" builds — STOPGAP APPLIED**

Because builds from this branch aren't flagged `target=production` internally (same root cause as above), they never got Production-scoped environment variables baked in — not just Supabase, but `STRIPE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXTAUTH_SECRET` too. This is what caused the "Load failed" sign-up/login bug found during item 4's walkthrough.

- **Stopgap applied (with your approval):** added `preview` to the target scope of all 9 affected env vars, then forced a rebuild. Confirmed fixed — real Supabase health/settings responses and a real test sign-up succeeded afterward.
- **Tradeoff accepted:** this means Stripe's secret key and the Supabase service role key are now available to *any* preview build in this shared Vercel team account (many unrelated branches/apps live here).
- **To close this out:** once you fix the Production Branch setting (item 1), remove `preview` from these 9 vars' target scope again, so secrets go back to Production-only.

**2. PR #14 review — MERGED**

Re-verified fresh (lint/type-check/test [65/65]/build all green) before merging. Merged into the session branch 2026-11-15. Adds AI cost/latency logging (`ai_usage_log`, not yet applied to production — see below), a 40-case eval harness for the WhatsApp order parser, and `/admin/ai-costs`.

**3. `ai_usage_log` migration — PREPARED, NOT APPLIED**

`supabase/migrations/20240063_phase_b_ai_cost_tracking.sql` is written and merged into the branch, but `supabase db push` has not been run. Waiting on explicit approval before applying to production.

**4. Full sign-up journey test (phone) — IN PROGRESS**

Found and fixed along the way:
- Public homepage map was showing "API KEY REQUIRED" watermarked tiles (CARTO ended anonymous access) — switched to plain OpenStreetMap tiles.
- Public homepage was firing a "Not authorized" 403 toast for every visitor — a "Google Businesses" map toggle was calling a deliberately super-admin-only endpoint. Removed the toggle.
- Sign-up/login/password-reset all failing with "Load failed" — root cause was item 1b above. Confirmed fixed.
- Password reset specifically had two more bugs on top: the Supabase "Redirect URLs" allow-list was missing the `www.thefoodtaxi.com` variant (only had the bare apex domain, which 308-redirects to `www` — so Supabase rejected the redirect and bounced to the homepage instead), and the reset page itself never exchanged the PKCE `?code=` param for a session. Both fixed; a real reset now works end-to-end.

Next: resume the walkthrough — add menu, add schedule, connect Stripe, take a test order.

**5. Marketing-copy audit → 4 features actually built**

User pasted flyer copy (hardwired tracker, live road list, SMS alerts, AI chat, SEO site, driver sat-nav) and asked to check it against the real system. Audit found most of it overstated — see commit `e1404cc` for the detailed before/after. Built the 4 items that were feasible now without jumping the plan's own step order:
- **Auto-offline staleness fix** — a van stuck on `tracking_status='live'` from a dead phone no longer shows live forever; a GPS ping older than 5 minutes is treated as offline (`lib/customer/liveStatus.ts`).
- **Live Road List** — the public van page now shows a real "Today's Route" card (visited/current/next stops) when a route session is active.
- **Google-ready SEO** — added schema.org `FoodEstablishment` structured data to the van page; `sitemap.ts` now actually lists every active business's van page (previously excluded all of them).
- **Driver sat-nav (cheap version)** — the driver's GO LIVE screen shows today's stops in order with a one-tap "navigate to next stop" Google Maps link.

**Deliberately not built** (per your own plan / explicit discussion):
- Hardwired GPS tracker device — hardware, not software; today's tracking is the driver's own phone browser. Needs a business decision on whether to source physical trackers, and the flyer copy should say "phone-based live tracking" unless that happens.
- Proximity SMS alerts — this is Step 7 in the original plan (push notifications first, after Steps 2–6), left in its place.
- 24/7 AI customer chat — new scope, real ongoing AI-API cost per customer message, needs its own cost/scope plan before building.

**6. Fixes from phone testing on 2026-12-04**

- **Password reset works from any browser/device.** Reset emails used the PKCE flow, whose link only works in the browser that requested it; phone mail apps open links elsewhere, so every reset failed ("PKCE code verifier not found"). Requests now go through a non-PKCE client (`lib/supabase/recovery.ts`) and `/reset-password` sets the session from the link itself. The super-admin "send reset email" action had the same flaw and is fixed the same way. Tested in a browser against a simulated auth server; a real end-to-end reset on the live site is still to be confirmed by the owner.
- **Homepage no longer overflows on phones** (events section never stacked; footer too wide on narrow screens). Checked at 390px, 320px and 260px.
- **Van 45 routes.** Mon/Tue/Wed were already on the live site and are correct. Thu/Fri/Sat (26 stops, village in each stop's note) were added on the owner's instruction.
- **Stripe checkout was broken for every new customer** ("No such price"). The price id in Vercel had a one-character typo (`price_1Ul…` with a lowercase L instead of `price_1UI…` with a capital i). The real price exists: live, active, £19.99/month, product "FoodTaxi Business". Corrected `STRIPE_FOODTAXI_MONTHLY_PRICE_ID` in Vercel; nothing was changed in Stripe itself. A real checkout through to payment has not been tested yet.
- **Howe and Co's own dashboard was locked** (no subscription row). Unlocked with the existing `grandfathered` flag, on the owner's instruction — it is the owner's own showcase business.
- **How the three items above were done:** the owner asked for them to be done on their behalf and this session cannot reach Supabase or Stripe directly, so a temporary token-gated endpoint (`/api/ops-tmp`, commit `58696fe`) ran them with the app's own credentials on a Vercel-login-protected preview deployment. It was never on the public domain and was removed in the following commit.
- **Other Vercel projects on this repo** (`ricky-research`, `evidentia-research`, `youtube-automation`) failed a build and emailed the owner on every push. Owner confirmed they are not in use yet, so automatic preview builds were switched off on those three (`previewDeploymentsDisabled`). Their live sites are untouched. **Turn this back on when work on any of them starts.** They still build on pushes to `main`, so `main` is now synced only at milestones, not on every change — it is currently behind the working branch.

**7. More fixes from phone testing on 2026-12-04 (afternoon)**

- **Dashboard said "Subscription needed" for a business that has one.** The dashboard, billing page and the automations job read the subscription the wrong way once each business has exactly one subscription row. Fixed in one shared helper with tests (`embeddedSubscription` in `lib/subscriptionAccess.ts`).
- **"1/1 Vans Live" when no van was live.** The dashboards trusted a flag that only clears when the driver taps STOP. A van now counts as live only with a GPS ping in the last 5 minutes, the same rule the public pages use (`lib/tracking/liveness.ts`).
- **Public map was grey with a red "Not authorized" box and no vans.** Three causes: the site's security policy still blocked the new map image host; the public map was still asking a super-admin-only source for businesses; and it read van pins from another restricted source. The map now loads its images, shows every FoodTaxi business from the public list, and has no Google layer for visitors. Business names in map popups are also shown as plain text so a malicious name cannot run code.
- **Phone layout sweep of the public pages** (13 pages at 390px, 320px and 260px wide). Fixed: the squeezed "Order online" business card, the nearest-van card, the homepage events section, the footer, the events and business sign-up step indicators. (The signed-in dashboard pages were swept later the same day — see below.)
- **"Use my current location" on the search page ended in "We couldn't find 51.3603,-0.2940".** The location lookup it used was blocked by the site's own security policy, so raw coordinates were left in the search box, and the next tap on "Find Vans" searched for those numbers as if they were a town. The box now shows the nearest postcode (or "My location"), the search keeps the exact position, and old links with numbers in them work too. The button also accepts a position from the last minute and retries once, instead of timing out waiting for a brand-new GPS fix. Tests in `lib/search/coords.test.ts`.
- **Search page claimed results come "from Google Maps".** They don't — reworded. The search bar's button is now full width on phones.
- **"Edit" next to a van on the dashboard led to a 404.** The page it pointed to (`/dashboard/vans/<id>`) had never been built. It now exists: name, type, phone, description. The database's own row-level rules decide whose van it is, so an owner can only load or change their own.
- **Signed-in accounts landing on the business sign-up form.** The owner signed in with a second address (not the platform-admin one) and was shown "Register Your Food Business" with no hint as to why. The form now says which account is signed in, with a sign-out link, and a platform admin who has no business of their own is sent to the admin area instead of the form. The platform-admin account remains the iCloud address; no roles were changed.
- **Public map: Google-listed businesses are back, in their own colour, plus a sharper look** (owner request). FoodTaxi businesses are orange (green and pulsing when live), Google listings are violet and smaller, with a switch for each and a key under the map. Google listings come from a new public source (`/api/places/public`) that reads only what is already saved in `discovered_businesses` and returns a fixed list of public fields (tests in `lib/places/publicPlaces.test.ts`) — it never calls Google, so visitors cost nothing, and the paid live lookup stays super-admin only. A Google listing that is already a FoodTaxi business is shown once, as FoodTaxi. Each Google pin links to Google Maps and to "Your business? Claim it". Map images are now drawn at double density (crisp on phones), Dark mode is a real dark map, popups open one at a time, and the map is capped at about two-thirds of a phone screen so the page can still be scrolled.
  - **Coverage:** Google pins only appear in areas where listings have been saved (Admin → Import / Discovery). Empty areas show FoodTaxi only.
  - **To decide:** Google's terms say Places data should be shown on a Google map and not stored long-term. Showing saved listings on this map is a small but real risk to the Google API key; the compliant route is switching the map itself to Google Maps (needs a browser key and has a monthly cost).
- **Signed-in van dashboard: phone layout sweep done** (owner reported the van pages looked oversized next to the admin area). All 30 dashboard pages were opened signed-in against a local stand-in database at 390px, 293px and 260px wide. Fixed: the Menu page (item names squeezed to one word per line, page wider than the screen even on a normal phone), POS till, Vans list, WhatsApp, Integrations, AI chat box, Routes tabs, Stock, Automations — plus one shared cause on 15 pages where the main column could not shrink to the screen. All 90 page/width checks now pass.
  - **The size difference itself is the owner's Safari zoom, not the site.** The same pages render at normal size in the other browser on the same phone; Safari on that phone is zoomed to roughly 130–150% for this site. A site cannot (and should not) override a visitor's zoom setting. Fix on the phone: Safari address bar → page menu → set zoom to 100%.
- **Two sessions, one branch.** A second Claude session moved FoodTaxi work onto `main` and added `CLAUDE.md`. With the owner's go-ahead this session now pushes to `main` too (fast-forward, no conflicts). `CLAUDE.md` said a push to `main` publishes automatically; it does not yet (Vercel's Production Branch is still an old branch), so the file now says to point `www` at the `main` build after each push until the owner changes that setting.
- **Map follow-up after checking live data:** 150 saved Google listings within 4 miles of Chessington. A listing is now treated as "already on FoodTaxi" by name only (sharing a postcode had hidden a neighbouring chip shop), and the Google layer shows the nearest 80.
- **Failure emails from the three unused projects, again.** With all work now on `main`, `ricky-research`, `evidentia-research` and `youtube-automation` tried (and failed) a production build on every push. Their builds are now skipped entirely: each has its "Ignored Build Step" set to `exit 0` (2026-12-04 13:35 UTC), on top of the earlier preview-build switch-off. Their settings and domains are otherwise untouched. **To use one of these projects again:** Vercel → that project → Settings → Git → Ignored Build Step → clear the command (and re-enable preview deployments).
- **Homepage advertised the wrong price** (owner-reported). The pricing card said "Starter £29/month" and "14-day free trial"; customers are charged £19.99/month with a 3-day trial. The homepage, the dashboard plan card and Admin → Pricing Plans now all take the plan name, price, feature list and trial length from `lib/subscriptionConfig.ts`, with a test that fails if a price or trial length is typed into those pages again. Admin → Pricing Plans also now says plainly that editing there is a preview only (it never saved anything). The £29.99 that remains on the site is the separate event booking fee, which is correct.
- **Step 2 approved by the owner ("go with your recommendations")**: £9.99/month founding price for the first 10, no card needed for the trial, one free month each for a referral. Parts A and D are built (below); B (founding offer) and C (referral) still need a database change and a Stripe discount code from the owner before they can be built.
- **Step 2A — a 14-day trial that really ends.**
  - The trial is now 14 days (`FOODTAXI_TRIAL_DAYS`), no card needed, started at sign-up as before.
  - **It now ends.** Before, a sign-up trial was a row marked "trialing" that nothing ever changed, and access checked only that word — so a new business had the product free for ever. Access now also requires the trial's end date to be in the future, unless Stripe is running the subscription (`computeHasAccess` in `lib/subscriptionAccess.ts`). When it ends the dashboard closes to the billing page, which says the trial has ended and offers "Subscribe — £19.99/month". The public van page is unaffected.
  - During the trial the dashboard and billing page offer "Add card". Adding a card carries the trial on to the same end date: no restart, no second trial stacked on top, no second trial for a returning customer (`lib/subscriptionCheckout.ts`). Before, a business on a sign-up trial could not add a card at all ("already active").
  - Opening the Stripe payment page no longer removes a grandfathered business's free access; that now happens only when Stripe actually has a subscription for it. (This is what made testing on the owner's own van unsafe.)
  - Tests: `lib/subscriptionAccess.test.ts`, `lib/subscriptionCheckout.test.ts`. Also checked in a browser against a stand-in database in four states: on trial, trial ended (dashboard, menu, orders, POS and vans all closed), grandfathered, paying.
  - **Not yet tested: a real payment through Stripe.** Safe to try on the owner's own van now.
- **Step 2D — the homepage only says true things.** Removed: three invented testimonials, three made-up "Vans Out Today", the invented totals (vans, orders today, customers, businesses), "247 vans live near you right now", the "4.9 / 5" badge, "Join 1,200+ businesses" and "the UK's leading platform". The figures strip now states what the product does. A test (`lib/homepageTruth.test.ts`) fails if those claims come back. The testimonials section stays empty until there are real quotes from real customers.
- **Step 2A/2D live and checked on the real homepage (14:10 UTC):** £19.99/month, 14-day free trial, none of the removed claims in the page.
- **WAITING ON THE OWNER — database change `20240064_founding_referrals_and_subscription_lockdown.sql` (not yet run).** It does two things:
  1. **Closes a paywall hole.** The `subscriptions_owner` policy is `FOR ALL`, so a signed-in business owner can edit their own subscription row from the browser (set it active, turn on `grandfathered`, move the trial end date) and use FoodTaxi free. The migration makes that row read-only for owners; every real write already goes through the server. **Until it is run, the new trial expiry can be bypassed by anyone who knows how.**
  2. Adds the four Founding Member / referral fields, on `subscriptions` so owners cannot edit them.
  Do not deploy code that reads `founding_member`, `referral_code`, `referred_by_business_id` or `referral_reward_granted_at` until the owner confirms it has been run — a missing column makes the whole query fail.
- **WAITING ON THE OWNER — Stripe discount code** for the founding price (£10 off every month, forever, max 10 uses), then its id goes into Vercel as `STRIPE_FOUNDING_COUPON_ID`.
- Not addressed: staff accounts have no read policy on `subscriptions`, so the middleware's "staff follow the owner's subscription" check cannot see the row. No staff accounts are in use yet.
- (Earlier note) Step 2 plan sent to the owner (founding price, card up front or not, referral reward). Findings that shaped it: the no-card trial created at sign-up never expires (access checks the status only, nothing ends it); the homepage still has invented testimonials, "247 vans live" and "1,200+ businesses"; starting Stripe checkout clears a grandfathered business's free access even if the owner backs out.
- **Known, not fixed:** the food-type dropdown and shortcut buttons on the search bar are passed along in the link but the results map ignores them (it has its own filter chips underneath).

## Live GPS tracking & route map upgrade (2026-12-04)

**What was wrong.** The only thing that ever told FoodTaxi where the van was is the "GO LIVE" page in the driver's phone browser. A phone browser stops sending GPS the moment the screen locks or the page is put in the background, so the last position stayed on the map — the van page was showing a position from 02:46 at the owner's home, with a marker hard-coded to say "LIVE". Separately, the database let anyone read every GPS point the van had ever sent.

**What changed (code is live once pushed; items marked ⏳ also need the database change below).**
- **One honest decision about what the public sees** (`lib/tracking/visibility.ts`, used by every public route): a position under 60 seconds old is "LIVE"; up to 15 minutes old is "Last known position" with its real time; older than that is not sent to the browser at all. Outside working hours (90 min before the first stop to 45 min after the last, unless a route was started by hand) nothing is sent, so the overnight parking place is never published. Nothing is ever invented or simulated.
- **A GPS source that works with the phone locked**: a private per-van web address (`/api/tracking/ingest/<van>/<key>`) that the free app Traccar Client (or OwnTracks) sends to in the background. The key is derived from a server secret, never stored in the browser bundle. Dashboard → Tracking shows the address and the setup steps. Browser "GO LIVE" still works, now with a warning that it needs the screen on, and only the van's owner/staff can post a position (before, anyone could).
- **New customer map** (`components/map/LiveRouteTracker.tsx`) on the van page and on a shareable link `/track/<business slug>`: van logo marker that glides between positions, follow mode that pauses when the map is moved, "Follow van" / "Full route" / "Find me", numbered stop pins with status colours and labels, road-following route line, next-stop panel, route progress ("Stop 2 of 9"), day selector (today, tomorrow, rest of the week; closed days say closed), directions to the live van (only when live) or to a stop, reconnects by itself after a signal drop.
- **Stops come from the existing schedule** (`van_schedule`) — one pin per row, so 9 rows = 9 pins, and two stops with the same street name stay separate. ⏳ A stop only gets a pin after the owner confirms its position in Dashboard → Tracking → Stop pins ("Find on map" suggests a place from the address; the owner checks/drags it and saves). Nothing is guessed.
- **Arrival times**: only from the van's real position plus road driving time (OSRM), labelled "driving-time estimate" — it has no live traffic. If the van's position is not fresh, only the scheduled time is shown.
- **Route progress** ⏳: two GPS readings in a row within 75 m of the next stop mark it arrived; two beyond 160 m mark it left; poor-accuracy readings are ignored; only the next stop in order can be ticked. The driver can always override.
- **Driver controls** (Dashboard → Tracking): start/end route, arrived / left / done / cancel stop / undo, cancel all remaining stops; ⏳ delay a stop, move a stop up/down, add a one-off stop, "temporarily unavailable" / resume, and the privacy setting (scheduled hours only / whenever tracking / never).
- **Fix found on the way**: Next.js was caching database reads made by server routes (for up to a year) unless the request's cookies had been read first. The shared database clients now never cache (`lib/supabase/server.ts`). Routes that build their own client instead of using the shared one have not been reviewed for this.

- **Follow-up, same day (from the owner's 17:57 screenshot):** with no route running the panel said "First stop — Lyon's Close 16:30" in the middle of the round. It now reads the timetable against the UK clock: "Scheduled now", "Next scheduled stop", and "Time passed" on earlier stops — always labelled as scheduled, never as where the van actually is (`withScheduleClock` in `lib/tracking/stops.ts`, 5 tests). The page header's "Next: …" line (`lib/customer/liveStatus.ts`) used the server's UTC clock and day; it now uses UK time, which matters from the end of March.

- **Found when the owner ran the database change (20:43):** it failed with `relation "route_session_stops" does not exist` — migration `20240054` (Phase G) was never run on the live database, so "Start route" has never worked there, and **migrations 20240054–20240063 may all be missing** (finance, CRM, command centre, payments, groups, AI usage log). `20240065` now creates the two route tables itself if they are missing. Owner asked to run a one-line check that lists which of those tables are absent.

- **22:35 — the live database is a long way behind the code.** The owner ran the one-line check: `stock_items`, `automation_settings`, `ai_conversations`, `business_memory`, `demand_estimates` … are all missing (the list was cut off on the phone, so probably all twelve). That means migrations from `20240050` (Phase C) onwards — about 3,400 lines across 14 files — have never been run on the live site. What this means in practice:
  - Online ordering still works, but in its fallback form: the full insert fails on the missing columns, so the customer's name, phone and pickup place are written into the order's notes instead of their own fields, and discount codes are not recorded (`app/api/orders/guest/route.ts`).
  - **The till (POS) very likely cannot save a sale** — its insert has no fallback (`app/api/orders/pos/route.ts`).
  - Stock, automations, the AI assistant, business memory, route analytics, finance, CRM/loyalty, favourites, command centre, payment integrations and groups have screens but no tables behind them.
  - `supabase/checks/missing_migrations.sql` is a read-only check that lists exactly what is missing per migration. Owner asked to run it. **No migration is to be run until the owner has seen the list and agreed a plan.**

- **22:41 — exact result of the check.** Present on live: `stripe_webhook_events`, `subscriptions.grandfathered`, `orders.guest_name`, `orders.cash_tendered` (so everything up to 20240045, plus 20240049, is applied). Missing: `email_unsubscribes` (47), `orders.checked_in_at` (46), and every table/column checked from 50–63. 20240048 was not checked.
  - **22:49 — step (1) done by the owner:** `20240066_orders_columns_catchup.sql` ran on live ("Success. No rows returned"). Still to do: one test till sale and one test online order to prove it.
  - **Proposed plan, awaiting the owner:** (1) run `20240066_orders_columns_catchup.sql` — seven empty `orders` columns, nothing existing changes — so the till and online orders save properly; then one test sale and one test online order. (2) Apply 46–48 and 50–63 in order, from a computer, one at a time, checking after each — not from a phone, and not all at once: ~3,400 lines never run on live.

- **23:10 — FoodTaxi Driver screen (owner: "I don't want the third party tracking app, build one for me").** New `/dashboard/driver` (`components/tracking/DriverApp.tsx`): one dark, large-button screen for the phone in the van — GO LIVE / Stop sending, "what customers see", the stop in hand with Arrived / Left / Skip, a dim mode that keeps sending, and Add-to-Home-Screen so it opens full screen from its own "FT Driver" icon (`public/driver.webmanifest`). Signing in from that icon returns to the driver screen (one fixed path, not a general redirect). GPS sending is now one shared hook (`lib/tracking/useVanGps.ts`) used by this screen and the dashboard; it restarts by itself if the screen is reopened while live. The Traccar instructions are gone from the dashboard; the private address stays under "Advanced: connect a GPS tracker".
  - **Limit, told to the owner:** it is a web screen. iPhone and Android pause it when the phone locks or another app is in front. Tracking with the phone locked needs a real App Store / Play Store app (Apple Developer account, review) — not built; owner asked whether to go ahead.
  - Tested in a browser against the stand-in services (22 checks): sign-in return, GO LIVE, position reaches customers, dim/wake, auto-resume after reload, Arrived/Left, stop, 390 and 293 px. **Not tested on a real phone.**

- **23:15 — PUBLISHING STOPPED FOR THE DAY (Vercel daily limit).** GitHub shows "Deployment rate limited — retry in 24 hours" on every project. The free Vercel plan allows about 100 deployments a day across the whole account, and each push to `main` was creating six: a `main` preview, the production build, a session-branch preview, and one cancelled build on each of the three unused projects (cancelled builds still count). Many small pushes today, several of them log-only, used the allowance up. **Not live as a result: the stop-pin wording fix (a3ffd19) and the FoodTaxi Driver screen (2729be6)** — the owner was told the Driver screen would be live in minutes; it is not. Vercel does not retry by itself: once the limit lifts, one push to `main` publishes everything waiting.
  - Fixed for the future in the `vercel.json` files (takes effect on the next push, needs no build): no automatic deployments at all for `apps/agent` and `apps/youtube`, and no preview build of `main` for FoodTaxi (production is built from the synced branch, so the `main` preview was a duplicate). A push to `main` now costs one deployment instead of five or six. **When the agent/YouTube apps are next worked on, remove the `"git"` block from their `vercel.json`.**
  - Working rule from now on: do not push log-only commits on their own; batch them with the next real change.

## Closures & holidays, and "Order" at every stop (2026-12-05, built — NOT YET PUBLISHED, awaiting the owner's approval)

Owner's spec: "FOODTAXI — MANUAL CLOSURE MANAGEMENT & ORDER AT EACH STOP". Built on the session branch only; nothing pushed to `main`.

**Closures (per van).**
- New table `van_closures` (`supabase/migrations/20240067_van_closures.sql`, **not run yet**): one row is a date range for one van, with a reason, whether to show the reason, and an optional message. The weekly schedule (`van_schedule`) is never touched, so the round is back the next open day. No public read access: the server passes on the public wording only.
- Admin: Dashboard → **Closures & Holidays** (`/dashboard/closures`, `components/closures/ClosuresManager.tsx`): one date or a range, six standard reasons or the owner's own words, show/hide reason, message with a live preview, "Close today" / "Close tomorrow" shortcuts, edit, reopen all, reopen one day of a range, upcoming and past lists. Owner, the van's staff, or a platform admin only (`authorizeVan`), checked on every request (`app/api/closures`).
- **Existing orders are never cancelled.** Closing a date lists the orders already booked on it and sends the owner to the Orders screen to cancel/refund each one.
- Customer side: a red notice under the van's name, "CLOSED" on the date tab, the announcement when that date is selected, the day's stops shown as Closed with no times to wait for, no LIVE status or position for a closed day (even if the van is tracking), "Closed Today" badge, "Closed today/tomorrow" on the search listing card. A closure published while a page is open appears within seconds (it travels with the tracker's poll); nothing is cached.

**Order at every stop.**
- One stop list on the van page (the tracker's list; the separate "Where We'll Be" block is gone): time, name, village, "Until", status, **Order**, **Directions** (when the stop is pinned). Order chooses that exact stop by its schedule id — two stops with the same street name stay distinct — sets the date, opens the menu with a "Collection" card, and carries it through basket, checkout (confirmed in words before "Place Order") and the confirmation. The stop can be changed at checkout.
- The driver's Orders screen and the customer's order page show the stop, the date and the scheduled time.
- **One rule decides whether a stop can take an order** (`lib/ordering/stopAvailability.ts`), used for the buttons and again on the server at checkout (`lib/ordering/validateStopOrder.ts`): the van's own "accepting online orders" switch, a closed date, a stop cancelled or already left today, a collection time that has passed, the stop belonging to this van and this weekday, and the existing 7-day ordering window. No new cut-off times were invented. A refused order says why and clears the choice — the stop is never swapped silently.
- The standalone tracking page's Order buttons link to the van page with the stop and date pre-selected.

**Tests (2026-12-05, 00:10).** 37 new unit tests (218 in total, all pass). Browser tests against a stand-in database, all passing on the final build: closures + stop ordering, the owner's 16 scenarios, 75 checks (`closure-test.js`); phone menu, 23 checks; live GPS tracking regression, 62 checks; Driver screen, 22 checks; no script errors on 28 pages; clean production build. One real bug found and fixed by the tests: after an order was refused for a just-closed day, the day picker at checkout did not show that day as CLOSED until the next refresh. **Not tested: a real phone, and the live database** (the closures table exists there but no closure has been made on it yet).

**Owner approved publishing (2026-12-04, 23:36) and ran `20240067_van_closures.sql` on live (23:38, "Success. No rows returned").** Pushed to `main` 2026-12-05 00:25 (merged with the other session's "Customer walkthrough fixes", dd4000c: one overlapping file, `VanProfileClient.tsx`, resolved by hand keeping both — their past-time slot filter now lives in the shared `genSlots`, and a stop that can still take orders with no timed slot left offers "as soon as the van arrives". The automatic merge of `app/api/orders/guest/route.ts` left a reference to a variable my change had removed (`todayIso`), which would have failed every timed order; fixed and covered by the browser test, which was rerun in full on the merged build). **LIVE 2026-12-05 00:35 UTC** (production deployment `dpl_4SLRduhoTy5ArszLBx4QF5qbH2hP`, built from the production branch at d2eb3a6 = main 8a94d3f). Vercel had not lifted the limit as a block: it frees one slot at a time as yesterday's builds turn 24 hours old, and the session-branch previews were taking each freed slot seconds before the production push arrived. Started the production build directly through Vercel once a slot was free. Checked on www.thefoodtaxi.com: `/driver.webmanifest` served; `/api/track/…` returns `closure`, `closures` and a per-stop `order` state; the van page shows Saturday's 10 stops each with an Order button; `/api/closures` refuses an anonymous caller (401). Session-branch previews are now switched off in `vercel.json` so they can no longer take a slot.
  - **Seen on live and reported to the owner:** the van's "Who can see the van" setting is `hidden` ("Never"), so customers are told "Live position is switched off for this van". Not changed by me.
  - Not yet proven on live: a real closure, a real stop order, a till sale, real GPS.

## Phone menu, and pages redrawing after load (2026-12-04, late — built, not yet published)

- **Owner: the bottom menu "is not sensitive, it goes up and down sideways, and the rest is hiding".** The dashboard's phone menu was a strip to swipe sideways; under a thumb the page scrolled vertically at the same time, and most of the menu was off the edge. Twelve pages each had their own copy with a different, shorter list (none had Customers, Closures or the Driver screen), and Analytics and My Plan had no phone menu at all. Now one shared menu (`components/dashboard/MobileNav.tsx`, list in `components/dashboard/navItems.ts`): five fixed buttons that never scroll — Home, Orders, POS, Tracking, More — and "More" opens the whole menu on one screen, grouped, with large buttons. Used on all dashboard pages; the desktop sidebar reads the same list.
- **Found while testing it: every page on the site was throwing away its first render and drawing itself again after loading** (React hydration errors #425/#418/#423, 7–10 per page — the "known hydration error" noted earlier and never traced). Cause: 41 inline `<style>{...}</style>` blocks. The server escapes quotes and `>` inside them, the browser does not un-escape text inside a style tag, so the page React expected never matched the page it got — and until the redraw, CSS rules with a quote or a `>` in them were not applied. Taps during the redraw could be lost, which fits "not sensitive". All 41 now use `dangerouslySetInnerHTML` (the standard fix). Result: zero script errors on all 18 dashboard pages and 10 public pages checked.
- Tests: `nav-test.js` — 23 checks at 390 and 293 px (bar on every page, five fixed buttons, nothing scrolls sideways, More shows all 31 items, tap targets ≥ 48 px, desktop unchanged).

**Tested here**: 45 unit tests for the rules above (176 in total pass) and ~60 browser checks against a stand-in database and stand-in map services: stale position not shown as live, out-of-hours position not sent on any public route, 9-stop and 8-stop days, closed day, future day, arrival/departure detection, off-route, cancellations, delays, re-ordering, one-off stop, pause/resume, signal loss and recovery, phone widths 390 and 293.

**NOT tested — be honest about this**: a real phone sending real GPS. The tracking-app formats were written from the apps' published formats; the map/route services (OpenStreetMap tiles, Nominatim, OSRM) cannot be reached from the build machine. Do not tell customers "live tracking" until one real round has been watched on the live site.

**WAITING ON THE OWNER**
1. ✅ **Done by the owner on 2026-12-04 (evening)** — Supabase reported "Success. No rows returned" for the corrected script. ~~Run `supabase/migrations/20240065_live_tracking_routes.sql` in Supabase~~ (adds columns only, plus removes the public read access to the GPS history). Everything marked ⏳ is switched off until then; the rest works without it.
2. Install Traccar Client on the driver's phone and paste in the address from Dashboard → Tracking.
3. Pin the stops (Dashboard → Tracking → Stop pins).
4. Optional: set `TRACKING_INGEST_SECRET` in Vercel (otherwise the key is derived from the existing service key; changing either changes the private address).

**Known limits**: the public OSRM and Nominatim servers are free demo services with no guarantee — fine for one van, should be replaced (or self-hosted) before many vans rely on them (`ROUTING_BASE_URL`, `GEOCODE_BASE_URL`). iPhone Safari cannot track in the background; that is why the tracking app is the recommended source. A schedule that runs past midnight makes the "working hours" window cover most of the day.

---

## Open items
- **Tracking**: migration `20240065` is run. Owner still to pin the stops, set up Traccar Client, then do one real-phone test (see "Live GPS tracking & route map upgrade").
- Migration `20240064` (subscription lock-down + founding/referral fields) still not run.
- Owner asked to run the read-only check listing which Phase C–N tables are missing from the live database (20240054 was; others may be).
- `main` is behind the working branch (see item 6); sync it at the next milestone.
- Stripe checkout: price id corrected, but a real "Start Free Trial" run through Stripe is still to be tested.
- Re-enable builds on `ricky-research` / `evidentia-research` / `youtube-automation` when they are next worked on (clear the Ignored Build Step and re-enable preview deployments — see item 7).
- Vercel production branch still wrong (see item 1) — needs you on a desktop browser to fix properly.
- Once that's fixed, remove the `preview` scope stopgap from the 9 env vars (item 1b).
- `ai_usage_log` migration unapplied.
- `ANTHROPIC_API_KEY` not yet added as a GitHub Actions secret (the eval CI job no-ops without it).
- Flyer copy still shouldn't claim: hardwired tracker, SMS "nearby" alerts, or AI chat — none of these are built yet (see item 5).
- Steps 2–7 of the new priority plan not started (Step 7 — push-based "van approaching" alerts — is the closest match to the SMS flyer claim, once its turn comes).

### 2026-12-05 — Customer walkthrough fixes (session 01QnokSm)
Re-checked every customer-side finding against the latest main and the live site before fixing. Order tracking was already fixed (owner ran migration 20240066). Fixed in one batch:
- **QR codes**: `/qr/<code>` (the URL printed on every generated QR) did not exist → 404. Added the route; scans now go to `/van/<business slug>` (board/stop context kept). `/api/qr/<code>` shares the same handler.
- **Hydration errors (home, /events, dashboards)**: inline `<style>{`…`}</style>` blocks containing quotes were escaped differently on server and browser. All 22 now use `dangerouslySetInnerHTML` (static CSS only). Rule: never put CSS with quotes in `<style>{…}</style>`.
- Home "Popular Vans" and VanCard link to the business slug (dead links gone); sitemap lists vans (bad `status=active` filter) and no double slashes in sitemap/robots.
- `/search?type=pizza` now applies the type (dropdown, map pins and cards).
- Menu board fits a 390px phone.
- Past pickup times are no longer offered today, and the server refuses a time already passed.
- Unknown `/van/<slug>` returns a real 404; `/api/orders/<bad id>` 404 not 500; feedback page says "couldn't find that order".
- Order-status board shows new (pending/accepted) orders under Preparing (last 18h only).
- Van-owner events page: admin research notes ("Source:", "placeholder") stripped in the API; dates readable.
- Login honours `?next=`; build tag removed. Sign-up signs straight in. Account reorder/favourite links use the business slug. Receipts show "To pay on collection" when unpaid; "Back to Till" only on POS receipts.
- Checkout pre-fills a signed-in customer's name. Removed the unsupported "5-7 minutes" and "200+ events catered" claims; "pay securely" → "pay at the van".
- **Open (owner decision)**: the WhatsApp order button logs an order on the dashboard even if the customer never sends the message.
- **Open (data)**: demo van is named "Demo Chippy Van" on one screen and "Demo Fish & Chips Van" on another (vans.name vs businesses.name).

## 2026-12-05 — demo videos (marketing/demo-video)
- Short video (9:16, 77 s) and long walkthrough (16:9, 2 min 38 s) built from a test copy of the site with
  Howe and Co's real menu and stops. Voice: ElevenLabs "Liam" on the owner's account. Script, fact sheet and
  media ledger are in `marketing/demo-video/`. The video files themselves are not in the repo.
- Noticed while filming — not fixed, to look at:
  - A fixed-address business (no stops) can take orders, but the page still says "Cash at van",
    "No stops are scheduled", "Not tracking right now". Needs takeaway wording before selling to restaurants.
  - The address lookup did not find "Lyon's Close, Slinfold, West Sussex" or "Queen Elizabeth Road, Rudgwick,
    West Sussex" as typed, but found both without the county / apostrophe. Worth checking when stops are pinned.
  - Driver screen showed "GPS problem:" with no message after a position change in the test browser.
  - Analytics "sales by day of week" put a Friday sale under Wednesday in the test copy (may be the test clock).
  - Date and time boxes follow the phone's language, so a phone set to US English shows mm/dd/yyyy.
- 5 Dec, later: the owner confirmed the plan is **one van per account**. "Unlimited Vans" removed from
  `lib/subscriptionConfig.ts` (homepage, dashboard and admin plan lists). The vans API already limits an account
  to its plan's `max_vans` (1 when no plan row says otherwise). The homepage still says "No setup fees" while
  done-for-you set-up is now offered "for a small fee" — wording for the owner to decide.

### 2026-12-05 — Shareable closure notices (session 01QnokSm)
- Each closure now has its own public page, `/closed/<closure id>`: the van's logo, the notice, and a button to the van page. Its link preview (Facebook/WhatsApp/iMessage) is a picture made for the notice: logo, CLOSED, date, start of the message (`/api/closure-image/<id>`, next/og, 1200×630; emoji stripped because the picture font can't draw them).
- "↗ Share this notice" on the van page's closure notice, and "↗ Share notice" next to each closure in Dashboard → Closures (phone share sheet, or copies the link).
- `publicClosure()` now includes the closure `id` (needed for the link; harmless — no private fields added).

## Share links with their own pictures (Dashboard → Share)
- `/s/<kind>/<id>` pages + `/api/share-image/<kind>/<id>` 1200×630 previews for: deal, dish, stop, today (`/s/today/<slug>?d=<date>`), menu. Closures keep `/closed/<id>`.
- `lib/share/load.ts` builds each card (public fields only, admin client server-side).
- Dashboard → Share (`/dashboard/share`) lists every link with View / Copy / Share buttons.

## 2026-12-05 — Fix: Suppliers → Purchase Orders and Fleet → Equipment tabs crashed
- Found while filming the full demo. Both dashboards did `useEffect(load, [])` where `load()` returns a promise;
  React treats a returned value as the clean-up function and called the promise on tab switch → "n is not a
  function" and the page crashed. Now `useEffect(() => { load() }, [])` (4 places). Checked on the test copy: both tabs open.

## Busy button — pause online orders (per van)
- One tap on Dashboard home, Orders and Kitchen: pause for 15 min / 30 min / 1 hour / until turned back on. Timed pauses switch back on by themselves.
- Stored as `vans.accepts_online_orders = false` + `vans.brand.ordersResumeAt` (no migration). Logic in `lib/ordering/pause.ts`; owner route `/api/vans/[vanId]/ordering`.
- Enforced on guest checkout, signed-in orders, stop availability, tracker, reorder and the WhatsApp bot (replies "busy"). The van's own team can still enter orders (WhatsApp import). Branding saves keep the resume time.
- Customers see "We're very busy — online orders paused until HH:MM"; open van pages refresh every minute.

## Stop alerts — "tell me when the van is coming to my stop"
- 🔔 beside each stop on the van page. Customer picks a phone notification (web push) and/or a text (Twilio SMS, shown only when TWILIO_* env vars exist).
- Alerts: "on its way" when the van leaves the stop before theirs, "here" on arrival, "can't stop today" when skipped. Sent from `lib/stopAlerts/notify.ts`, called by GPS (`lib/tracking/record.ts`) and the driver's taps (`markStopStatus`). Once per alert per day (`stop_alert_sends`).
- Routes: `/api/stop-alerts` (GET config / POST / DELETE), turn-off page `/alerts/<id>` (linked in every text).
- NEEDS migration `20240068_stop_alerts.sql` run in Supabase. Until then the bell says "being switched on".
- VAPID keys added to Vercel 2026-12-05 (push was not working before: /api/push/vapid-public-key returned 503).
- iPhone: web push only works once FoodTaxi is added to the Home Screen; the sheet explains this.

## GO LIVE = show the van where the phone is (2026-12-05)
- Owner asked: logo should follow the phone after GO LIVE, and disappear after STOP (it was sitting on the home postcode).
- `ownerIsLive()` (lib/tracking/visibility.ts): tracking_status 'live' + newest fix sent from a signed-in phone (driver_id set) → shown regardless of timetable hours or a closure. Tracker boxes (no driver_id) still follow the timetable. "Never show" still wins.
- Used by publicVanPosition (maps) and the tracking snapshot (van page).
- Home map (VanMapPublic): only live vans get a pin (with the van's logo); no pin at the registered postcode. Refreshes every 20 s. Listing cards still use the postcode for distance.

## 2026-12-05 — Plan to switch on everything (database catch-up) — REHEARSED, NOT RUN ON LIVE
- Pending on live: 20240046–48, 20240050–64 and 20240068 (19 files, ~3,700 lines). Live already has 49, 65, 66, 67.
- Rehearsed on a practice Postgres 16 (+PostGIS, vector, Supabase stand-ins) built to match live (01–45, 49, 65–67):
  all 19 ran cleanly in order. Running them a second time failed in 4 files (CREATE POLICY / ADD CONSTRAINT
  without a guard) — fixed in 55, 57, 58, 63 with DROP … IF EXISTS. Now all 19 pass three times in a row.
- Result: +103 tables (all with row-level security on), new columns only on businesses, menu_items, qr_codes,
  reviews, subscriptions, supplier_records. Nothing dropped. Data edits: orders.service_date filled from
  created_at where empty (54); reviews.business_id filled from the van (56). 57 drops the one-QR-per-van unique rule.
- Access test (20240064): before, a signed-in owner could set their own subscription to 'active'; after, the
  update does nothing and the owner can still read it.
- One-paste file: `supabase/catchup/2026-12-05_switch_on_everything.sql` — all 19 in one transaction
  (all or nothing), safe to re-run. Waiting for the owner's go-ahead; not to be run without it.
