# The Rarity Rally (module `rally`)

Each season of Season Hall's calendar, Sendlings race up three boards: **Shine**, **Friendship** and **XP**. The
owner funds a SEND pot; when the season ends the top places are paid **as Fuel into the Sendling**. Part of the
Sendlings group (SENDLINGS.md).

Module id `rally`, group "Sendlings", `optional` in `lib/world.json`, cut after Season Hall. Facets `RallyFacet`
(submit, claim, sweep, drop a sent-off place), `RallyViewFacet`, `RallyAdminFacet` (owner), initialiser `RallyInit.initRally()`, storage
`LibRally` (ERC-7201 `send.sendlings.rally`, pause and lock key `sendlings.rally`). Tests: `test/sendlings/Rally.t.sol`
(with the real Season Hall and a mock sendling module), `test/sendlings/toybox-world.ts`. Seed: `lib/seeds/rally.ts`.
Play layer: `game/public/js/game/play/rally.js`.

## Seasons

The Rally keeps no calendar of its own: it reads Season Hall's by self-call (`seasonNow`, `seasonInfo`), so season
`n` of the Rally is season `n` of the Hall. The init checks that Season Hall answers.

## Functions

| Function | Who | What |
|---|---|---|
| `rallySubmit(sendlingId)` | the Send ID that plays the Sendling now (`actor`, **relayable**) | Reads its Shine, Friendship and XP from the sendling module (`ISendlingView`) and records each non-zero score on the running season's board, keeping the Sendling's best. Refused for a Sendling that changed hands (the ledger's `movedAt`) less than a day ago, for a read-only Send ID, for one of the game's own Send IDs (`RallyHouseAccount`: only real players win), before Season Hall's genesis, and (clearly, `RallySendlingMissing`) while the sendling module isn't cut in. Send Power `game.rally.submit`: once per Sendling per day, at most 3 a day. |
| `rallyClaim(season, board, rank)` | anyone | After the season ends and within 60 days: pays the place's share into the Sendling there. The SEND moves to the sendling module's escrow (`LibLedger.escrow("sendlings.sendling")`) and `ISendlingHooks.sendlingFuelCreditEarned(id, amount, end - 1)` books it as Fuel earned at the last second the board could change (its season's end minus one second). That call is **required**: if the sendling module is missing or refuses, the claim reverts and waits. Open while paused. |
| `rallySweep(season)` | anyone | 60 days after the end: what is unclaimed (including empty places' shares) goes to the treasury; the pot closes for good. |
| `rallyDropSentOff(board, rank)` | anyone, **relayable** | While the season runs: takes the place of a Sendling that was sent off (a place that could never be paid) off the board; every place below moves up one (`RallyDropped`). |
| `rallyFund(season, amount)` | owner | Moves the owner's own ledger SEND into a season's pot, before that season ends (any later season too). |
| `rallySweepStranded(id)` | owner | What reached the escrow outside the pots goes to the treasury. |
| `rallyNow`, `rallySeason`, `rallyBoard`, `rallyStandingOf`, `rallyCanSubmit`, `rallyShare`, `rallyConfig`, `rallyShineCountsFrom` | view | The running season, any season's pot and boards, a Sendling's best, rank and share, whether (and why not) it may submit now, a place's share, the tables. |

## The boards

- Three boards per season, 25 places each. A submit records each score that beats the Sendling's own best on that
  board; a Sendling not on a board gets on by beating the 25th, who drops off.
- **Order:** the higher score; then whoever reached it first; then the lower Sendling id. Ranks never tie.
- After the season ends, submits go to the next season: a season's boards are final at its end.
- **Pass-around:** a Sendling that changed hands less than a day ago can't submit, so one Sendling can't be handed
  round to stack its holders' wardrobe bonuses onto the boards in one go.
- **What the Shine board counts** (audit S8 of 78d93b3): the Shine of what travels with the Sendling
  (`sendlingKeptShineOf`: its own pieces and Season items, never a borrowed copy), and only once what it wears has
  stayed unchanged **a week** (`OUTFIT_HOLD`, the wardrobe's `wardrobeStateOf` stamp; `rallyShineCountsFrom(id)` says
  when). Until then a submit records its Friendship and XP only. One top outfit, owned or borrowed, can't be put on
  Sendling after Sendling to fill the Shine board.
- **A sent-off Sendling** keeps no place: anyone drops it while the season runs (`rallyDropSentOff`), so its heir's place
  doesn't push other players off. A finished season's boards are final.

## The pot

- The owner funds it before the season ends, so every share is worked out from a total that can no longer change.
- **Split:** Shine 50 %, Friendship 25 %, XP 25 %. **Within a board** (Season Hall's pot table): #1–10 get 2,000;
  1,300; 1,000; 700; 600; 500; 450; 400; 350; 300 basis points, #11–25 get 160 each.
- **Paid as Fuel** into the Sendling at the place, whoever holds it when the claim is sent; never to a wallet. The claim
  says the prize was earned at the last second its board could change, the season's end minus one second
  (`sendlingFuelCreditEarned`). A rental in place shares it only when that second falls inside the rental's own window,
  [the take, the period's end): a rental taken at or after the season's end, or whose period ended before it (even if
  nobody has ended the rental yet when the claim lands), never shares it out with its renter; a place won during a
  rental and claimed after the rental ended is the holder's (contracts/sendlings/RENTAL.md).

## The books and custody

The escrow (`LibLedger.escrow("sendlings.rally")`) holds `held` SEND: every pot's funded minus claimed until it is
swept. Every pot has a way out: Fuel to its places, the rest to the treasury after 60 days. Strays go to the treasury.

## Pause

Key `sendlings.rally`: submitting and funding stop for everyone, the owner included. Claims and the sweep stay open,
so a pause never traps a pot.

## Status

Built and tested on the default profile with the real Season Hall and a mock sendling module. In a world without the
sendling module, submits and claims wait (revert clearly); the seed marks submitting relayable and, on the practice
chain, funds the running season's pot with 1,000,000 SEND.
