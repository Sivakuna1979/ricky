# Customer video — "Howe & Co Fish & Chips: find us, track us, order ahead"

For Howe and Co's own customers. 9:16, 1 min 26 s (built 5 Dec 2026; 3D style, navy and gold). Voice: ElevenLabs "Liam" (the owner's choice).
Branded with the van's own logo and colours, taken from the live page (navy, gold #FFB81C).
Asked for by the owner on 5 Dec 2026: "only my van, for my customer, how it works, explain everything —
write the deep details and promote first, plan it and create."

## Facts used (all read from the live page on 5 Dec 2026)
| Claim | Source | Status |
|-------|--------|--------|
| Rounds run Monday to Saturday, every stop between 16:30 and 20:30 | live timetable: 49 stops over six days, none on Sunday | verified |
| The page lists each stop with arrive and leave times, day tabs, and a Directions button | live page | verified |
| Order beside a stop; name and phone only; no app or account | live page; browser-tested (75 checks) on the same code | verified in test; one real order still to be placed |
| Pay at the van when you collect | checkout says "Cash at van — pay when you collect your order" | verified |
| Order for tonight or later in the week | the page offers today plus six days | verified |
| Order number straight away; "I'm on my way" check-in | confirmation page | verified in test |
| A closed day shows on the page at once and ordering stops | Closures feature, live since 4 Dec | verified in test |
| Ordering for a stop closes once the van has left it | lib/ordering/stopAvailability.ts ("stop_passed") | verified in test |
| The van shows live on the map with an arrival time | live on the site; filmed with simulated GPS | **needs the owner to switch it on** — see below |

## Before this video is posted
- Tracking is off for customers on the live page ("Who can see the van" = hidden) and 0 of 49 stops have a map pin.
  Pin the stops, make the van visible, and tap GO LIVE on rounds — otherwise customers will not see what the video shows.
- Menu typos on the live page: "Veg begar", "Fish byts"; sauces filed under "Desserts". Kept off screen.
- Business address shows Chessington KT9 2AN while the rounds are in West Sussex.
- No claims about the food itself are made; the owner can supply wording.

## Scene plan and voice-over
| # | Part | On screen | Voice-over |
|---|------|-----------|-----------|
| 1 | Promote | Logo spins in, gold dust | Howe and Co fish and chips, coming to your street! |
| 2 | Promote | Week card: Mon–Sat, from 4:30pm | Six evenings a week, Monday to Saturday. |
| 3 | Promote | Phone flies in with the van page | Now you can see exactly where we are, and order before we even arrive. No app, no account. Here's how it works. |
| 4 | Step 1 | Tonight's stops with times | Step one. Find your stop. You'll see every stop on tonight's round, with the time we arrive, and the time we leave. |
| 5 | Step 1 | Day tabs → another day; Directions | Planning ahead? Tap another day. Need directions? They're one tap away. |
| 6 | Step 2 | Live map, van driving to the stop | Step two. Watch us coming! When the van's on the road, you'll see it live on the map, with the time we'll reach your stop. |
| 7 | Step 3 | Order button → menu → basket | Step three. Order ahead. Tap Order beside your stop, and choose from the full menu. |
| 8 | Step 3 | Checkout: name, phone, stop and time | Add your name and phone number, check your stop and your time, and place your order. |
| 9 | Step 3 | "Pay at the van" call-out; day picker | You pay at the van when you collect. And you can order for tonight, or for later in the week. |
| 10 | Step 4 | Order Placed, number, check-in button | Step four. Collect! You'll get an order number straight away. Setting off? Tap, I'm on my way, and we'll have it ready. |
| 11 | Step 4 | Stop list with "Van is here" | Then come to your stop, give your name, and enjoy! |
| 12 | Good to know | Page showing CLOSED | Good to know. If we ever have to miss a day, our page will tell you straight away. |
| 13 | Good to know | Stop marked "Ordering Closed" | And ordering for a stop closes once we've left it, so don't leave it too late! |
| 14 | Ending | Logo, QR code, web address | So tonight, skip the guessing. Go to the food taxi dot com, tap Howe and Co, and order ahead. See you at your stop! |

## As built
- File: `howe-and-co-how-to-order-1080x1920.mp4` (1080x1920, 30 fps, -14 LUFS) plus a captions .srt. Not kept in the repo.
- Filmed on a test copy loaded with the live menu (40 items), all 49 stops and the live logo and colours;
  Friday's and Saturday's stops were given map positions by address lookup for the film.
- The ending carries a QR code to https://www.thefoodtaxi.com/van/howe-and-co-fish-and-chips.
- Sound effects are not in yet: the saved ElevenLabs key has voice-over permission only.
