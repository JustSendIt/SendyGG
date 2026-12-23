# rhArcade: Rocket Run, the Rocket Riders board and Just Spin It

SendRH.com's arcade, rebuilt as facets of the Send diamond. Module id `rhArcade` (group "SendRH"), facets `RhArcadeFacet` and `RhArcadeViewFacet`, initialiser `RhArcadeInit.initRhArcade`, storage `LibRhArcade` (ERC-7201 `send.sendrh.arcade`, pause key `sendrh.arcade`). The spec is the live site's code (`~/Desktop/JustSendIt`, references below as `S` = `server.js`) and the owner's decision 3 in `DESIGN.md`: **live cash-out, sealed seed**.

## Retired (2026-12-13)

**Rocket Run has retired, by the owner's decision. Just Spin It plays on.** On every world the diamond's owner pauses the module (`adminSetPaused("sendrh.arcade", true)`; `lib/seeds/rocket.ts`, which a fresh deploy runs as a seed and a live one as part of its upgrade):

- **Nothing new.** `rhRocketLaunch` and `rhRocketBoard` refuse with `ModulePaused`, so no flight starts and no new boost can be earned. The game has no building, Menu entry, quest or season challenge for it, and the server queues no more seeds.
- **Nothing lost.** `rhRocketCashOut`, `rhRocketReveal` and `rhRocketClaim` don't check the pause, so a flight that was up at the time lands and is settled. A boost already won lasts out its 24 hours. Past flights, board lines and the points they earned stay on record and every view still answers.
- **Just Spin It** only reads pure functions (`rhSpin`, `rhSpinStops`, `rhSpinPaytable`), which have nothing to pause.

The rest of this page describes the module as it is on the diamond.

**Nothing at stake, ever** (Terms §31, §45). No arcade function is payable or moves SEND or ETH. Flights, boosts and board lines live in this module's storage. None of them is an ERC-6909 item, so none can be transferred or sold. Rocket Run pays only a Send Power boost, through `LibRhPoints.setArcadeBoost`, and that boost is soulbound. Just Spin It pays nothing at all.

## Functions

| Function | Who | What |
|---|---|---|
| `rhRocketCommit(bytes32[] hashes)` | operator | Queues 1 to 256 sealed seeds, each `keccak256(abi.encode(seed))`. Launches take them in order. |
| `rhRocketDiscard(count)` | operator or owner | Skips commitments that no flight has taken yet (a lost or leaked seed store). |
| `rhRocketLaunch(playerSalt)` | player, **relayable** | Today's flight, on the next commitment and the player's own random salt. One per account per UTC day, spent at takeoff. Refused while read-only or paused, while the account's last flight still climbs, and while the operator is behind on a reveal. |
| `rhRocketCashOut()` | player, **relayable** | Records the cash-out second of the account's flight. A read-only account may still land its flight, as on the site. |
| `rhRocketReveal(flightId, seed)` | operator | Settles the flight from its seed: a win or a bust, and for a win the boost. |
| `rhRocketClaim(flightId)` | anyone | After the reveal deadline: a cashed-out flight wins at its multiplier (a 24 h boost from the claim's block), and a flight never cashed out busts. |
| `rhRocketBoard(on, hint)` | player, **relayable** | Puts today's winning flight on the Rocket Riders board, or takes it off. 20 per 10 min. |
| `rhRocketBoardHide(day, account)` | moderator | Takes a line down. On today's board, the line stays off for the rest of the day. |
| `rhRocketSetRevealWindow(window)` | owner | Sets the reveal window, 2 min to 1 day (default 1 h). Each flight keeps the window it took off with. |
| `rhRocketFlight`, `rhArcadeState`, `rhRocketQueue`, `rhRocketCommitment`, `rhRocketFlightCount`, `rhRocketConfig` | view | Flights (with each one's `playerSalt`), a pilot's state (`/api/arcade/state`), and the seed queue. |
| `rhRocketBacklog()` | view | The oldest flight still waiting for a result, when its reveal is overdue, and whether launches are paused now. |
| `rhRocketCurve(sec)`, `rhRocketBoostFor(x)`, `rhRocketCrashFor(seed, playerSalt, account, flightId)`, `rhRocketCommitmentOf(seed)` | pure | The rules, so anyone can check a reveal. |
| `rhArcadeBoard(day)`, `rhArcadeBoardPage(day, after, count)`, `rhArcadeRiderOf(day, account)`, `rhArcadeBoardHint(day, flightId, from)` | view | The board: the top 20, paging, one line, and the insert hint. |
| `rhArcadeTotals(day)`, `rhArcadeToday()` | view | The hub's day totals: flights, cash-outs, best x, best boost, entrants and the top 3 riders. |
| `rhSpin(seed)`, `rhSpinStops(stops)`, `rhSpinPaytable()` | pure | Just Spin It. |

`day` is `block.timestamp / 1 days` (UTC). Multipliers are 1e18 fixed point (`1e18` = 1×). Boosts are in hundredths (`100` = 1×), as in `LibRhPoints`.

## The protocol

```
operator: rhRocketCommit([h1, h2, …])       h = keccak256(abi.encode(seed)), queued ahead of time
player:   rhRocketLaunch(playerSalt)        32 random bytes from the client; takes the next h;
                                            RhRocketLaunched(flightId, account, day, launchedAt, deadline, index, h, playerSalt)
player:   rhRocketCashOut()   (optional)    t = cash-out block time − launch block time, whole seconds, ≤ 65
operator: rhRocketReveal(flightId, seed)    right after a cash-out, or at launchedAt + crashSecond if none (the auto-end)
anyone:   rhRocketClaim(flightId)           only after `deadline` (launchedAt + reveal window), if no reveal landed
```

- **Crash point.** `u = uint256(keccak256(abi.encode(seed, playerSalt, account, flightId))) % 1e9`, then `crash = min(50×, 1e9 / (1e9 − u))`. The operator's seed was sealed before the launch; the player's salt is chosen at the launch (the client's `crypto.getRandomValues`). This is the site's `1/max(1e-9, 1−r)` on the same 1e9 grid as `crypto.randomInt(0, 1e9)` (`S` 19611-19612). So P(crash ≥ x) = 1/x exactly as on the site, with no house edge, and P(crash = 50×) = 2%.
- **The clock.** `x(t) = e^(0.06·t)`. Here `t` is whole seconds between block timestamps, so x moves in steps of e^0.06, +6.2% a second: 1.00, 1.06, 1.13, 1.20, … The 67 values for t = 0…66 are a table of `e^(0.06k)·1e18`, each rounded to the nearest unit. There are no floats and no runtime exp. Second 65 is 49.4×, the last that can beat a 50× crash. Second 66 is 52.5×, past every crash, so a cash-out after second 65 is refused (`RhRocketOver`).
- **Win or bust.** A cash-out at second t wins exactly when `x(t) < crash`. A cash-out at or after the crash is a bust (`S` 19647). No cash-out is a bust. The rocket blows at `crashSecond` = the first t with `x(t) ≥ crash`.
- **The reveal.**
  - After a cash-out, the reveal may come at once.
  - Without a cash-out, the reveal is refused before `launchedAt + crashSecond` (`RhRocketStillFlying`), because an early reveal would end a flight that was still climbing.
  - The operator must reveal within 120 s after second 66 (`launchedAt + 186`), or Rocket Run pauses (below).
  - A wrong seed reverts (`RhRocketWrongSeed`). A flight already settled reverts (`RhRocketNotOpen`).
  - After the deadline the reveal is refused (`RhRocketRevealClosed`), so the operator can never turn a late flight into a bust.
- **Timeouts.**
  - The deadline is `launchedAt + revealWindow`. The window defaults to 1 hour. The owner can set it from 2 minutes to 1 day, and each flight keeps the window it took off with.
  - After the deadline, `rhRocketClaim` settles in the player's favour. A cashed-out flight wins at its cash-out multiplier.
  - A flight never cashed out busts whatever the seed, since every crash comes by second 66.
- **The operator's health gate.** A launch is refused (`RhRocketOperatorBehind(flightId, overdueAt)`) while any flight is still waiting for its result 120 s past its second 66. Rocket Run pauses itself until the operator reveals it, or its deadline passes and anyone claims it (which counts in the player's favour, as decided). A pointer to the oldest unrevealed flight keeps the check bounded: each launch and each settle walks it past settled flights (at most 64 steps), and flights are numbered in launch order, so when the oldest open one is not overdue no later one is. `rhRocketBacklog()` shows it.
- **One flight in the air at a time.** A launch is refused (`RhRocketStillInAir`) while the account's last flight is under 66 seconds old and not cashed out. A cash-out always takes the account's last flight, so without this a flight launched at 23:59:30 would be stranded, still climbing, by the next day's launch at 00:00. The site's cash-out names its round, so the old flight stays cashable there.
- **The boost.**
  - A win earns `round(100 · (1 + (x−1)/4))`, capped at 500. On whole seconds the cap comes at 48 s (17.8×). On the site it comes at 17× (`S` 2354, 19651).
  - The boost lasts 24 h from when the result became final: the reveal's block, or the claim's block. A claim sent late still gets its full 24 h, so a withheld reveal never shortens the boost.
  - It goes into the points stack through `LibRhPoints.setArcadeBoost`, adding `boost − 1` like every other boost (`S` 2365-2389).
  - A boost of exactly 1× writes nothing. A bust leaves any running boost alone (`S` 19647-19649).

### Trust model

- **The operator can't change a crash point after the commit.**
  - Each flight's commitment is fixed at launch.
  - Only the preimage of that commitment settles it.
  - The crash is a pure function of (seed, playerSalt, account, flightId), which anyone can recompute with `rhRocketCrashFor`.
- **Withholding a reveal only helps the player.**
  - After the deadline the operator can no longer reveal.
  - The claim pays every cash-out as a win, with a full 24 h boost from the claim's block.
  - The worst the operator can do to a cashed-out player is make them wait out the window, and meanwhile Rocket Run is paused for everyone (the health gate), so withholding cannot go unnoticed.
- **The player can't see the crash early.** The seed exists only on the game server until the reveal. The commitment is a hash, and the chain stores no crash point while a flight is in the air.
- **The player's salt makes a wallet-signed launch immune.** Without it the crash was a function of (seed, account, flightId), all three known to the operator before the launch, and `rhRocketDiscard` let it move any committed seed to the head of the queue: it could pre-arrange a bust in the first second for a launch the player signed themselves (the fidelity review's F7). Now the crash also takes the salt the player's client picks at the launch. Robinhood Chain has no public mempool, so the operator never sees a wallet's launch, or its salt, before it is sequenced, and no seed it sealed can have been chosen for that flight.
- **Residual trust, the same as on the site today.**
  - The operator knows each crash point once the flight is launched, before the player does. That is exactly the server's position on SendRH.com.
  - It decides when to relay a launch and when to discard unused commitments, and a relayed launch carries the salt through the operator. So for a *relayed* launch it could, in principle, still wait for a seed it prefers for that salt and account. A player who doesn't trust that launches from their own wallet.
  - A relayed cash-out lands when the server sends it. A player who doesn't trust the relay can sign the cash-out with their own wallet.
  - The sequencer sets block timestamps (whole seconds) and orders transactions, as it does for every module.

## What the game server's operator must do

1. **Keep the queue ahead of launches.**
   - Generate a 32-byte random seed per flight, store it, and commit `keccak256(abi.encode(seed))` in batches of up to 256.
   - Top up whenever `rhRocketQueue().pending` falls below about a day's launches plus a margin, for example under 100 pending → commit 256.
   - A launch with an empty queue reverts `RhRocketNoSeed`.
   - Seeds are consumed in queue order. Map the index in `RhRocketLaunched` to the stored seed.
   - If the seed store is lost or leaks, `rhRocketDiscard(pending)` and commit fresh seeds. The owner can also discard.
2. **Reveal on time (the auto-end).**
   - On `RhRocketLaunched`, compute `rhRocketCrashFor(seed, playerSalt, account, flightId)` off-chain, with the salt from the event. That gives the crash and its second, `crashAt = launchedAt + crashSecond`.
   - On `RhRocketCashedOut`, reveal at once.
   - Otherwise never broadcast the reveal before the chain's latest block time has reached `crashAt`, and never send one whose gas estimation fails (an estimation run before `crashAt` fails with `RhRocketStillFlying`): estimate against the latest block, and send only once it passes. A reveal that reverts on-chain is never resent blindly. The page shows the crash from `RhRocketSettled`.
   - Reveal every flight within 186 s of its launch (second 66 plus 120 s of grace): past that, every launch is refused until you catch up (`RhRocketOperatorBehind`). Flights not revealed by their deadline (1 h by default) are claimable as wins.
3. **Relay the live taps.**
   - Relay `rhRocketCashOut` through `rhRelay(account, call)` the instant the player presses the button: no wallet pop-up, no confirmation step. That is the whole point of a live cash-out.
   - Do the same for `rhRocketLaunch(playerSalt)` and `rhRocketBoard`. The operator pays their gas. The client picks the salt (32 bytes from `crypto.getRandomValues`) and the server relays it unchanged.
   - Measured in a test with warm slots, before the 21k base cost: launch ≈ 64k, cash-out ≈ 7k, reveal with the boost written ≈ 61k.
   - The site's limits apply off-chain before relaying (`/start` 10 per 10 min). The board toggle's 20 per 10 min is also enforced on-chain.
4. **Board hints.**
   - `rhRocketBoard(true, hint)` walks at most 32 lines from `hint` (0 = from the top).
   - On a long board, read `rhArcadeBoardHint(day, flightId, 0)` first. If it returns `complete = false`, call it again from the returned hint, and pass the result.
   - A stale hint reverts `RhRocketBoardHint`. Read a fresh one and resend.
5. **The $100 holder proof.**
   - The site requires it before a member's flight (`blockReadOnly` → `needsHolderProof`, `S` 15264, 19595).
   - It is a USD fact (decision 2), so the chain can't check it. Members who launch from their own wallet are not gated by it on-chain.
   - The game server applies it to the launches it relays. SendRH.com keeps it.

## The rules: exact, or adapted

| Rule | Site | Here | |
|---|---|---|---|
| Growth, ceiling, crash roll | `e^(0.06t)`, 50×, `1/(1−r)` on a 1e9 grid (`S` 2335-2336, 19611) | same, from a sealed seed | exact |
| Time | server ms | whole seconds between blocks (+6.2% steps) | adapted: block time |
| Bust rule | `at ≥ crash_x` (`S` 19647) | `x(t) ≥ crash` | exact |
| 50× | crash capped at 50; reaching 50× is always a bust | same: second 65 = 49.4× is the last that can win | exact |
| Boost | `min(5, max(1, 1+(x−1)/4))`, rounded to 0.01 (`S` 2354, 19651) | same, in hundredths | exact (cap at 48 s, not 47.2 s) |
| Boost life | 24 h from the cash-out (`S` 19652) | 24 h from the result: the reveal (seconds after the cash-out) or the claim's block | adapted: the result is known at the reveal |
| One a day | per UTC day, spent at takeoff (`S` 19609, 19614) | same | exact |
| Resume, abandon TTL, lazy settle | `/start` resumes; 5 min TTL; settle on any read (`S` 19599-19608, 2346) | the flight sits in storage; past second 65 an uncashed flight is a certain bust (`over` in the view); a reveal or claim records it | adapted |
| A round across midnight | the cash-out names its round (`S` 19641-19644), so yesterday's flight stays cashable after today's starts | a launch waits while the last flight still climbs (under 66 s, not cashed out) | adapted: a cash-out takes the last flight |
| Crash roll | `crypto.randomInt` on the server | the operator's sealed seed and the player's salt | adapted: neither side alone picks it |
| Auto-end | `/api/arcade/watch` long-poll (`S` 19617-19638) | the operator's reveal at the crash second, `RhRocketSettled` | adapted |
| Who flies | signed-in, holder proof, not read-only | an account (`actor()`), not read-only; holder proof off-chain | adapted (decision 2) |
| Board | opt-in, cashed today, one line a member, x desc then earlier `ended_at`, top 20 + entrants, takedown holds all day (`S` 2483-2513, 19664-19678, 16653-16670) | same; a third tie-break by flight id; a sorted list with bounded inserts | exact |
| Board toggle | blocked when read-only, 20 per 10 min | same (`LibRhAccounts.rateLimit`, fixed 10-min buckets) | exact |
| Hub totals | flights, cashed, best x, best boost, top 3, entrants (`S` 12968-12985) | same per day (`rhArcadeTotals`); `boostedNow` is indexed from `RhRocketBoost` events | exact, minus `boostedNow` |
| Just Spin It | strip, reels 0/7/13, uniform stops, middle payline, first match pays (`P/slots.js` 51-90) | same; stops from `keccak256(seed, reel) % 20` | exact |

### The site's bugs: what was mirrored

- **Overwritten boost** (side finding 3). On the site a cash-out overwrites a still-running boost, even a higher one (`S` 19654), so a small win today can cancel yesterday's 5×. That makes a flight cost something, against "nothing at stake". Here **a flight can only add**:
  - a higher or equal live boost is kept (an equal one takes the later end);
  - a lower live boost, or an expired one, is replaced;
  - the flight still records the boost it earned, and `RhRocketBoost.applied` says whether it took the slot.
  - The trade-off: when the kept boost runs out first, the smaller boost's tail is not kept, because the stack has one arcade slot.
- **Unreachable TTL** (side finding 2). It is left out. The 65-second cash-out limit and the reveal deadline cover every case.
- **Export gap and the test's day key** (side findings 4 and 1). These are the site's own data export and test. Here every flight is public on-chain (`rhRocketFlight`) and the day is `block.timestamp / 1 days`.

## Just Spin It

- `rhSpin(seed)` is a `pure` function.
  - The game picks its own random `seed` (for example `crypto.getRandomValues`) and runs it as an `eth_call`. Each reel's stop is `keccak256(abi.encode(seed, reel)) % 20`.
  - Nothing is sent, stored or paid, so a spin stays free, unlimited, private and worthless, as on the site. The rules themselves are on-chain.
- The machine:
  - **Strip:** the site's 20 stops (🚀2 💎2 🔔3 🍇3 🍊3 🍋3 🍒4), on three reels turned by 0, 7 and 13.
  - **Paytable:** 🚀🚀🚀 1000, 💎💎💎 250, 🔔🔔🔔 100, 🍇🍇🍇 60, 🍊🍊🍊 40, 🍋🍋🍋 30, 🍒🍒🍒 25, any two 🚀 10, 🍒🍒 on reels 1-2 5, 🍒 on reel 1 2. Only the first match pays.
  - **Odds:** the tests enumerate all 8,000 outcomes, as the page does. The hits are 8 / 8 / 27 / 27 / 27 / 27 / 64 / 216 / 256 / 1264, and 1,924 outcomes win (1 in 4.16).
  - **Expected score:** 23,778 / 8,000 = 2.97 a spin.
- The score stays in the browser (localStorage `slots:v1`), never on-chain and never in points.
- Modulo bias in `% 20` is about 2⁻²⁵², so the site's rejection sampling isn't needed.

## Off-chain (the game server or the client)

- **Guest flights and the guest claim** (`S` 2411-2482, 19679-19787).
  - These run on cookies, IP and /48 caps, the 18+ cookie, and the 30-minute keep-my-flight claim.
  - None of that can be seen or enforced on-chain. Guest flights stay on the game server, with grey board lines that the page merges with the on-chain board.
  - A guest who signs up flies as an account from then on.
- **The $100 holder proof**, as above.
- **Rocketize** (a canvas editor), **Sendy's chat and brain** (an LLM and an index), and **cosmetics**: Sendy's reactions, sounds, the rocket cursor, matrix rain, the music player and the Hot Feed hype taps.
- **Notifications** (the cash-out 🚀 bell), indexed from `RhRocketSettled` and `RhRocketBoost`.
- **`boostedNow`** on the hub, indexed from `RhRocketBoost` and boost expiries.
- **Seeds.** They exist only in the game server until revealed. The operator key is testnet-only.

## What differs

- **Whole-second steps.** Cash-outs are quantised to `e^(0.06k)`. The boost cap arrives at 48 s, not 47.2 s.
- **The result arrives with the reveal,** usually a second after the cash-out. The board toggle needs the result (a won flight), as the site's needs `cashed_x`.
- **Missing reveals favour the player.** A flight whose reveal never comes is a win if it was cashed out. On the site the server decides on the spot.
- **On-chain history is permanent.** Board takedowns hide a line from the board, but the flight and its events stay on-chain. Account deletion cannot erase arcade history. The Privacy Policy's arcade lines need rewriting for the on-chain version.
- **Gas.** A wallet launch costs the player gas. Relayed taps are paid by the operator, so the game stays free to play. Whether gas paid to the network is "consideration" is a question the inventory leaves to the owner.
