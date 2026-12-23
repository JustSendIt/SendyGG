# AirDrop Parties (module `party`)

A Send ID presses **🎉 Start AirDrop Party**, fills in how much SEND, how many drops and for how long, and the
SEND splits into equal drops that fall slowly from the sky over Sendy's Universe. Whoever reaches a drop first
catches it. A catch is credited to the catcher's Send ID in this module (its **AirDrop wallet**), and once that
wallet is worth the owner's floor (about $10) any wallet linked to the Send ID redeems it. Whatever nobody
caught goes back to the host.

Module id `party`, group "Sendy's Universe", facets `PartyFacet` (hosts, collectors, the game server),
`PartyViewFacet`, `PartyAdminFacet` (owner), initialiser `PartyInit.initParty()`, storage `LibParty` (ERC-7201
`send.party`, pause and lock key `party`). Tests: `test/party/Party.t.sol`. The server half is
`game/meta/party.mjs`; the client is `game/public/js/meta/party/`.

## The owner's decisions (2026-11-03)

1. **Custody on the diamond, not in server hot wallets.** The owner's first idea was a hot wallet per player held
   by the game server. The machine that runs the server had a stealer in 2024 and must never hold real funds,
   so the "hot wallet" is a balance per Send ID in this module: the host's SEND sits in the module's keyless
   escrow, a catch moves nothing but a number, and no key held by anyone can spend a player's AirDrop wallet.
2. **The $10 floor is checked on-chain against the pool price.** The chain has no USD price and no oracle is
   added (SendRH decision 2), so the floor is set in WETH, the way rhCalls sets its $1 and $20 floors: 0.0037
   WETH, $10 at $2,700 per ETH, owner-settable. The SEND it is compared against is valued at the credited
   average of the SEND/WETH v2 pair that rhCalls observes (below).
3. **Hosts:** any active Send ID; the founder of a live (or official) community may host in the community's
   name. The site's own communities (founder 0) are hosted by a moderator or the owner.
4. **SEND only for now.** The ledger holds SEND and ETH only (CLAUDE.md: no other token enters the diamond), so
   community tokens are not dropped. A community party drops SEND.

## Functions

| Function | Who | What |
|---|---|---|
| `partyStart(total, drops, perPlayer, startsAt, duration, community)` | a wallet linked to an active Send ID (never relayed) | Moves `total` of the caller's ledger SEND into the escrow as a new party: `drops` equal drops (`total / drops`, the remainder goes back at the close), falling from `startsAt` (0 = now; at most a day ahead) for `duration` seconds; one Send ID catches at most `perPlayer`. `community` 0 is the host's own. One open party per host. Hosting at least 1,000 SEND earns Send Power (`game.party.host`, once a day). A party set for later needs one of the 32 waiting slots (`PartyTooManyScheduled`). When all 64 open slots are taken, one party that may be closed is closed to make room (a finished one first; else one that started 30 minutes ago with no drop caught), its SEND back to its funder; with none, `PartyTooManyOpen`. A party set for later, and one with a drop caught, are never displaced. Starting costs a fee on top of `total`: a share of it at the owner's rate (`partyStartFee(total)`; 1% to begin with, 5% at most), taken once, here, in ledger SEND through `LibFees` to the fee sink (the treasury), with `PartyStartFeePaid` and `FeeCollected`. It is never refunded: a cancel, a close and a displaced party return the party's own SEND only. |
| `partyCancel(id)` | the host (any linked wallet) | Before the start only: all of it back to the funder. |
| `partyClose(id)` | anyone | Once the grace after the end is over (or every drop was caught): what nobody caught goes back to the funder. The game server sends it. While all 64 open slots are taken, also a party that started 30 minutes ago (`IDLE_CLOSE`) with no drop caught: nobody came, and a host is waiting. |
| `partyRedeem()` | a wallet linked to the Send ID (never relayed) | The whole AirDrop wallet to the calling wallet as ledger SEND, once it is worth the floor at a fresh credited price. The Ledger Bank's `ledgerWithdrawSend` takes it out as $SEND (the client sends both). With no usable price (no pair named, a stale or thin one), a wallet whose balance has waited 14 days (`REDEEM_ESCAPE`, `partyRedeemEscape`) redeems without the price and the floor. |
| `partyCollect(id, accounts[], drops[])` | an rhAccounts operator (the game server) | Credits drop `drops[i]` to Send ID `accounts[i]`, at most 64 a call, from the start until the grace ends. An entry that must not be credited is skipped with `PartyCollectSkipped(reason)`: taken (1), past the per-player cap (2), the host (3), no such Send ID (4), read-only (5). |
| `partySetConfig(maxDrops, maxDuration, minDrop, redeemFloor, maxPriceAge)` | owner | Limits for new parties (5 to 1,000 drops, 5 minutes to a day), the smallest drop, the floor in WETH wei, the oldest price reading accepted (1 to 24 hours). |
| `partySetStartFeeBps(bps)` | owner | What starting a party costs, in basis points of its SEND: 100 (1%) to begin with, 0 turns it off, 500 (5%) at most (`PartyFeeTooHigh`). A party pays the rate in force when it starts. Emits `PartyStartFeeSet`. Where the fee goes is the world's one fee sink (`AdminFacet.adminSetFeeSink`; the treasury until one is named). |
| `partySetPricePair(pair)` | owner | The SEND/WETH pair the floor is priced on: rhCalls must have registered it (any `rhObserve` does), so its factory is one the owner named and WETH is its other side. |
| `partyAdminCancel(id)` | owner | A party that has not started (a squatted slot): all of it back to its funder. |
| `partySweepStranded(to)` | owner | SEND that reached the escrow outside any party. Open parties and wallets are never touched. |
| `partyCount`, `partyGet`, `partyOpen`, `partyTaken`, `partyCollectedBy`, `partyHostedBy`, `partyWalletOf`, `partyPrice`, `partyWorth`, `partyCanHost`, `partyTotals`, `partyConfig` | view | The parties, the open ones (at most 64), which drops are taken (bitmap words), what a Send ID caught, its wallet and its worth, the price and why there is none, whether a Send ID may host, the books. |

Defaults (`PartyInit`): at most 500 drops, two hours, 1 SEND a drop; the floor 0.0037 WETH; a price no older
than three hours. Fixed: at least 5 drops, at least 5 minutes, 15 minutes of grace after the end, a start at
most a day ahead, 64 open parties at once, 64 collections a call.

## The price

`LibParty.price()` reads rhCalls' observation ring of the price pair (shared storage, read only; nothing here
calls out of the diamond). It takes the **newest observation's credited price**, `min(interval average, hour
average)`, and only when:

- the pair has at least two observations and the newest is **creditable** (an hour of history, an interval of
  at most two hours, no spike past three times the hour average);
- it is no older than `maxPriceAge` (three hours by default);
- the pool was worth at least rhCalls' liquidity floor (0.74 WETH, both sides) at that observation.

Otherwise the reason is given (`PRICE_*`: no pair, unobserved, not credited, stale, thin) and redeem waits. The
worth of an AirDrop wallet is `amount × credited / 2^112` wei of WETH. Why one block cannot move it is rhCalls'
argument (CALLS.md, "Why one block cannot move it"): trades in the observing second add no time to a v2
cumulative, a one-second pump weighs 1/900 of its interval and the credit takes the hour average's lower
value. `test_AOneSecondPumpDoesNotLiftAWalletPastTheFloor` holds a 100× pump for a second before an
observation and the wallet stays under the floor. Moving the credited price takes holding it for most of an
hour against arbitrage, in a pool past the floor, to redeem a wallet the per-player cap keeps small.

The game server observes the pair every 15 minutes while a party is open or any wallet holds SEND
(`rhObserveMany`, permissionless). On these chains the seed (`lib/seeds/party.ts`) makes a stand-in pair of
1,000,000,000 SEND against 10 WETH (1e-8 WETH a SEND: the floor is 370,000 SEND). On mainnet it is $SEND's own
Robinhood v2 pair against WETH.

## The trust model

- **The host's SEND** can only go to collectors (`partyCollect`) or back to the funder (`partyCancel`,
  `partyClose`, `partyAdminCancel`). The owner cannot take it (`partySweepStranded` touches only what is above
  `held + owed`).
- **An AirDrop wallet** can only be redeemed by a wallet linked to its Send ID, to that wallet. Not the
  operator, not the owner, not a relay.
- **The operator** (the game server) decides who caught what: it saw the move. It could credit drops to Send IDs
  that never reached them, but only from a running party, only up to its drops, only `perPlayer` to each Send
  ID, never to the host, and every credit is a public event the host can audit. That is the same trust the
  world's other pickups put in the server, bounded by the chain.
- **The books:** the escrow holds exactly `held + owed` (`partyTotals`), checked through whole parties in the
  tests.

## Anti-farming

- On-chain: the per-player cap the host sets, one party per host, no catching your own party, read-only Send IDs
  skipped, a floor before anything leaves the module.
- In the server (`game/meta/party.mjs`): a drop is picked up by walking over it (as a crystal shard is), checked
  against the moves the world already speed-checked and clamped, and four times a second against where each Send ID
  last stood (so one that lands on you is yours); a warp's or hello's landing never catches until a real step; guests never catch; drops appear at server-random spots
  where players recently walked (or the Launchpad plaza) and fall for about 28 s, so everyone sees them coming.

## Pause

Key `party`: new parties and collections stop. Cancelling, closing and redeeming stay open: a pause never traps
anyone's SEND.

## Status

- **Practice world:** built and played in fresh worlds. The module is `optional` in `lib/world.json`, so a save
  built before it keeps playing without it, and can be given it in place, without a reset: `PRACTICE_UPGRADE=party`
  at server start (`game/upgrade.mjs`; the procedure, the signer and the way back are in game/PUBLIC.md,
  "Upgrading a practice world in place").
- **Testnet:** goes with the testnet deploy, which waits on the owner's keystore key.
- **Mainnet:** not deployed; needs the owner's explicit go-ahead, like the rest of the world.
