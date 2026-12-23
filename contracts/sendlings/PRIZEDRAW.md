# The Prize Draw (module `prizeDraw`)

The owner puts real prizes into a draw; Send IDs drop the Prize Tickets they **earned by playing** into its drum;
after the window a block hash nobody knew picks the winners. Part of the Sendlings group (SENDLINGS.md).

Module id `prizeDraw`, group "Sendlings", `optional` in `lib/world.json`. Facets `PrizeDrawFacet` (enter, commit,
settle, claim, and the earning hook), `PrizeDrawViewFacet`, `PrizeDrawAdminFacet` (owner), initialiser
`PrizeDrawInit.initPrizeDraw()`, storage `LibPrizeDraw` (ERC-7201 `send.sendlings.prizedraw`, pause and lock key
`sendlings.prizeDraw`). Tests: `test/sendlings/PrizeDraw.t.sol`, `test/sendlings/toybox-world.ts`. Seed:
`lib/seeds/prizeDraw.ts`. Play layer: `game/public/js/game/play/prizeDraw.js`.

## The owner's decision (2026-11-03)

**Tickets are only ever earned, never sold: no lottery.** There is no way to buy a ticket with SEND or ETH, and
tickets are counts per Send ID in this module, not ledger tokens: they can't be bought from someone else either.
They come from:
- **play**: other modules call the diamond-only `prizeDrawEarn(account, tickets, reason)` (ISendlings.sol
  `IPrizeDrawHooks`) by self-call; at most 5 a call and the owner's daily cap (10 by default, 1 to 50) per Send ID
  per UTC day; what is over is simply not paid;
- **the owner's grants**: at most 100 to a Send ID a call, 50 Send IDs a call, 5,000 tickets a UTC day in all.

## Functions

| Function | Who | What |
|---|---|---|
| `prizeDrawEnter(drawId, tickets)` | an active Send ID (`actor`, **relayable**) | While the window runs: spends the tickets into the draw (they are the draw's for good). The entry holds tickets `[first, first + n)`; a Send ID entering twice in a row extends its own entry. Send Power `game.prizeDraw.enter` (once per draw). |
| `prizeDrawCommit(drawId)` | anyone | Once the window closed with tickets in it: records the commit block. |
| `prizeDrawSettle(drawId)` | anyone, from the commit block + 2 | `seed = blockhash(commit + 1)`; past 256 blocks the draw re-arms from a fresh block instead (counted), and only the game's operator (the server's keeper, which does it automatically) or the diamond's owner may re-arm it (`PrizeDrawLapsed` for anyone else). After an outage of the keeper longer than 256 blocks the draw is therefore **re-rolled** with a new seed (entrants who saw the missed roll get that new roll too; they just can't trigger it). On the practice world the game server settles every due roll before it mines any visitor move, so a visitor's flood of moves can't make a roll lapse; on Robinhood Chain a lapse takes about 51 minutes without the keeper, and the server warns when settles fall behind (owner decision, audit S4 of 78d93b3 and #3 of f4d8199). |
| `prizeDrawCommitSecret(drawId, commitment)` | the game's operator or the owner, before the entries close, once | Fixes the draw's secret: `commitment = keccak256(abi.encode(drawId, secret))`. The draw then rolls at `prizeDrawReveal`; `prizeDrawSettle` only keeps the block hash for it (anyone, inside the 256 blocks) and never re-arms it. Three days after the entries closed (`revealBy`) a secret that never came no longer holds the draw: it settles from the kept hash, or as a draw without a secret. |
| `prizeDrawReveal(drawId, secret)` | anyone who holds the secret, from the commit block + 2 | `seed = keccak(secret, anchor, drawId)`: the anchor is the block hash after the commit (kept, or still readable); if it lapsed unkept the anchor is 0, so the seed is the secret's alone and a missed roll is never a second roll. |
| `prizeDrawClaim(drawId, prizes[], units[], to)` | the winner's Send ID (`actor`, **relayable** for items) | Up to 50 units a call, to `to`, a wallet linked to the Send ID. A SEND or ETH prize needs the winner's own wallet (`PrizeDrawWalletOnly` when relayed). Until claims close; open while paused. |
| `prizeDrawEarn(account, tickets, reason)` | **the diamond only**, never relayable | Tickets for play, within the per-call and daily caps. Stops while paused, and refuses every call while its selector is marked relayable (`PrizeDrawHookRelayable`: inside `rhRelay` the sender is the diamond too), as the Sendling's and the Wardrobe's hooks do. |
| `prizeDrawCreate(prizes[], startsAt, endsAt, claimDeadline)` | owner | Up to 20 prize lines `(id, amountEach, units)`, 500 units in all, of any ledger ids, moved from the owner's own balance into the escrow (a unique id is one unit of one). Entries from `startsAt` (0 = now, at most 90 days ahead) for an hour to 90 days; claims until a deadline a week to a year after the window. |
| `prizeDrawGrant(accounts[], tickets[], reason)` | owner | Bounded grants (above). |
| `prizeDrawSetEarnCap(perDay)` | owner | 1 to 50 tickets a Send ID a day from play. |
| `prizeDrawReclaim(drawId)` | owner | Back to the owner: a draw nobody entered, once its window closed; or every unclaimed unit once claims closed. The draw is closed for good. |
| `prizeDrawSweepStranded(id)` | owner | What reached the escrow outside any draw goes to the treasury. |
| `prizeDrawCount`, `prizeDrawGet`, `prizeDrawPrizes`, `prizeDrawTicketsOf`, `prizeDrawEnteredBy`, `prizeDrawWinnerOf`, `prizeDrawWinsOf`, `prizeDrawEntries`, `prizeDrawConfig`, `prizeDrawBooked` | view | Draws (with `entering`, `committable`, `settleable`, `reclaimable`), prize lines, a Send ID's tickets, entries in ticket order, the winner of any unit, a Send ID's wins, the limits, the books. |

## Who wins

Unit `n` of prize line `p` of draw `d` goes to ticket `LibRandom.fromSeed(seed, keccak(d, p, n), totalEntered)`,
that is `keccak(seed, keccak(d, p, n)) % totalEntered`, and the entry holding that ticket (a binary search of the
entries, which are in ticket order) is its winner. Units are independent: one ticket may win several. The seed is
the hash of the block after the commit, and the commit comes only after the window closed, so nobody entering knows
it and **nobody, the owner included, sets a number**: there is no owner-set random number and no oracle to point
elsewhere.

**Claims close** at the owner's deadline, or a week after the settle when that comes later, so a late settle never
leaves a winner without time to claim.

## The books and custody

The escrow (`LibLedger.escrow("sendlings.prizeDraw")`) holds exactly `booked[id]` of every prize id the draws still
owe. Every prize has a way out: to its winner, or back to the owner (a draw nobody entered; units unclaimed when
claims closed). Strays go to the treasury.

## Pause

Key `sendlings.prizeDraw`: entering, earning, new draws and grants stop for everyone, the owner included. Commits,
settles, claims and take-backs stay open, so a pause never traps a prize.

## Status

Tickets are paid through `prizeDrawEarn` by the sendling module (a 7-day pat streak) and the wardrobe (a set's first
completion on a Sendling), within the daily cap; the seed marks entering and claiming relayable and, on the
practice chain, opens one draw of 3 × 10,000 SEND so the draw can be played with the owner's grants.
