/**
 * Starting state for the farms area (Send Valley): what a player who is not
 * the owner needs before they can play it (see index.ts). Each step's key is
 * `seed.<id>.<step>`, so a resumed deploy skips what is done.
 *
 * Every seed reads the chain first and only does what is missing, so a run
 * that stopped halfway (or a world where a player already did something)
 * picks up cleanly. ETH amounts are in game units (`ctx.amounts.ethUnit`: 1 ETH
 * on the practice chain, 0.001 ETH on the testnet), so the testnet world costs
 * the deployer about 0.012 ETH here: 0.01 in the SEND/ETH pool and 0.002 in
 * two Valley Bank offers (plus gas). SEND comes from the deployer's supply.
 *
 * The oracle's first four snapshots are the owner's and must be 15 minutes
 * apart. On the testnet the seed waits for them in real time (about 45
 * minutes, logged), so players find an oracle anyone can feed. Set
 * FORGE_SEED_WAIT=0 to skip the wait (a later run of the deploy takes the rest);
 * the local stand-in (FORGE_REHEARSAL_RPC_URL) skips it by default.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

const E18 = 10n ** 18n;
const ETH = 1n;
const SEND = 2n;
/** The Send DEX's deadline for a seed's own call, mined as it is sent: none (the largest uint256). */
export const NO_DEADLINE = (1n << 256n) - 1n;
const MAX = (1n << 256n) - 1n;
const DAY = 86_400n;
const KIND_LP = 1n;
const KIND_DROP = 6n;
const makeId = (kind: bigint, sub: bigint) => (kind << 248n) | sub;
const dropKey = (c: bigint) => makeId(KIND_DROP, c << 64n);
const ZERO32 = "0x" + "0".repeat(64);

/** `x` wei of mainnet-sized ETH in this chain's game units: unchanged locally, a thousandth on the testnet. */
const game = (ctx: SeedContext, wei: bigint) => (wei * ctx.amounts.ethUnit) / E18;
const eth = (ctx: SeedContext, whole: number) => (ctx.amounts.ethUnit * BigInt(Math.round(whole * 1e6))) / 1_000_000n;
const testnet = (ctx: SeedContext) => ctx.net === "testnet";
const big = (v: unknown) => BigInt(v as bigint);

async function read<T = unknown>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []): Promise<T> {
  return (await ctx.r.read(ctx.diamond, contract, fn, args)) as T;
}
async function call(ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = [], value?: bigint) {
  await ctx.r.send(key, { to: ctx.diamond, contract, fn, args, ...(value ? { value } : {}) });
}
/** Ledger SEND for the deployer: approve the diamond once, then deposit what this seed still needs. */
async function fund(ctx: SeedContext, id: string, amount: bigint) {
  const have = big(await read(ctx, "LedgerFacet", "balanceOf", [ctx.r.deployer, SEND]));
  if (have >= amount) return;
  const allowed = big(await ctx.r.read(ctx.sendToken, "MockSendToken", "allowance", [ctx.r.deployer, ctx.diamond]));
  if (allowed < amount - have) await ctx.r.send("seed.farms.approve", { to: ctx.sendToken, contract: "MockSendToken", fn: "approve", args: [ctx.diamond, MAX] });
  await call(ctx, `seed.${id}.deposit`, "LedgerFacet", "ledgerDepositSend", [amount - have]);
}
const poolOf = async (ctx: SeedContext) => big(await read(ctx, "AmmFacet", "ammPoolOf", [ETH, SEND]));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Whether this run may wait for real time (the oracle's bootstrap spacing). */
const mayWait = (ctx: SeedContext) => testnet(ctx) && (process.env.FORGE_SEED_WAIT ?? (process.env.FORGE_REHEARSAL_RPC_URL ? "0" : "1")) !== "0";

/** The Riverside Market: the SEND/ETH pool, opened with 100,000,000 SEND and 10 game ETH (10M SEND per game ETH). */
const amm: Seed = {
  id: "amm",
  async run(ctx) {
    const send = 100_000_000n * E18;
    const value = eth(ctx, 10);
    let poolId = await poolOf(ctx);
    const empty = !poolId || (await read<{ reserve0: bigint }>(ctx, "AmmViewFacet", "ammPool", [poolId])).reserve0 === 0n;
    if (empty) {
      await fund(ctx, "amm", send);
      // opening the pool costs its opener a fixed fee in real wei (to the treasury), taken off the top of the ETH sent
      const fee = poolId ? 0n : big(await read(ctx, "AmmViewFacet", "ammOpeningFee"));
      await call(ctx, "seed.amm.liquidity", "AmmFacet", "ammAddLiquidityEth", [SEND, send, (send * 99n) / 100n, (value * 99n) / 100n, ctx.r.deployer, NO_DEADLINE], value + fee);
      poolId = await poolOf(ctx);
    }
    return { poolId: String(poolId), lpId: String(makeId(KIND_LP, poolId)), send: String(send), eth: String(value) };
  },
};

/**
 * The Oracle Tower: a thousandth of the update fee and a tenth of the depth
 * floor on the testnet (its pool is ETH-light), and the owner's first
 * bootstrap snapshot, which starts the 15-minute clock.
 */
const twap: Seed = {
  id: "twap",
  async run(ctx) {
    const poolId = await poolOf(ctx);
    if (!poolId) return { poolId: "0" };
    if (testnet(ctx)) {
      const fee = game(ctx, 10n ** 14n);
      const cfg = await read<{ updateFee: bigint; updateFeeConfigured: boolean }>(ctx, "TwapFacet", "twapConfig");
      if (!cfg.updateFeeConfigured || big(cfg.updateFee) !== fee) await call(ctx, "seed.twap.fee", "TwapFacet", "twapSetUpdateFee", [fee]);
      const o = await read<{ minLiquidity: bigint }>(ctx, "TwapFacet", "twapOracle", [poolId]);
      if (big(o.minLiquidity) !== 10n ** 20n) await call(ctx, "seed.twap.floor", "TwapFacet", "twapSetMinLiquidity", [poolId, 10n ** 20n]);
    }
    await bootstrap(ctx, poolId, 1);
    return { poolId: String(poolId) };
  },
};

/**
 * Snapshots up to `upTo` of the owner's four bootstrap ones (each 15 minutes
 * after the last), waiting for real time when the run may. A pool untouched
 * for 2 hours makes a snapshot "forced" (bypassed, no baseline), so a dust
 * trade goes first when the pool has been quiet for 90 minutes.
 */
export async function bootstrap(ctx: SeedContext, poolId: bigint, upTo: number) {
  const fee = big((await read<{ updateFee: bigint }>(ctx, "TwapFacet", "twapConfig")).updateFee);
  const giveUpAt = Date.now() + 75 * 60_000; // three 15-minute gaps, with room to spare
  let told = -1;
  for (let sent = 0; sent < 8 && Date.now() < giveUpAt; ) {
    const o = await read<{ count: bigint; lastSpot0: bigint; canUpdate: boolean; nextUpdateAt: bigint }>(ctx, "TwapFacet", "twapOracle", [poolId]);
    const count = Number(o.count);
    if (count >= 4 && big(o.lastSpot0) !== 0n) return true; // the baseline is set: anyone may feed it now
    if (count >= upTo && !(count >= 4 && big(o.lastSpot0) === 0n)) return false;
    if (!o.canUpdate) {
      if (!mayWait(ctx)) return false;
      if (told !== count) {
        const s = Math.max(0, Number(o.nextUpdateAt) - Math.floor(Date.now() / 1000));
        ctx.r.log(`seed twap: the owner's snapshot ${count + 1} of 4 must come 15 minutes after the last; waiting about ${Math.ceil(s / 60)} min of real time (Ctrl-C is safe: the deploy resumes; FORGE_SEED_WAIT=0 skips the wait)`);
        told = count;
      }
      await sleep(30_000); // the chain's clock decides: look again
      continue;
    }
    const p = await read<{ blockTimestampLast: bigint }>(ctx, "AmmViewFacet", "ammPool", [poolId]);
    if (count >= 1 && Math.floor(Date.now() / 1000) - Number(p.blockTimestampLast) > 90 * 60) {
      await fund(ctx, `twap.nudge${count + 1}`, 1_000n * E18);
      await call(ctx, `seed.twap.nudge${count + 1}`, "AmmFacet", "ammSwapExactIn", [[SEND, ETH], 1_000n * E18, 0n, ctx.r.deployer, NO_DEADLINE]);
    }
    await call(ctx, `seed.twap.obs${count + 1}`, "TwapFacet", "twapUpdate", [poolId], fee);
    sent++;
  }
  return false;
}

/**
 * The rest of the oracle's bootstrap (snapshots 2 to 4), testnet only: on the
 * practice chain the owner plays them with the time machine. It may wait about
 * 45 minutes of real time, so it runs after the other farms seeds.
 */
export const twapBootstrap: Seed = {
  id: "twapBootstrap",
  async run(ctx) {
    const poolId = await poolOf(ctx);
    if (!poolId) return { bootstrapped: false };
    const done = testnet(ctx) ? await bootstrap(ctx, poolId, 4) : false;
    const o = await read<{ count: bigint }>(ctx, "TwapFacet", "twapOracle", [poolId]);
    return { snapshots: Number(o.count), bootstrapped: done };
  },
};

/** The Staking Temple: 100,000,000 SEND in the reward pot (about 140 days of the default stream). */
const staking: Seed = {
  id: "staking",
  async run(ctx) {
    const amount = 100_000_000n * E18;
    const s = await read<{ totalRewardsFunded: bigint }>(ctx, "StakingViewFacet", "stakeStats");
    if (big(s.totalRewardsFunded) === 0n) {
      await fund(ctx, "staking", amount);
      await call(ctx, "seed.staking.fund", "StakingAdminFacet", "stakeNotifyReward", [amount]);
    }
    return { funded: String(amount) };
  },
};

/**
 * The Fields: two fields on the SEND/ETH LP (the Town Hall needs two to take a
 * vote) and a funded harvest period. The testnet's periods last 90 days (the
 * most), so the stream runs while nobody is around to fund the next, and its
 * smallest stake is 1 LP: the seeded pool is only 1,000 LP in all.
 */
const farm: Seed = {
  id: "farm",
  async run(ctx) {
    const poolId = await poolOf(ctx);
    const lpId = makeId(KIND_LP, poolId || 1n);
    const duration = testnet(ctx) ? 90n * DAY : 7n * DAY;
    const amount = testnet(ctx) ? 3n * E18 * duration : 5_000_000n * E18; // 3 SEND/s on the testnet; ~8.3 SEND/s locally
    let cfg = await read<{ rewardsDuration: bigint; periodFinish: bigint; totalFunded: bigint; minStake: bigint }>(ctx, "FarmViewFacet", "farmConfig");
    if (big(cfg.rewardsDuration) !== duration && big(cfg.periodFinish) === 0n) await call(ctx, "seed.farm.duration", "FarmAdminFacet", "farmSetRewardsDuration", [duration]);
    if (big(cfg.minStake) !== ctx.amounts.farmMinStake) await call(ctx, "seed.farm.minstake", "FarmAdminFacet", "farmSetMinStake", [ctx.amounts.farmMinStake]);
    let ids = [...(await read<bigint[]>(ctx, "FarmViewFacet", "farmIdsOfLp", [lpId]))].map(big);
    for (let k = ids.length; k < 2; k++) await call(ctx, `seed.farm.field${k + 1}`, "FarmAdminFacet", "farmAdd", [lpId, 100n]);
    ids = [...(await read<bigint[]>(ctx, "FarmViewFacet", "farmIdsOfLp", [lpId]))].map(big);
    cfg = await read(ctx, "FarmViewFacet", "farmConfig");
    if (big(cfg.totalFunded) === 0n) {
      await fund(ctx, "farm", amount);
      await call(ctx, "seed.farm.notify", "FarmAdminFacet", "farmNotifyReward", [amount, duration]);
    }
    return { lpId: String(lpId), fields: ids.slice(0, 2).map(String), duration: String(duration) };
  },
};

/** The Revenue Well: on the testnet an epoch can be cut from one game ETH (0.001 ETH), not 1 ETH. */
const revenue: Seed = {
  id: "revenue",
  async run(ctx) {
    const c = await read<{ minDistributeAmount: bigint }>(ctx, "RevenueFacet", "revenueConfig");
    const want = ctx.amounts.revenueMinDistribute;
    if (big(c.minDistributeAmount) !== want) await call(ctx, "seed.revenue.min", "RevenueFacet", "revenueSetMinDistribute", [want]);
    return { minDistribute: String(want) };
  },
};

/** The Bribe Tavern: on the testnet the smallest ETH bribe is a thousandth of 0.001 ETH. */
const bribe: Seed = {
  id: "bribe",
  async run(ctx) {
    if (testnet(ctx)) {
      const want = game(ctx, 10n ** 15n);
      if (big(await read(ctx, "BribeViewFacet", "bribeMinimumOf", [ETH])) !== want) await call(ctx, "seed.bribe.ethmin", "BribeAdminFacet", "bribeSetMinAmount", [ETH, want]);
    }
    return true;
  },
};

/** The Grants Council: 50,000,000 SEND in the chest, so a proposal may ask up to 30% of it. */
const grant: Seed = {
  id: "grant",
  async run(ctx) {
    const amount = 50_000_000n * E18;
    const s = await read<{ fundedSend: bigint }>(ctx, "GrantViewFacet", "grantStats");
    if (big(s.fundedSend) === 0n) {
      await fund(ctx, "grant", amount);
      await call(ctx, "seed.grant.fund", "GrantFacet", "grantFund", [0n, amount]);
    }
    return { chest: String(amount) };
  },
};

/** The Bounty Billboard: on the testnet the smallest ETH reward is a thousandth of 0.001 ETH. */
const bounty: Seed = {
  id: "bounty",
  async run(ctx) {
    if (testnet(ctx)) {
      const want = game(ctx, 10n ** 15n);
      const c = await read<{ minRewardEth: bigint }>(ctx, "BountyViewFacet", "bountyConfig");
      if (big(c.minRewardEth) !== want) await call(ctx, "seed.bounty.ethmin", "BountyFacet", "bountySetMinReward", [ETH, want]);
    }
    return true;
  },
};

/**
 * The Launchpad Gallery: three open collections by the deployer. The passes
 * are the Premium Club's pass; the tomatoes stock the Pawn Shop and back the
 * Valley Bank's offers; the moon rocks are priced in ETH.
 */
const DROPS = [
  { k: "passes", name: "Valley Passes", symbol: "PASS", supply: 5_000n, eth: false, price: 50_000n * E18, cap: 3n, royalty: 250 },
  { k: "rocks", name: "Moon Rocks", symbol: "ROCK", supply: 5_000n, eth: true, price: 0n, cap: 10n, royalty: 500 },
  { k: "tomatoes", name: "Send Tomatoes", symbol: "TOM", supply: 10_000n, eth: false, price: 100_000n * E18, cap: 20n, royalty: 500 },
] as const;
async function dropIdOf(ctx: SeedContext, name: string): Promise<bigint | null> {
  for (const id of [...(await read<bigint[]>(ctx, "DropViewFacet", "dropCollectionsOf", [ctx.r.deployer]))].map(big)) {
    if ((await read<{ name: string }>(ctx, "DropViewFacet", "dropAt", [id])).name === name) return id;
  }
  return null;
}
const drop: Seed = {
  id: "drop",
  async run(ctx) {
    const out: Record<string, string> = {};
    for (const d of DROPS) {
      let id = await dropIdOf(ctx, d.name);
      if (id === null) {
        const price = d.eth ? eth(ctx, 0.01) : d.price;
        await call(ctx, `seed.drop.${d.k}`, "DropFacet", "dropCreate", [[d.name, d.symbol, d.supply, d.eth ? ETH : SEND, price, d.cap, d.royalty, "", "", ZERO32, 2]]);
        id = await dropIdOf(ctx, d.name);
      }
      out[d.k] = String(id);
    }
    return out;
  },
};

/** The Premium Club: an ETH price (0.01 game ETH a month) next to the SEND one, and the Valley Passes as its pass. */
const premium: Seed = {
  id: "premium",
  async run(ctx) {
    const passes = await dropIdOf(ctx, "Valley Passes");
    const c = await read<{ sendPerMonth: bigint; ethPerMonth: bigint; passKey: bigint }>(ctx, "PremiumViewFacet", "premiumConfig");
    if (big(c.ethPerMonth) === 0n) await call(ctx, "seed.premium.prices", "PremiumFacet", "premiumSetPrices", [big(c.sendPerMonth), eth(ctx, 0.01)]);
    if (passes !== null && big(c.passKey) === 0n) await call(ctx, "seed.premium.pass", "PremiumFacet", "premiumSetPass", [dropKey(passes)]);
    return { passKey: passes === null ? "0" : String(dropKey(passes)) };
  },
};

/**
 * The Rocket Pad: sales of 300,000,000 treasury SEND each, `amounts.rockets` of
 * them open at once, so the first player to launch one leaves the others to
 * play; a later run of the deploy refuels the pad up to that many again. The
 * testnet's curve is as small as the contract allows (0.005 ETH virtual,
 * launching at 0.1 ETH).
 */
const curve: Seed = {
  id: "curve",
  async run(ctx) {
    if (testnet(ctx)) {
      const c = await read<{ virtualEth: bigint; graduationEth: bigint }>(ctx, "CurveViewFacet", "curveConfig");
      if (big(c.graduationEth) !== 10n ** 17n) await call(ctx, "seed.curve.config", "CurveFacet", "curveSetConfig", [[5n * 10n ** 15n, 10n ** 17n, 100, 5000, 5000, 369, "0x0000000000000000000000000000000000000000"]]);
    }
    const amount = 300_000_000n * E18;
    const mine = async () => [...(await read<bigint[]>(ctx, "CurveViewFacet", "curveIdsOf", [ctx.r.deployer]))].map(big);
    /** Sales a player can still buy from: not launched, not full. */
    const open = async () => {
      const out: bigint[] = [];
      for (const id of await mine()) {
        const s = await read<{ graduated: boolean; ethReserve: bigint; graduationEth: bigint }>(ctx, "CurveViewFacet", "curveAt", [id]);
        if (!s.graduated && big(s.ethReserve) < big(s.graduationEth)) out.push(id);
      }
      return out;
    };
    let live = await open();
    // the nth sale ever opened has its own step key (the first keeps the original one), so a resumed run skips it
    for (let n = (await mine()).length; live.length < ctx.amounts.rockets; n++) {
      await fund(ctx, n === 0 ? "curve" : `curve.${n}`, amount);
      await call(ctx, n === 0 ? "seed.curve.open" : `seed.curve.open.${n}`, "CurveFacet", "curveOpenSale", [amount]);
      const next = await open();
      if (next.length <= live.length) break; // the step was journaled but no sale appeared: never loop
      live = next;
    }
    return { saleId: live.length ? String(live[0]) : null, saleIds: live.map(String) };
  },
};

/** The Lighthouse: 20,000,000 SEND in the first ladder's pot, lit for a 60-day period. */
const ladder: Seed = {
  id: "ladder",
  async run(ctx) {
    if (big(await read(ctx, "LadderViewFacet", "ladderPoolCount")) === 0n) return { poolId: null };
    const p = await read<{ id: bigint; distributor: string; rewardPot: bigint; periodFinish: bigint }>(ctx, "LadderViewFacet", "ladderPoolAt", [0n]);
    const amount = 20_000_000n * E18;
    if (big(p.rewardPot) === 0n && big(p.periodFinish) === 0n) {
      await fund(ctx, "ladder", amount);
      await call(ctx, "seed.ladder.fund", "LadderFacet", "ladderFund", [big(p.id), amount]);
    }
    if (big(p.periodFinish) === 0n && String(p.distributor).toLowerCase() === ctx.r.deployer.toLowerCase()) await call(ctx, "seed.ladder.light", "LadderFacet", "ladderNotifyRewardAmount", [big(p.id), amount]);
    return { poolId: String(p.id) };
  },
};

/** The Pawn Shop: a two-way shelf of four Send Tomatoes at 0.01 game ETH, a step of 0.001 per trade, a 3% cut. */
const nftPool: Seed = {
  id: "nftPool",
  async run(ctx) {
    const tom = await dropIdOf(ctx, "Send Tomatoes");
    if (tom === null) return { poolId: null };
    const key = dropKey(tom);
    for (const id of [...(await read<bigint[]>(ctx, "NftPoolViewFacet", "nftPoolsOf", [ctx.r.deployer]))].map(big)) {
      if (big((await read<{ collection: bigint }>(ctx, "NftPoolViewFacet", "nftPoolGet", [id])).collection) === key) return { poolId: String(id) };
    }
    const d = await read<{ minted: bigint; mintPrice: bigint }>(ctx, "DropViewFacet", "dropAt", [tom]);
    let held = d.minted ? [...(await read<bigint[]>(ctx, "DropViewFacet", "dropOwnedOf", [ctx.r.deployer, tom, 1n, big(d.minted)]))].map(big) : [];
    if (held.length < 4) {
      const n = BigInt(4 - held.length);
      await fund(ctx, "nftPool", big(d.mintPrice) * n);
      await call(ctx, "seed.nftPool.mint", "DropFacet", "dropMint", [tom, n, 0n, [], big(d.mintPrice) * n]);
      const d2 = await read<{ minted: bigint }>(ctx, "DropViewFacet", "dropAt", [tom]);
      held = [...(await read<bigint[]>(ctx, "DropViewFacet", "dropOwnedOf", [ctx.r.deployer, tom, 1n, big(d2.minted)]))].map(big);
    }
    // opening a pool costs a fixed fee in real wei (to the treasury) on top of its deposit
    const fee = big(await read(ctx, "NftPoolViewFacet", "nftPoolOpeningFee"));
    await call(ctx, "seed.nftPool.shelf", "NftPoolFacet", "nftPoolCreate", [[key, 2, 0, eth(ctx, 0.01), eth(ctx, 0.001), 300n], held.slice(0, 4), 0n], fee);
    const ids = [...(await read<bigint[]>(ctx, "NftPoolViewFacet", "nftPoolsOf", [ctx.r.deployer]))].map(big);
    return { poolId: ids.length ? String(ids[ids.length - 1]) : null };
  },
};

/**
 * The Valley Bank: the launchpad's tomatoes and passes accepted as collateral,
 * and (testnet only: on the practice chain the deployer is the player, and the
 * cast lend) two open offers of the smallest loan the bank takes.
 */
const nftLoan: Seed = {
  id: "nftLoan",
  async run(ctx) {
    const out: Record<string, unknown> = { collections: [], offers: [] };
    const listed = await read<[bigint[], boolean[]]>(ctx, "NftLoanViewFacet", "nftLoanCollections");
    const ok = new Set([...listed[0]].map((k, i) => (listed[1][i] ? String(k) : "")));
    for (const name of ["Send Tomatoes", "Valley Passes"]) {
      const id = await dropIdOf(ctx, name);
      if (id === null) continue;
      const key = dropKey(id);
      if (!ok.has(String(key))) await call(ctx, `seed.nftLoan.allow${name === "Send Tomatoes" ? "Tom" : "Pass"}`, "NftLoanAdminFacet", "nftLoanSetCollection", [key, true]);
      (out.collections as string[]).push(String(key));
    }
    const tom = await dropIdOf(ctx, "Send Tomatoes");
    if (testnet(ctx) && tom !== null) {
      const cfg = await read<{ minPrincipal: bigint }>(ctx, "NftLoanViewFacet", "nftLoanConfig");
      const principal = eth(ctx, 0.2) > big(cfg.minPrincipal) ? eth(ctx, 0.2) : big(cfg.minPrincipal);
      const have = [...(await read<bigint[]>(ctx, "NftLoanViewFacet", "nftLoanOffersOf", [ctx.r.deployer]))].length;
      const expiry = BigInt(Math.floor(Date.now() / 1000)) + 85n * DAY;
      for (let k = have; k < 2; k++) await call(ctx, `seed.nftLoan.offer${k + 1}`, "NftLoanFacet", "nftLoanCreateOffer", [dropKey(tom), 0n, principal, 1500n, 14n * DAY, expiry], principal);
      out.offers = [...(await read<bigint[]>(ctx, "NftLoanViewFacet", "nftLoanOffersOf", [ctx.r.deployer]))].map(String);
    }
    return out;
  },
};

// Order matters: the pool before the oracle and the fields, the drops before the club, the shop and the bank.
// The oracle's bootstrap goes last: on the testnet it may wait out its 15-minute spacing (the lead may move
// `twapBootstrap` to the very end of SEEDS so the other areas' seeds run during the wait).
export const FARMS_SEEDS: Seed[] = [amm, twap, staking, farm, revenue, bribe, grant, bounty, drop, premium, curve, ladder, nftPool, nftLoan]; // twapBootstrap runs last (index.ts)
