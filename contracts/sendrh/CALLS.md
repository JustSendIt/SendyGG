# rhCalls: Send Calls and "Sent It"

SendRH.com's Send Calls, rebuilt as facets of the Send diamond. Module id `rhCalls` (group "SendRH"), facets `RhCallsFacet` (making a call), `RhCallsHopFacet` (Sent It and its settle), `RhCallsReactFacet` (reactions and comments on a Sent It), `RhCallsSettleFacet` (observations, settling a call, the owner's floors) and `RhCallsViewFacet`, initialiser `RhCallsInit.initRhCalls(weth, v2Factory)`, storage `LibRhCalls` (ERC-7201 `send.sendrh.calls`, pause and lock key `sendrh.calls`). The listed tokens are `LibRhTokens` (ERC-7201 `send.sendrh.tokens`), curated through rhCommunity. The spec is the live site's code (`~/Desktop/JustSendIt`, `S` = `server.js`) and the owner's decisions in `DESIGN.md`:

- **Words off-chain.** A call's note and a Sent It comment are salted hashes `keccak256(salt ‖ text)` with the declared UTF-8 length.
- **No USD.** Every dollar figure stays on SendRH.com.
- **Prices from the token's own pair.** The token's Robinhood Chain Uniswap-v2-style pair with WETH, through cumulative-price observations. That is a time-weighted average that one block cannot move. No oracle.

A call is permanent: nobody can edit or delete it. Nothing in this module is payable or moves SEND or ETH.

## Functions

| Function | Who | What |
|---|---|---|
| `rhCall(token, pair, noteHash, noteLen, squad, viewedDetail)` | account, **relayable** | Makes a Send Call on a **listed** `token` through its WETH `pair` (squad 0 = the public wall). Pays `send_call`. Posts the call through rhSocial when it is cut in. |
| `rhHop(callId)` | account, **relayable** | "Send It!" on a call (its token still listed). A repeat is a no-op. Returns whether it is the account's paying position on the token. Reads the Sender's holding: funded (hop_on) and a crew seat. |
| `rhHopReact(callId, hopper, kind)` | account, **relayable** | Toggles fire (1) or rocket (2) on a Sent It. |
| `rhHopComment(callId, hopper, textHash, textLen)` | account, **relayable** | Comments on a Sent It (1 to 1,200 UTF-8 bytes declared, the site's 300 code points). |
| `rhObserve(pair)` | anyone, no tip | Records the pair's cumulative prices (at most every 15 minutes; sooner reverts `RhCallsTooSoon`). The first sight registers the pair. |
| `rhObserveMany(pairs)` | anyone | The same for up to 32 pairs, skipping any observed in the last 15 minutes. Returns how many it recorded. |
| `rhSettleCall(id)` | anyone | Pays a call's X ladder and hold bonus for every observation since its last settlement (at most 96). |
| `rhSettleHop(callId, account)` | anyone | Reads the Sender's holding again, then pays a funded Sent It's hold bonus the same way. |
| `rhCallsSetFactory(factory, allowed)` | owner | Names (or retires) a v2 factory whose WETH pairs may be called. |
| `rhCallsSetFloors(minLiquidity, rugLiquidity, depthPerX)` | owner | The pool-value floors in wei of WETH, both sides of the pool. |
| `rhCallsSetHoldFloors(fundMin, crewMin)` | owner | What a Sender's holding must be worth, in wei of WETH at the pair's observed average: to count as funded (default 0.00037 WETH, $1) and to sit in the crew (default 0.0074 WETH, the site's $20). |
| `rhCallInfo`, `rhCallOf`, `rhCallsOf`, `rhCallsOfCount`, `rhCallCount`, `rhCallAllowance`, `rhCallGrade` | view | Calls with entry, Now, peak, Xs and grade; an account's calls; the daily allowance. |
| `rhHopInfo`, `rhHoppers`, `rhHopCount`, `rhHopPayingCall`, `rhHopReactions`, `rhHopCommentInfo`, `rhHopComments`, `rhHopCommentCount` | view | Sent Its (funded and crew as last read), their reactions and comment hashes. |
| `rhPairInfo`, `rhObservation`, `rhCallsConfig`, `rhCallsFactoryAllowed` | view | Pairs, their observation ring and the module's numbers. |

Prices are the token's in WETH as UQ112x112 (`price × 2^112`). Xs are WAD (`1e18` = 1x, so +100% = 1x as on the site, `callX` `S`:15357).

## Listed tokens: what replaces the site's protections

On the site a call needs a live Dexscreener price, a pool of $2,000 or more, and a caller who passed the $100 holder proof; the per-IP limits keep one person from running many callers, and a Sender only earns on a buy the site sees in the token's transfer history. A self-owned pool slips past every on-chain check without those: the security review's proof (F1) deployed a token, made its only pool, called it from three sybil accounts, walked the price up 64× with its own capital in steps no spike guard sees, collected the whole ladder and more than three days of the social budget for each, and pulled every wei back out.

None of the site's protections can live on-chain without an oracle (decision 2), so curation replaces them: `rhCall` and `rhHop` take only a token the owner or a moderator listed (`rhTokenSetListed`, served by rhCommunity, stored in LibRhTokens). A listed token is one people really hold and trade, so its price is not one wallet's to move. The init of rhCommunity lists the official $SEND; on the game's chains the seed lists the three test coins. Taking a token off the list stops new calls and Sent Its on it; calls already made keep settling. A quote asset (the module's WETH, a quote rhSocial prices pins in) is never listed.

## How prices are read

**Which pairs count.** A pair counts only if a factory the owner named made it. `factory.getPair(token0, token1)` must return the pair, so a look-alike contract is refused. It must also hold WETH on one side and the called token on the other. The init names the first factory (`$v2Factory`); on mainnet that is the site's `0x8bce…937f` (`S`:5878), with WETH `0x0Bd7…AD73` (`S`:5879).

**Observations.** `rhObserve` reads `getReserves`, `price0CumulativeLast` and `price1CumulativeLast`, and extrapolates them to the current second (Uniswap's `UniswapV2OracleLibrary`). It stores both cumulatives with the timestamp in a ring of 96 per pair, at least 15 minutes apart (24 hours at full cadence, the diamond's own TWAP spacing). Each observation also stores what it worked out:

- **The interval average:** the cumulative difference over the seconds since the previous observation. It is also the call's "Now".
- **The hour average:** from the newest observation at least an hour old (and at most three) to now. This stands in for the site's one-hour median of at least six samples (`CALL_MEDIAN_MS`, `CALL_MEDIAN_MIN`, `S`:15360).
- **The credited price:** min(interval average, hour average). This is the site's `min(spot, median)` (`S`:15641-15645).
- **Creditable:** an hour average exists, the interval is at most 2 hours, and it is not a spike, meaning the interval ran no more than 3× the hour average (`PRICE_MAX_SPIKE`, `S`:13120).
- **The pool value** in WETH, both sides: `2·√(k·price)` at the interval average, with the smaller k of the interval's two ends. Swaps only grow k. The value falls only when liquidity is withdrawn or the price falls.

**Why one block cannot move it.** Trades in the current second add no time to a v2 cumulative. Reserves that changed in the observing second are not trusted either: the previous observation's k is carried (flag `OBS_CARRIED_K`). So a flash swap or flash liquidity around an observation changes nothing. A pump held for one second before an observation weighs 1/900 of its interval, then counts again inside the hour average, and the credit takes the smaller of the two. The test `test_AOneBlockPumpDoesNotPay` holds the price 100× for one second, and nothing is paid. The cost of moving a credited price is holding it for most of an hour against arbitrage. That is the usual TWAP guarantee, and it is why the liquidity floor and the depth cap stay.

**The entry.** The site's entry is the live price at the moment of the call. Here a call stores the token's cumulative price at that moment, and the entry is the average from then to the first observation at least 15 minutes later. "A call cannot settle until two observations a minimum period apart exist": the call's own anchor and that observation. A forward window means a pump or a dump just before calling does not set the entry. It also means a token that has just run cannot be called at a stale low average.

Suppose nobody settles the call until that observation has left the ring (24 hours). The oldest later observation then closes the window, and the entry is the higher of the long average and that interval's own average (`late` in `RhCallEntry`). Waiting never lowers an entry. A Sent It's entry works the same way, from the moment it Sent It. The site uses the call's last refreshed price (`S`:18205).

`rhCall` and `rhHop` record an observation themselves when one is due, so a call on a never-observed pair starts its history at once. Crediting needs an hour of it.

## Settlement

The site re-prices 450 calls every 45 seconds (`refreshCalls`, `S`:15586-15720). On chain that would cost about $1,960 a day and grow with every call. Here observations are per pair and shared. Each call or Sent It is walked forward lazily when anyone settles it, one observation interval at a time, each interval being one site refresh. Each interval does three things:

1. **Peak.** When the pool is past the floor, the peak is the highest raw interval average. Like the site's peak, it is not median- or spike-guarded (`S`:15682).
2. **Hold bonus,** only on a creditable interval. See below.
3. **X ladder,** only on a creditable interval. The level must be sustained across two observations: `min(previous interval average, credited price)` (`S`:15688-15690). It is capped at 50x and at the depth cap. Every new whole X up to it pays rung `m` = 170 + 17 × (m − 1) (`S`:2306, 15414, 15697) with ref `callx:<callId>:<m>`, out of the ladder's 30% slice (221,288) of the call's budget.

An observation that has left the ring is skipped, never back-paid, as the site never back-pays an unobserved gap. One settlement walks at most 96 intervals.

### The hold curve and its approximation

The site per refresh (`accrueHold`, `S`:15433-15443):
`holdX += min(Δt hours, 0.5) × min(X, 50)` while X > 0, then
`owed = min(750,000, 2 × holdX^1.5 × crew)`, paid as one event once `owed − paid ≥ 20`.

Here the same formula runs once per observation interval:

- **Δt** is the interval's own length, at most 30 minutes (`HOLD_DT_CAP_H`). At the 15-minute cadence the cap never binds. With observations an hour apart, each credits 30 minutes, exactly as the site credits a long gap.
- **X** is the interval's credited price against the entry, capped at the depth cap and at 50 (`gainWad`). The site uses the price at the end of the gap. Here it is the time-weighted price over the gap, capped at the hour average, so the integral is `Σ min(interval, 0.5 h) × min(TWAP-X, depth, 50)`. That is the approximation the inventory proposed (C4).
- **Payment.** Each interval that owes 20 or more pays it as one `call_hold` (or `hop_hold`) event, with the boost stack at settlement time, so lazy settlement makes as many payouts as the site's refreshes would have. `holdPaid` advances only when the credit landed or the budget is spent (`S`:15670-15680).
- **Crew.** `1 + 0.1` per crew Sender in profit from their own entry, at most 3× (`S`:15423-15432). It is counted once per settlement, at the newest observation's credited price, and applied to every interval of that settlement. The site counts it on every refresh.
  - The site counts a Sender only with at least $20 in the token (`CREW_MIN_SPEND_USD`). Here the crew is 32 seats, each held by a paying Sender whose holding is worth the crew minimum in WETH at the pair's observed average (0.0074 WETH by default: the site's $20 at $2,700/ETH, owner-settable).
  - Each seat's holding is read again at the caller's settle: worth less than the minimum, the Sender gives the seat up; unreadable, it is not counted this time.
  - The seats refill: a Sender worth the minimum takes a free seat when it Sends It, or at its own settle (`rhSettleHop`, anyone).
- **The Sender's hold** pays only a paying Sent It whose Sender is funded when the settle reads it. It has no crew factor (`S`:15705-15714).
  - **Funded** is read, not remembered: `rhSettleHop` first sums the token over the Sender's linked wallets and values it at the pair's newest observed average. Worth less than the funded minimum (0.00037 WETH by default, $1), the Sent It is not funded and the intervals since the last settle pass and pay nothing (never back-paid). Worth it, the Sent It is funded.
  - A Sent It made before buying earns once the Sender holds. As the site's spend refresh, the first settle that finds it funded credits only the newest interval (the site's next creditable refresh credits at most 30 minutes of the gap), then it earns as any other. `hop_on` is paid only at the Sent It, as on the site.
  - An unreadable holding decides nothing: the settle changes nothing.
  - The site skips non-creditable refreshes for Senders without moving `last_check`, so the next creditable refresh credits up to 30 minutes of the gap. Here a non-creditable interval credits nothing, as it does for the caller.
  - **What a read cannot see:** the chain has no history of a balance between settles. A Sender who sells and buys back between two settles is paid as if it held; one whose bag is borrowed for the settle's own transaction (a flash loan) passes the read, at the lender's fee each time. The site's "bought" half (`min(bought, held)`) needs transfer history and stays SendRH.com's.

Fixed-point details: `holdX` is WAD hour·X, `holdX^1.5 = holdX · √(holdX · 1e18) / 1e18`, and the owed amount is floored. The site uses floats; the difference is below one point. The tests replay the curve independently over the observations (`refAccrue`, `refOwed` in `RhCallsFixture`).

### Budgets (`S`:15380-15401)

- **A call's lifetime budget** is 737,627 (xpForLevel(70)), and a Sender's is 184,407.
- **Any one payout** is at most a tenth of the budget (`callHeadroom`).
- **The opening award** is at most 10× its base after the boost stack (`OPEN_STACK_MAX`).
- **The ladder** is at most 30% of the budget, which leaves the rest for holding.
- **Bonuses add** (`addBonus`). With the size factor fixed at 1, crew is the only one.

## The rules, rule by rule

| Site rule (`S` = server.js) | Here |
|---|---|
| Sign-in, `blockReadOnly` (17950-17951) | **Exact** for the sanction: `activeActor()`. The holder-proof half ($100 of $SEND, `needsHolderProof`) is a USD rule: **SendRH.com only**. |
| `holdWatchTick` probation re-check (17952) | rhAccounts' business (`rhProbationCheck`). |
| 10 calls / 10 min (17953) | **Exact**, as `LibRhAccounts.rateLimit` fixed windows (key `call`). It cannot bind under a 5-a-day allowance. |
| Token `^0x[0-9a-f]{40}$`; base asset refused; no pair refused (17956, 17981) | **Exact**: the zero address, WETH (`RhCallsBaseAsset`), and any pair that is not the named factory's WETH pair of the token. **Differs:** the site also accepts USDG pairs, which price in dollars, so they are left out. **Added:** the token must be listed (`RhTokenNotListed`), the curation that stands in for the price, liquidity and holder checks below (see "Listed tokens"). |
| Squad: must exist and the caller be a verified member (17960-17965) | **Exact** through rhCommunity's `rhSquadCanCall`. Refused until the diamond serves the squad hooks. |
| One call per (caller, token, squad), re-checked under the lock (17966, 18017) | **Exact** (`callOf`; a transaction is atomic). |
| Daily allowance: earned 5 in [1, 5], judged at most once a day on matured calls (a day old, or dead) not yet scored: +1 if one peaked at ≥ 1x, else −1 (2896-2916) | **Exact.** A call is judged on the peak its **last settlement** recorded, so settle your calls before calling again. A call whose entry never closed (its pair was never observed again) is judged a dud; the site always has an entry. |
| × 2^diamondLevel (2919-2928, identity C7) | The Diamond level is Diamond Hands, **SendRH.com only** (decision 2), so the boost is 1 here (`rhCallAllowance.diamondLevel` = 0). |
| Rolling 24 h window and the time the next slot frees (2924-2928) | **Differs** (the owner, 2026-12-13): the calls of the UTC day count, and the whole allowance is back at 00:00 UTC (`resetAt`). The earned limit is judged at most once a UTC day too. |
| A live price, ≤ 90 s old (17979) | **Adapted:** the pair must hold reserves (`RhCallsNoPrice`); the entry is the forward TWAP above. |
| Not your own token: deployer or `owner()` is a linked wallet (17984, `isTokenDev`) | **`owner()` exact**, read with a gas-capped static call that never reverts. **The deployer cannot be read on chain** (no history): dropped. |
| Liquidity ≥ $2,000 (`MIN_CALL_LIQ`, 17986) | **Restated in WETH:** pool value (both sides) ≥ 0.74 WETH at $2,700/ETH, owner-settable. Checked on the spot reserves at the call (a flash deposit to pass it only gets the call rugged), and on every interval before crediting. |
| Note ≤ 280 characters; empty → the default "Called $SYM, Just Send It." note (17997-17998) | **Hash + length** (≤ 840 UTF-8 bytes). The game hashes the default note when the caller wrote none; a zero hash is refused. |
| `shareWallet` opt-in; `DELETE /api/calls/:id/wallet` (17996, 18080-18088) | **Moot (C6).** On chain an account's wallets are public in rhAccounts. Nothing is stored. |
| Send size `sizeMult = clamp(spend$/100, 1, 100)` (6390-6397) | **Size is 1.** It is a USD figure from transfer history (decision 2). |
| `no_dyor` from `viewedDetail` (18003) | **Exact** (calldata flag, client-asserted as on the site). |
| The call row + its widget post (private in a squad), in one transaction (18006-18024) | **Exact** when rhSocial is cut in: `rhSocialModulePost(author, RH_POST_CALL, callId, space, noteHash, noteLen)`, squad calls in the squad's space. Without rhSocial, `postId` is 0. |
| Opening award `round(120 × size)`, ≤ min(headroom, 10× base), ref `callopen:<uid>:<token>`, race base 120 (18025-18034) | **Exact** (size 1). Squad: flat squad XP, ref `callopen:<uid>:<token>:sq<squad>`. |
| Community XP 40 + conviction 30 on a live community's token by a qualified member, never a squad call (18036-18043) | **Exact** through rhCommunity's `rhCommunityOnCall(token, caller, callId)` (optional hook). |
| `scanWriteAction`, same-IP sybil ring (18044, 18047-18057) | **Cannot be on chain** (M4, M5): no IPs; the scanner is the game server's. |
| Spam trap: allowance ≥ 3 used up inside 1 h → `flagUser` (18059-18067) | **Exact for a wallet's own calls**: rhAccounts serves `rhFlagAccount(account, reason)` and strikes on its ladder; `RhCallSpam(account, flagged)` says whether a strike landed. **Differs:** a call the operator relayed is never struck, only flagged for a moderator (`RhFlagForReview`), so the game server gains no strike power; and a protected account (the owner's, a moderator's) is only flagged too. |
| Wall-alert fan-out, notifications (18068-18078) | Off-chain (indexed from events). |
| Tracking cadence: 45 s sweeps of 450 calls (15586-15721) | **Adapted:** lazy settlement over 15-minute observations (above). |
| Dead only on a definitive unpriced answer (15605-15636) | **Adapted:** a pool with an empty side cannot be observed: the pair is dead (`RhCallPairDead`) until it holds again. (A Uniswap v2 pool keeps its minimum liquidity, so in practice a rug is caught by the rug floor.) |
| Credit `min(spot, median of ≥ 6 samples in the last hour)`; nothing while < $2,000, while spot > 3× median, or before a median exists (15621-15647) | **Adapted:** `min(interval TWAP, hour TWAP)`, with the same three pauses (pool value floor, 3× spike, no hour yet). A TWAP is a mean, not a median, so it follows a sustained move a little sooner: half an hour at 3× credits 2× here. |
| Depth cap: one X per $500 of liquidity (15359, 15647) | **Restated in WETH:** one X per 0.185 WETH of pool value, owner-settable. |
| Rug: live liquidity < $100 → `rugged` once, earned limit −2 (floor 1) (15361-15362, 15648-15655) | **Exact**, with the floor in WETH (0.037), read on the pool as it stands at the observation (its own k), so liquidity added to a thin pool is no rug. The pair keeps the time of its last rug reading, so a call is rugged even if nobody settles it before the observation leaves the ring. `rhCallInfo.rugged` reads that reading at once, and the penalty is charged before the caller's next call judges the allowance (the calls not yet judged, at most 32), as the site's sweep docks it within a refresh; a settle charges it too, never twice. |
| Peak on the raw price while liquid (15682) | **Adapted:** the raw interval average. |
| X ladder (15688-15702) | **Exact** on observation intervals (above). |
| Hold bonus, crew, budgets (15363-15443, 15656-15716) | **Approximated** on observation intervals (above). |
| Crew: Senders in profit with ≥ $20 in (`CREW_MIN_SPEND_USD`) | **Restated in WETH:** a crew seat needs a holding worth 0.0074 WETH at the pair's observed average, read when the Sender Sends It and again at every settle; 32 seats that refill (above). |
| Grade S ≥ 20, A ≥ 10, B ≥ 5, C ≥ 2, D ≥ 0.5, E ≥ 0 (15449-15457) | **Exact** (`rhCallGrade`, `rhCallInfo.grade`). |
| Leaderboard (24h…all, `entry_liq ≥ $2,000`, top 25), profile stats (15723-15747) | **Indexer** over `RhCallMade` / `RhCallSettled` / `RhCallEntry`. The per-call numbers are in `rhCallInfo`. `entry_liq` in USD stays on the site. |
| Sent It: `blockReadOnly`, 40 / 10 min, squad members only, not your own call, repeat = no-op (18175-18185) | **Exact** (rate key `hop`). |
| One paying position per token across all calls, decided under the lock (18185-18209) | **Exact** (`payingHop[account][token]`; atomic). |
| Hop award `round(30 × size)` only if spend > 0, ≤ min(headroom, 10× base), ref `hop:<uid>:<callId>`; squad → squad XP (18210-18215) | **Size 1.** "Spend > 0" becomes **funded**: the Sender's linked wallets hold the token worth at least the funded minimum (0.00037 WETH) at the pair's observed average when it Sends It (`balanceOf` over the wallets, gas-capped). That is the half of the site's `min(bought, held)` the chain can read; bought-from-the-pool needs transfer history. Dust is no position: the security review's proof (F4) funded five sybil Senders with one wei passed from wallet to wallet. A pair with no interval average yet (its first 15 minutes) values nothing, so a Sent It there is funded at its first settle and earns the hold, not `hop_on`. |
| "Someone Sent It" bell with the rounded amount (18216) | Off-chain, from `RhHopped`; no amount. |
| Senders list: $ in, held, sold, PNL X, hold time, Diamond level, ranking `holderScore`, and the 5-minute spend refresh of the newest 30 (C8, 15477-15540) | **SendRH.com / indexer.** On chain: `rhHoppers`, and per Sender `rhHopInfo` (paying, funded, entry, X now, hold, points, fire and rocket counts, comments). Every dollar column, the ranking (it weighs $ in) and the spend refresh (it re-reads transfer history) stay on the site. |
| Reactions on a Sent It: shared `react` bucket 60 / 10 min, squad members only, Sender must be on the call, rocket else fire, toggle; `react_give` 6 once per (call, Sender, reactor, kind), `react_get` 9 once per (call, Sender, reactor), none for your own, none to a Sender who left the squad (18110-18156) | **Exact.** The kind must be 1 or 2 (no other value maps to fire). The bucket is shared with rhSocial's post reactions. |
| Comments on a Sent It: shared `cmt` bucket 25 / 10 min, 300 code points, empty refused, `comment` 24, ref `hopcomment:<id>` (18157-18174) | **Hash + length** (1 to 1,200 bytes); the content store checks the 300 code points. The newest-100 page and muted authors are the server's. |
| Takedowns, deletion cascades (M2, M7) | Off-chain: moderators delete the words; the hashes stay. |
| Chart markers (C11) | **SendRH.com / indexer** over the events (they are priced in USD and clustered per candle). |
| Market caps (`entry_mc`, `cur_mc`), the call-time snapshot | **SendRH.com only.** |

Refs are the site's ref strings as hashes: `ref(tag, …) = keccak256(abi.encode(tag, …))` with the tags `callopen`, `callopen:sq`, `hop`, `callx`, `hopreact`, `hopreactget`, `hopcomment`, and Send IDs as the uids.

## Hooks into other SendRH modules

rhCalls calls these as self-calls only when the diamond serves the selector (`RhCallsHooks.t.sol` pins them to the facets that serve them):

| Hook | Module | Use |
|---|---|---|
| `rhSquadCanCall(sid, account)` | rhCommunity | Making a squad call. |
| `IRhSpaces.rhSpaceCanRead(rhSpaceId(SQUAD, sid), account)` | rhCommunity | `canReadSquad` for Sent It, reactions and comments on a squad call, and whether a Sender is still inside for `react_get`. |
| `rhSquadCredit(sid, account, amount, ref)` | rhCommunity | All of a squad call's points (opening, ladder, hold, Sent It awards), flat. |
| `rhCommunityOnCall(token, caller, callId)` | rhCommunity | K5 credit for a public call (optional). |
| `rhSocialModulePost(author, 3, callId, space, noteHash, noteLen)` | rhSocial | The call's permanent post (optional). A paused rhSocial refuses calls. |
| `rhFlagAccount(account, reason)` | rhAccounts | The spam trap's strike, served by RhModerationFacet (pinned in `RhCallsHooks.t.sol`). Returns whether it struck: never inside a relay, never a protected account. |

## Running it in the game

- **Init args** `["$weth", "$v2Factory"]`: the chain's WETH and the first v2 factory. On mainnet these are WETH `0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73` and the factory `0x8bceaa40b9acdfaedf85adf4ff01f5ad6517937f`. On testnet use the MockV2Factory and a WETH stand-in (a TestMemeToken), or the real testnet WETH if it exists. The factory may be the zero address, and `rhCallsSetFactory` names factories later.
- **Observation cadence.** Every 15 minutes, call `rhObserveMany` with up to 32 pairs, for every pair with a call that is still earning. The game server or any keeper can do it, and it costs no tip. Calls and Sent Its observe their own pair when one is due. A cadence slower than 15 minutes loses resolution. Slower than 30 minutes loses hold time (the 30-minute cap). Slower than 2 hours stops crediting.
- **Settlement.** Settle each active call and each paying Sent It at least once a day, before the ring forgets its observations; hourly is plenty. A Sent It's settle is also what reads its Sender's holding: it funds a Sender who bought after Sending It, ends the pay of one who sold, and fills a free crew seat. A caller settles their own calls before calling again (the daily judgement reads the last settled peak).
- **Which week a late payout counts in.** A payout counts in the Biggest Sender race (and in the day's caps) of the moment the settle pays it, not the moment of the interval it pays for: the chain's `award` stamps the block's time, as the site's sweep stamps its own. An interval of Sunday settled on Monday counts in Monday's week. Settling at least hourly keeps the difference to the last hour of a week.
- **Squad calls while rhCommunity is paused.** A squad's credit pays nothing while that module is paused. The hold bonus is retried at the next settle (its owed amount stays unpaid), and the X ladder waits: no rung passes `awardedX` until the module is back, so no rung is skipped.
- **Floors.** The defaults are the site's dollar floors at $2,700/ETH. On testnet, seed pools of at least 0.37 WETH a side, or lower the floors with `rhCallsSetFloors`.
- **Testnet scaffolding** (`contracts/testnet/MockV2Pair.sol`, `TestMemeToken.sol`, never in `lib/world.json`):
  - **Deploy:** one WETH stand-in, a MockV2Factory, and a few TestMemeTokens. Create each token's pair with `createPair(token, weth)` and seed it with `addLiquidity`, for example 10 WETH against 10,000,000 tokens: a 20-WETH pool, room for 108 creditable Xs.
  - **Trading:** players trade with `swapExactIn` (approve the pair first), so prices really move. A `sync` after a donation moves them too.
  - **Pair the factory with the init:** pass the factory as `$v2Factory`, or name it later with `rhCallsSetFactory`.

## Gas (default build, no optimizer; Robinhood Chain ≈ 0.021 gwei)

| Action | Gas |
|---|---|
| `rhObserve` | about 190,000 while the ring is filling (five fresh slots). Less once it wraps. |
| `rhCall` | about 720,000, with the real rhSocial post and rhPoints award. |
| `rhSettleCall` | about 46,000 with nothing new, and about 235,000 for 12 flat intervals. Each payout adds an award. |

Observing one pair every 15 minutes is about 18M gas a day, roughly $1 a day at $2,700/ETH. The site's sweep estimate was $1,960 a day.
