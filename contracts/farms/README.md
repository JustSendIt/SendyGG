# Send Farms: the DeFi modules

Nineteen modules of the Send diamond that deal only in SEND and ETH:

- the SEND/ETH market and its price oracle;
- referrals, revenue for stakers, protocol-owned liquidity and the fee router;
- veSEND staking, LP farms, gauge votes, bribes, grants and meme bounties;
- NFT drops, premium days, the SEND sale curve and lighthouse ladders;
- NFT pools, NFT loans and on-chain token cards.

Each module is cut into the diamond as its own facets (see `lib/world.json`). The code is adapted from MIT-licensed sources; their notice is in [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).

## The rules every module follows

- **SEND is the only token.** Everything is priced, rewarded and staked in $SEND: the real token on Robinhood Chain (`0xa40a9C0e2E9bf7a3b9deb9ebed2b59E77d01e105`), or a stand-in locally. ETH is the native coin. Positions, LP shares and NFTs are ledger items, not tokens.
- **The diamond never mints SEND.** Rewards come from SEND that someone paid in.
- **One ledger.** Every module moves value with `LibLedger` (ERC-6909 inside the diamond). Only `LedgerFacet` deposits and withdrawals call out of the diamond.
- **Each module is self-contained:**
  - its own storage (ERC-7201 `send.farms.<module>`);
  - function names prefixed with the module id;
  - its own escrow account and pause key (`farms.<module>`);
  - a reentrancy lock (`Guarded`).
- **Modules talk to each other only through external self-calls on the diamond** (`IVotingPower`, `ISendAmm`).
- **The diamond's two-step owner replaces every admin contract and timelock.** Owner setters take effect at once and are bounded by named caps.

## Modules

| Module | Facets | What it is |
|---|---|---|
| `amm` | AmmFacet, AmmViewFacet, AmmAdminFacet | The SEND/ETH pool: swaps, liquidity, LP shares as ledger items |
| `twap` | TwapFacet | Keeper-fed snapshots and time-weighted prices of the pool |
| `referral` | ReferralFacet | Name a referrer; referrers earn a share of swap fees |
| `revenue` | RevenueFacet | Protocol ETH shared with veSEND holders, epoch by epoch |
| `pol` | PolFacet, PolAdminFacet | Protocol-owned liquidity: buys SEND and adds it to the pool |
| `feeRouter` | FeeRouterFacet, FeeRouterAdminFacet | Swaps through the router; fees split to stakers, POL and treasury |
| `staking` | StakingFacet, StakingExitFacet, StakingAdminFacet, StakingViewFacet | Lock SEND for veSEND; a deposited hero boosts a position |
| `farm` | FarmFacet, FarmAdminFacet, FarmViewFacet | Stake LP shares, earn SEND, boosted by veSEND |
| `gauge` | GaugeFacet, GaugeViewFacet | veSEND votes (open or sealed) on how the farms share emissions |
| `bribe` | BribeFacet, BribeAdminFacet, BribeViewFacet | Pay voters to back a farm; voters claim their share |
| `grant` | GrantFacet, GrantPayFacet, GrantViewFacet | Grants paid in milestones, decided by veSEND |
| `bounty` | BountyFacet, BountyViewFacet | A reward for the best meme, voted by veSEND |
| `premium` | PremiumFacet, PremiumViewFacet | Premium days for SEND or ETH, or a locked pass |
| `drop` | DropFacet, DropAdminFacet, DropViewFacet | NFT collections: allowlist and public mints, reveal |
| `curve` | CurveFacet, CurveViewFacet | Treasury SEND sold along a curve until it joins the pool |
| `ladder` | LadderFacet, LadderViewFacet | SEND locks from 7 days to 4 years for a weighted share of a pot |
| `nftPool` | NftPoolFacet, NftPoolManageFacet, NftPoolViewFacet | Pools that buy and sell heroes, gear and drops along a price curve (never a Sendling or its collection: one spot price can't cover its Fuel, pocket and outfit) |
| `nftLoan` | NftLoanFacet, NftLoanAdminFacet, NftLoanViewFacet | Borrow ETH against a ledger NFT; repay before the deadline (an offer on the Sendling collection names one Sendling and pins what travels with it, `sendlingTravelHashOf`; never collection-wide) |
| `uri` | UriFacet, UriCardFacet | An on-chain SVG card and JSON metadata for every ledger id |
| `farmTools` (optional) | FarmToolsFacet | Newer moves on the modules above: stretch a running ladder lock (priced from now, never a lower weight), fund the staking pot over four years, restart a pool nobody owns at the caller's price |

The shared maths and schedules are in `libraries/LibSendMath.sol`, `LibSendSchedule.sol`, `LibSendNftCollection.sol` and `LibSendUriBase64.sol`.

## Robinhood calibration (SEND amounts)

The original amounts were sized for a 1,000,000,000-token supply. $SEND has 10,000,000,000, at about 13.2M SEND per ETH on 2026-10-24. They are recalibrated by these rules, each change a named constant in the module's library:

- **Amounts × 10**, the same share of supply. This covers minimums, thresholds, quorums, voting-power bars, emission rates and their caps, and SEND fees.
- **Staking launch caps:** 1% and 20% of supply.
- **SEND amounts that mirror an ETH figure** are value-equivalent at 10,000,000 SEND per ETH.
- **The TWAP liquidity floor** is 1e21.
- **Unchanged:** ETH amounts, bps, durations and counts.

`test/farms/RobinhoodCalibration.t.sol` checks that the defaults fit.

| Module | Constant | Original | Now | Rule |
|---|---|---|---|---|
| staking | `MIN_STAKE` | 100 | 1,000 SEND | ×10 |
| staking | `MIN_NOTIFY_AMOUNT` | 1,000 | 10,000 SEND | ×10 |
| staking | `MAX_REWARD_RATE` | 1/s | 10 SEND/s | ×10 |
| staking | `DEFAULT_REWARD_RATE` | 0.8243/s | 8.243 SEND/s | ×10 |
| staking | `DEFAULT_MAX_STAKE_PER_POSITION` | 50,000 | 100,000,000 SEND | 1% of supply |
| staking | `DEFAULT_MAX_TOTAL_STAKED` | 5,000,000 | 2,000,000,000 SEND | 20% of supply |
| farm | `MIN_STAKE` (LP) | 100 | 1,000 (the owner may lower it, `farmSetMinStake`; the testnet uses 1) | ×10 |
| farm | `MIN_NOTIFY_AMOUNT` | 1,000 | 10,000 SEND | ×10 |
| farm | `MAX_REWARD_RATE` | 1/s | 10 SEND/s | ×10 |
| ladder | `MIN_STAKE` (and `MIN_BOOST`, 0.4x of it) | 100 (40) | 1,000 SEND (400) | ×10 |
| bribe | `MIN_BRIBE_CLAIM_QUORUM` | 100 | 1,000 veSEND | ×10 |
| bribe | `DEFAULT_MIN_TOKEN_BRIBE` | 1e15 | 10,000 SEND | 0.001 ETH × 1e7 |
| bribe | `MAX_MIN_BRIBE_SEND` | 1e24 | 1e25 (10,000,000 SEND) | ×10 |
| grant | `PROPOSAL_FEE` | 42,069 | 420,690 SEND | ×10 |
| grant | `MIN_ABSOLUTE_QUORUM` | 4,000e18 | 40,000e18 | ×10 |
| grant | `MIN_MILESTONE_SEND` | 100 | 100,000 SEND | 0.01 ETH × 1e7 |
| bounty | `MIN_VOTE_BALANCE` | 1,000e18 | 10,000e18 | ×10 |
| bounty | `MIN_COMPLETION_VOTES` (force-cancel bar 2×) | 3,000e18 | 30,000e18 | ×10 |
| bounty | `MIN_SUBMIT_BALANCE` | 500e18 | 5,000e18 | ×10 |
| bounty | `DEFAULT_MIN_REWARD_SEND` | 1,000 | 10,000 SEND | 0.001 ETH × 1e7 |
| bounty | `MAX_MIN_REWARD_SEND` | 1,000,000 | 10,000,000 SEND | 1 ETH × 1e7 |
| premium | `DEFAULT_SEND_PER_MONTH` | 10,000 | 100,000 SEND | ×10 |
| referral | `MIN_REFERRAL_STAKE_POWER` | 1,000e18 | 10,000e18 | ×10 |
| revenue | `MIN_DISTRIBUTE_STAKE` | 1,000e18 | 10,000e18 | ×10 |
| revenue | `MIN_DISTRIBUTE_AMOUNT` | 1 ETH | unchanged (the owner may lower it, `revenueSetMinDistribute`; the testnet uses 0.001 ETH) | ETH amounts unchanged |
| twap | `DEFAULT_MIN_LIQUIDITY` | 10e18 | 1e21 | ~0.28 ETH a side |
| drop | `MAX_MINT_PRICE_SEND` | 1,000,000,000 | unchanged | already 100 ETH × 1e7 |

## Design choices

- **Curve launch.** A sale joins the live SEND/ETH pool only at a TWAP-checked ratio, with minimums; otherwise the launch waits.
- **TWAP:**
  - every consult ends at now;
  - a same-block observation is judged by its interval average;
  - a deviation re-anchors only once a later observation confirms it.
- **Fee router.** A SEND conversion sells at most 1% of the reserve, under an impact-aware floor.
- **Referral.** Anyone can disarm a recovered referrer; the power read is gas-capped at 1M.
- **Curve fees.** Trading fees split 50/50 between the sale's opener and the treasury.
- **Opening fees.** Opening the SEND/ETH pool (`ammCreatePool`, or the first `ammAddLiquidity*`) costs the opener 0.006 ETH to the treasury, off the top of `msg.value` for the ETH entry; a module opening it from the diamond's own account pays nothing. Opening an NFT pool costs 0.006 ETH on top of its deposit. `ammOpeningFee` and `nftPoolOpeningFee` read them.

## What the modules leave out

Nothing here holds or moves any token but SEND and ETH, and nothing calls a contract outside the diamond except the ledger's $SEND transfers. So these are not part of any module:

- **Everywhere:**
  - other tokens and outside NFTs;
  - WETH fallbacks and pull credits (a ledger move cannot fail);
  - sequencer uptime checks;
  - timelocked admin flows, guardians and admin "sister" contracts (the diamond owner and `Guarded` replace them);
  - most sweep and rescue functions (a few bounded `*SweepStranded` calls remain);
  - ERC-20, ERC-721, ERC-2981 and EIP-2612 surfaces (LP shares, positions and NFTs are ledger ids).
- **amm:** only the SEND/ETH pool can exist. There are no per-pair contracts, fee-on-transfer variants, router deadlines, `sync`, fee governance, emergency pair disables or pair caps, and no NFT-marketplace buy wrapper.
- **twap:** no per-side reserve floors, settable fee recipient, timelocked resets or full-balance sweep.
- **referral:** no outside callers, caller credits, treasury pot or timelocks.
- **revenue:** no pull credits, forfeit reclaim, dust or token sweeps, or emergency withdrawals. Outside fee-locker claims don't exist; only the deposit leg is kept.
- **pol:** no sweeps, deadlines or timelocks.
- **feeRouter:** no token-to-token, fee-on-transfer or multi-hop conversions, no premium discount, no configurable payees, and no sweeps.
- **staking:** no ERC-721 positions, NFT-boost vault, IOU ledger, emergency-exit wait, transfer cooldowns or `kick`. Up to 50 positions per wallet, and emissions run while paused.
- **farm:** one contract serves every farm. No farm treasury or `recoverERC20`; LP shares only.
- **gauge:** no add/remove timelocks, force-remove or emission-budget views. The gauge id is the farm id.
- **bribe:** the gauge holds the votes (no second vote ledger or commit bond). Bribes are SEND or ETH, and one `bribeRefund` covers every refund case.
- **grant:** no emergency recovery, fee sweeps, retries or position-holder voting bars.
- **bounty:** no timelocks, outage buffer or pull payouts.
- **premium:** no live NFT-balance access or IOU claims; terms are any number of days.
- **drop:** no Dutch auction, refunds, clones or per-collection pause. Creators hand collections over in two steps.
- **curve:** no new tokens and no permissionless launches. The owner opens SEND sales, and a launch joins the existing pool.
- **ladder:** SEND pools only, keyed by id.
- **nftPool:** ledger collections only (heroes, gear, drops; stake positions are refused). No royalties, factory fee accrual, factory pauses or clones.
- **nftLoan:** ledger NFTs as collateral. No timelocks, pause accounting, global offer cap or ETH/WETH split.
- **uri:** one view serves every ledger id.
