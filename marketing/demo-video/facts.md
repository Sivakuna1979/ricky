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
| Works for takeaways (collection from one address) | Browser-tested 5 Dec on a copy with every stop removed: menu, basket and order all work. The page wording is still van-flavoured ("Cash at van", "No stops are scheduled") | verified in test; wording to improve before selling to restaurants |
| Food hygiene management is included free | Owner's instruction, 5 Dec. Hygiene is part of the one £19.99 plan; its tables are in the first database migration | owner-confirmed |
| Kitchen screen totals what to cook | Dashboard → Kitchen, browser-tested with the demo order | verified in test |
| Built-in till | Dashboard → POS, a sale completed in the test copy; on the live homepage as "POS & Kitchen Display". No confirmed sale on live since the orders-table fix | verified in test; owner to confirm with one real sale |
| WhatsApp ordering, events, sales figures | Dashboard → WhatsApp (set up on request), /van/events, Dashboard → Analytics; WhatsApp ordering is listed on the live homepage plan | named only; owner-published claims |
| Cancel anytime | Live homepage | verified |
| "No setup fees" | Live homepage still says this. Taken out of the videos because done-for-you set-up now has a fee | homepage wording to be decided by the owner |
| Live van tracking: customers see the van on the map with an arrival time; the driver taps GO LIVE | Live on the site; 84 browser checks with simulated GPS; filmed on the real map with simulated GPS. No real-phone round yet | included at the owner's instruction (5 Dec); owner to confirm with one real round |
| One van per account | Owner's instruction, 5 Dec ("not unlimited van, only one van for one account"). "Unlimited Vans" removed from the videos and from the site's plan list | owner-confirmed |
| Set-up: do it yourself, or FoodTaxi's team sets it up for a small fee | Owner's instruction, 5 Dec. The fee amount was not given, so the videos only say "a small fee" | owner-confirmed |
| Menu deals (e.g. 3 sauces for £1) | Dashboard → Menu → Deals; menu_deals table exists on live | verified in test |
| "I'm on my way" check-in | Order confirmation page; orders.checked_in_at added to live 4 Dec | verified in test |
