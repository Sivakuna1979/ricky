# Fact sheet — every claim made in the video

| Claim | Source | Status |
|-------|--------|--------|
| Each business gets its own public page showing the day's stops and times | www.thefoodtaxi.com/van/howe-and-co-fish-and-chips, checked 2026-12-05 | verified |
| Customers can order for collection at a chosen stop without an app | Live van page has an Order button per stop; ordering is a web page. Browser-tested (75 checks) on the same code; no real order placed on live yet | verified in test; owner to confirm with one real order |
| Orders show the stop, date, scheduled time and items to the owner | Dashboard → Orders, browser-tested | verified in test; owner to confirm with one real order |
| A day can be closed; the page shows CLOSED and ordering stops | Dashboard → Closures, browser-tested; closures table created on live 2026-12-04 | verified in test; owner to confirm with one real closure |
| Owners edit their own menu, prices and weekly stops | Dashboard → Menu and Schedule (how Howe and Co's own menu and stops were entered) | verified |
| 14-day free trial, no card needed | lib/subscriptionConfig.ts (FOODTAXI_TRIAL_DAYS = 14), live homepage | verified |
| £19.99 a month | lib/subscriptionConfig.ts, live homepage | verified |
| Works for takeaways/restaurants (collection from one address) | Not yet tested end to end for a business with no stops | UNVERIFIED — not used until tested |
| Live van tracking | Simulated positions only | UNVERIFIED — not used |
| Till / POS | No confirmed sale on live | UNVERIFIED — not used |
