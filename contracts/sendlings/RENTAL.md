# Borrow a Buddy (`rental`)

Rent out the **play** of a Sendling, never its ownership. Group "Sendlings" (SENDLINGS.md), optional in
`lib/world.json`. Storage `send.sendlings.rental` (`LibRental`), pause key, reentrancy lock and ledger escrow
`sendlings.rental`. Facets `RentalFacet`, `RentalViewFacet`, `RentalAdminFacet`; init `RentalInit` (three rentals
at once per Send ID, a day's grace); seed `lib/seeds/rental.ts` (the relayable moves); play layer
`game/public/js/game/play/rental.js`; tests `test/sendlings/Rental.t.sol` (with `MockSendlings.sol`, a mock of the
`sendling` module's side of `ISendlings.sol`, and `RentalFixture.sol`).

## How it works

- **List.** The holder (`walletActor`, the calling wallet holds the Sendling) lists an adopted Sendling (asked of the
  Sendlings module's `sendlingAdoptedOf` by a bounded staticcall; a sealed or opening Toy Box, or no clear answer,
  is refused) on `RentalTerms`: an upfront
  price in SEND (0 allowed), a period (1 hour to 30 days), a split of the Fuel it earns during the rental
  `[lister, renter, partner]` in percent summing to 100 (no partner share without a partner Send ID), a payout Send
  ID for the lister's share (0 = the lister), an optional reservation (one Send ID, or the verified members of one
  Send Squad who pass its gate **now**, read with `rhSquadCanCall` by self-call, never the stored "verified" bit, which
  stays set until someone rechecks: audit S19 of 78d93b3), and auto-relist. A Sendling wearing a borrowed wardrobe copy
  isn't listed (`RentalWearsBorrowed`: the loan could pull it off mid-rental, audit S16): take it off or return the loan
  first. The Sendling moves into the escrow, so while it is listed or rented it can't be sold, offered, pledged or
  pooled anywhere.
- **Take.** A Send ID (`walletActor`) restates every term (`RentalTermsChanged` otherwise: a front-running guard),
  pays the upfront from its wallet straight to the lister's wallet (person to person, no platform fee), and the
  module calls `sendlingSetRenter(id, renter, until)`. It records `sendlingFuelEarnedOf(id)` at the start.
- **Claim.** Any party (lister, renter, partner, payout Send ID) at any time: the Fuel earned since the last claim
  (all-time Fuel earned now minus the cursor, so only what the Sendling earned **during this rental**; a player's own
  top-up is Fuel but never "earned", per `ISendlings`, so it is never shared out) is shared through
  `sendlingFuelPay`: the lister's share to the payout Send ID's primary wallet, the renter's and the partner's to
  theirs; rounding goes to the lister. A Send ID with no wallet has its share held in the escrow
  (`rentalOwedOf`) until it links one and calls `rentalCollect`.
- **End.** The renter any time (no refund of the upfront), the lister once the period is over, anyone once the
  period plus the grace is over. It shares out the rest, clears the renter (`sendlingSetRenter(id, 0, 0)`) and gives
  the Sendling back to the wallet it came from, last. With auto-relist (and the module not paused) it is listed
  again on the same terms instead (`previous`/`next` link the two), but only after a **full period**, never on the
  lister's own end, and never for a listing **reserved** for a Send ID or a squad (that Sendling goes back to the
  lister at the end: its one renter couldn't take the relisting anyway). The renter of that rental can't take the
  relisting (`RentalRetake`), so one renter can't end and retake for ever. A relisting keeps the Sendling in the
  rental escrow: it does **not** come back to the lister between renters, and two renters taking turns can keep it
  out for as long as auto-relist stays on. The lister controls that switch: `rentalSetAutoRelist(id, false)`
  (relayable, at any time, also while a rental runs) makes the next end give the Sendling back.
- **Extend.** The lister offers `extraPeriod` for a price (`rentalExtendOffer`, open until a time); the renter
  accepts by restating it (`rentalExtendAccept`), pays the price to the lister's wallet, and the module tells the
  Sendlings module the new end. The end may never be more than 30 days ahead.
- **Cancel.** The lister takes back a listing nobody took.
- **Its outfit.** Worn wardrobe items are escrowed and booked to the Sendling and travel with it (SENDLINGS.md,
  decision 4), so a rented Sendling keeps what it wore when listed and comes back wearing it (never a borrowed copy:
  one can't be listed wearing one). The renter can never
  change a rented Sendling's wardrobe: the wardrobe module enforces it (it acts only for the holder's Send ID, and
  during a rental the holder is the rental escrow). The renter plays the Sendling as it is.
- **Its Fuel stake.** Fuel is also the Sendling's SEND stake. While it sits in the rental escrow nobody can take
  Fuel out (the Sendlings module refuses an unfuel when no Send ID holds it), so the shares paid out of the Fuel
  earned during the rental never reach what it held before. What counts as rental income is decided by the rental's
  own window, **[the take, the period's end)**, never by the clock alone: a prize credited while the rental is in
  place but earned before its take or after its period (a Rally place is earned at the last second its board could
  change, its season's end minus one second) is Fuel for the holder, not rental income, even when it is claimed after
  the period but before anyone ends the rental. A rental taken in the very second a season ends doesn't share that
  season's places (they were final a second before). An extension moves only the window's end, never its start, so
  a prize earned inside the window stays the rental's after an extension. One earned during the rental and claimed
  after it ended is the holder's too (the rental has settled by then).

## Functions

| Function | Who | Notes |
|---|---|---|
| `rentalList(sendlingId, terms)` | the holder's wallet | Send Power `game.rental.list` once per Sendling and Send ID |
| `rentalCancel(id)` | the lister, **relayable** | open listings only; works while paused |
| `rentalTake(id, terms)` | a Send ID's wallet | restates every term; pays the upfront; Send Power `game.rental.take` once per rental |
| `rentalClaim(id)` | any party, **relayable** | works while paused |
| `rentalEnd(id)` | renter any time, lister after the period, anyone after the grace | works while paused; not relayable (an early end forfeits the upfront) |
| `rentalExtendOffer(id, extraPeriod, price, expiresAt)` | the lister, **relayable** | `extraPeriod` 0 withdraws (also while paused) |
| `rentalSetAutoRelist(id, on)` | the lister, **relayable** | an open listing or a running rental (an open listing's terms change with it, so a taker restating the old ones is refused); `RentalAutoRelistSet` |
| `rentalExtendAccept(id, extraPeriod, price)` | the renter's wallet | |
| `rentalCollect()` | a Send ID's wallet | shares held for it |
| `rentalSetConfig(maxLive, grace)` | owner | 1 to 25 rentals at once per Send ID; grace 1 hour to 7 days |
| `rentalAdminCancel(id)` | owner | open listings only, restores exactly what `rentalCancel` does |
| `rentalSweepStranded(id, to)` | owner | never a listed or rented Sendling, never owed SEND |
| views | anyone | `rentalCount`, `rentalGet`, `rentalOfSendling`, `rentalActiveCount`, `rentalActive`, `rentalsOf`, `rentalLiveOf`, `rentalOwedOf`, `rentalCanTake` (with a reason: 9 is the previous rental's renter), `rentalPending`, `rentalConfig` |

Events: `RentalListed` (with the terms and the listing it relists), `RentalCancelled` (by the lister or the owner),
`RentalTaken`, `RentalClaimed` (each share), `RentalOwed`, `RentalCollected`, `RentalEnded` (who, whether the Fuel
was settled, the relisting), `RentalExtendOffered`, `RentalExtended`, `RentalAutoRelistSet`, `RentalConfigSet`,
`RentalSwept`.

## The Sendlings module

Reached only through `ISendlings.sol` self-calls: `sendlingFuelEarnedOf` (view), `sendlingSetRenter` and
`sendlingFuelPay` (diamond-only hooks). It is required to list, take, claim and extend: without its hooks on the
diamond those revert with `RentalNoSendlingModule`, and a hook's own refusal (say, while that module is paused)
bubbles up as it is. Ending never needs it: when its hooks are not on the diamond at all, the end still gives the
Sendling back and says nothing was shared out (`RentalEnded.fuelSettled = false`). While the module is present but
refusing, an end reverts with its error and can be retried, so a renter's share is never left in a Sendling that
went back to its lister.

## Pause

`adminSetPaused("sendlings.rental")` stops listing, taking, accepting an extension and offering one. Cancelling,
claiming, ending, withdrawing an offer and collecting always work; an auto-relist while paused gives the Sendling
back instead.

## The upstream findings this closes

- Revenue attributed to the rental (the original split the whole escrow balance): a cursor of the Sendling's
  all-time Fuel, read when taken and advanced at each claim.
- A claim on a listing nobody took (it paid a borrower share to nobody): refused.
- An extension with no event: `RentalExtended`.
- An open rental listing surviving a sale of the item: the Sendling is in the escrow from the listing on, so no
  other module can sell it; an owner take-down restores exactly what the lister's cancel does.
- A borrow cap read from another contract: an owner-set, bounded cap.
