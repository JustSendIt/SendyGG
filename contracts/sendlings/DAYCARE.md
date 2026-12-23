# Sendling Day Care

A Sendling's holder pays SEND to check it in at the Day Care on Sendling Isle, and while it stays it is patted every
12 hours. Since 2026-12-05 a visit adds no Frenship (only play does, SENDLINGSTATS.md "Frenship") but holds the play
clock, so the Sendling's Frenship doesn't fall while it stays. Module `dayCare` (group Sendlings, optional, additive), storage
`send.sendlings.daycare` (`LibSendlingDayCare`), pause and lock key `sendlings.dayCare`, escrow
`LibLedger.escrow("sendlings.dayCare")`. Facets `SendlingDayCareFacet`, `SendlingDayCareViewFacet`,
`SendlingDayCareAdminFacet`; initialiser `SendlingDayCareInit.initDayCare()`. Tests `test/sendlings/SendlingDayCare.t.sol`;
seed `lib/seeds/dayCare.ts`; play layer `game/public/js/game/play/daycare.js`; keeper `game/meta/sendlings.mjs` ("care").

## The XP rule (owner, 2026-12-01)

"Sendlings only earn XP for actually playing in the Sendy Universe and earning points from interacting with the world."

- A day-care pat is Friendship and the pat clock only: no XP, no ride-along settle, no Send Power (which would ride
  along as Sendling XP through Season Hall), no pat streak (so no Prize Ticket). Checking in earns nothing either: SEND
  never buys XP. A tend, by anyone, pays nobody anything.
- The audit of every XP source (`LibSendling.addXp`): the ride-along (season XP from Send Power, earned by play), the
  owner's XP drops, treats (owner-minted), a Send-off's XP passed on, and the Workshop's build grant (a world action). The
  one passive source was `game.sendling.settleXp`: Send Power a rider earned for settling its own ride-along, which anyone
  may do and which then rode along as XP. It is switched off (base 0) in `LibSendPower`'s table and, on a world that
  registered it before, by this module's seed. A pat by hand keeps its Send Power: it is the player's own move (and the
  Sendlands' "A Real Kindness" quest counts it). The game server's keeper (box, egg and draw settles, nudges, tends)
  earns nothing.

## Functions

| Function | Who | What |
|---|---|---|
| `dayCareCheckIn(id, hours, maxPrice)` | the holder's wallet (`walletActor`), never relayed, never while rented out | a stay of `hours` (one on the price list) at its price, at most `maxPrice`, from the calling wallet's ledger SEND: to `LibGuard.treasury()` at once, but for the refundable share (`refundBps`, 0 by default) held in the escrow; a Sendling already staying has the hours added to its paid time, never more than 30 days ahead; the first pat comes at once when one is due |
| `dayCareCheckOut(id)` | the holder's wallet, never relayed, never while rented out | before its paid time ends: the pats due so far first (unless paused), then the stay ends; refund = held × time left / whole stay, to the calling wallet; the rest of the held share to the treasury. Open while paused |
| `dayCareTend(id)` | anyone (the keeper) | the pats due by now, each at its own slot's time, then closes a stay whose paid time is over (its held share to the treasury) or whose Sendling was sent off |
| `dayCareAdminSetPrices(hours[], prices[])` | owner | 1 to 8 stays; hours strictly rising, 1 to 720; prices strictly rising (a longer stay always costs more), more than 0, at most 10,000,000 SEND |
| `dayCareAdminSetRefund(bps)` | owner | 0 to 10,000: the share of each new payment held for an early check-out (stays already paid keep their terms) |
| `dayCareOf(id)` | view | the stay, with the pats a tend would give now (`owed`), the Friendship that leaves and the refund now |
| `dayCarePrices()`, `dayCareQuote(id, hours)`, `dayCareGuests(start, limit)`, `dayCareTotals()` | view | the price list, the refund share, the longest stay, paused; a stay's price and end; the guests; the totals |

## The pats

- A stay's slots are every 12 hours from its first pat (at check-in when one is due, else 12 hours after the last pat)
  while inside the paid time: a 12-hour stay gives one pat, a day two, 30 days sixty. A slot is never sooner than 12 hours
  after the Sendling's last pat, by hand or here, so the player and the Day Care together never give more than one pat
  each 12 hours (a pat by hand moves the next slot on).
- The pats are lazy and exact: a tend gives each owed slot at its own time, so the pat points lose what a week without a
  pat costs between them and each adds 1 when it is its UTC day's first pat, as punctual pats by hand would leave them, whenever the tend lands
  (`test_ALateTendGivesWhatPunctualPatsWouldHave`). At most 64 a tend; a stay is never paid more than 30 days ahead
  of a tend (each check-in tends first), so a tend never owes more than 61.
- The stay goes with the Sendling: sold or given away mid-stay, it is still patted, and its new holder may check it out
  (and takes any refund the owner allows).
- Paused (the Day Care or the Sendlings), tends and check-ins stop; the slots of the pause stay the stay's and are given
  once it lifts. A check-out while paused ends the stay without them.

Defaults (`SendlingDayCareInit`): 12 hours 2,500 SEND, 1 day 4,000, 3 days 10,000, 7 days 20,000, 14 days 35,000,
30 days 60,000; no refunds.

## Shipping

Optional and additive: `PRACTICE_UPGRADE=all` cuts it into a world built before it (game/upgrade.mjs), runs its seed (the
relay check and the XP rule) and the keeper starts tending at the next pass. No facet already on the diamond changes.
