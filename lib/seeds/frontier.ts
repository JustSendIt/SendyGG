/**
 * Starting state for the frontier area: what a player who is not the owner needs
 * before they can play it (see index.ts). Each step's key is
 * `seed.<id>.<step>`, so a resumed deploy skips what is done.
 *
 * The Frontier stands on the Valley: the SEND/ETH pool, the Oracle Tower's
 * bootstrap snapshots, the Staking Temple's reward pot and the Fields come
 * from lib/seeds/farms.ts, which runs first. These seeds add only what the
 * Frontier's own modules need from their owner.
 *
 * On the practice chain the player owns the diamond and the Frontier's play
 * layers walk them through each of these from the owner's side (publish a
 * floor, open the silo, lend first), so these seeds leave that world as it
 * was. On the testnet the owner is the deployer, so the seeds do it. Every
 * step reads the chain first and sends only what is still missing, so nothing
 * here sends a transaction that would revert, and a resumed run picks up cleanly:
 *
 *   lending    the two pools' first lenders: 200,000,000 SEND and 5 game ETH
 *              (0.005 ETH), so a player can borrow before anyone else has lent.
 *   lendVault  a hero floor of 0.05 ETH. The vault's loans are at least
 *              0.01 ETH (a constant), 30% of the floor clears that, and a floor
 *              is believed for 6 hours: after that only the owner can publish a
 *              new one (lendVaultPushFloor), so borrowing waits for them.
 *   restaking  the bonus spring's rate cut to a thousandth (1e10 wei/s, about
 *              0.00086 ETH a day), so the test ETH players pour in lasts.
 *   harvest    a silo on the first SEND/ETH field, and 1,050 of the deployer's
 *              LP poured in, so the silo starts planted and a player's few LP
 *              join a silo that is already growing.
 *   marketFees every market fee the owner sets at 1% or less: the Send Marketplace's
 *              one fee (lib/seeds/market.ts; a live world gets it from its upgrade).
 *   lendingOracle (last of all, after the oracle's own bootstrap) makes sure the
 *              owner's four oracle snapshots are in, without which nobody can
 *              borrow at the Credit Union.
 */
import type { SeedContext } from "../forge-world.ts";
import { NO_DEADLINE, bootstrap } from "./farms.ts";
import type { Seed } from "./index.ts";
import { marketFeeCalls } from "./market.ts";

const E18 = 10n ** 18n;
const ETH_ID = 1n; // LibLedger.ETH
const SEND_ID = 2n; // LibLedger.SEND
const HEROES = 3n << 248n; // the heroes collection key at the Pooled Vault (makeId(KIND.HERO, 0))
const MAX = (1n << 256n) - 1n;

const LEND_SEND = 200_000_000n * E18;
const LEND_ETH = 5n * 10n ** 15n;
const HERO_FLOOR = 5n * 10n ** 16n;
const SPRING_RATE = 10n ** 10n;
const SILO_LP = 1_050n * E18;

const big = (x: unknown) => BigInt(x as bigint);
const get = (x: unknown, k: string, i: number) => (x as Record<string, unknown>)[k] ?? (x as unknown[])[i];

/** The deployer's ledger SEND, topped up to `need` from their wallet (fee-exempt, so it arrives whole). */
async function ledgerSend(ctx: SeedContext, key: string, need: bigint) {
  const { r, diamond, sendToken } = ctx;
  const have = big(await r.read(diamond, "LedgerFacet", "balanceOf", [r.deployer, SEND_ID]));
  if (have >= need) return;
  const allowed = big(await r.read(sendToken, "MockSendToken", "allowance", [r.deployer, diamond]));
  if (allowed < need - have) await r.send("seed.frontier.approve", { to: sendToken, contract: "MockSendToken", fn: "approve", args: [diamond, MAX] });
  await r.send(key, { to: diamond, contract: "LedgerFacet", fn: "ledgerDepositSend", args: [need - have] });
}

/** The SEND/ETH pool id (0 when none is open). */
const poolOf = async (ctx: SeedContext) => big(await ctx.r.read(ctx.diamond, "AmmFacet", "ammPoolOf", [ETH_ID, SEND_ID]));

const lending: Seed = {
  id: "lending",
  async run(ctx) {
    if (ctx.net !== "testnet") return null;
    const { r, diamond } = ctx;
    const assets = async (a: bigint) => big(get(await r.read(diamond, "LendingViewFacet", "lendingPool", [a]), "totalAssets", 4));
    if ((await assets(SEND_ID)) < LEND_SEND) {
      await ledgerSend(ctx, "seed.lending.deposit", LEND_SEND);
      await r.send("seed.lending.send", { to: diamond, contract: "LendingFacet", fn: "lendingSupply", args: [SEND_ID, LEND_SEND] });
    }
    if ((await assets(ETH_ID)) < LEND_ETH) {
      await r.send("seed.lending.eth", { to: diamond, contract: "LendingFacet", fn: "lendingSupply", args: [ETH_ID, LEND_ETH], value: LEND_ETH });
    }
    return { send: (await assets(SEND_ID)).toString(), eth: (await assets(ETH_ID)).toString() };
  },
};

const lendVault: Seed = {
  id: "lendVault",
  async run(ctx) {
    if (ctx.net !== "testnet") return null;
    const { r, diamond } = ctx;
    const t = await r.read(diamond, "LendVaultViewFacet", "lendVaultTerms", [HEROES]);
    if (!get(t, "hasFloor", 6)) await r.send("seed.lendVault.floor", { to: diamond, contract: "LendVaultAdminFacet", fn: "lendVaultPushFloor", args: [HEROES, HERO_FLOOR] });
    const after = await r.read(diamond, "LendVaultViewFacet", "lendVaultTerms", [HEROES]);
    return { collection: HEROES.toString(), floorWei: big(get(after, "floorWei", 5)).toString(), staleAt: Number(get(after, "staleAt", 8)) };
  },
};

const restaking: Seed = {
  id: "restaking",
  async run(ctx) {
    if (ctx.net !== "testnet") return null;
    const { r, diamond } = ctx;
    const rate = big(get(await r.read(diamond, "RestakingViewFacet", "restakingStats"), "bonusRate", 2));
    if (rate !== SPRING_RATE) await r.send("seed.restaking.rate", { to: diamond, contract: "RestakingFacet", fn: "restakingSetBonusRate", args: [SPRING_RATE] });
    return { bonusRate: SPRING_RATE.toString() };
  },
};

const harvest: Seed = {
  id: "harvest",
  async run(ctx) {
    if (ctx.net !== "testnet") return null;
    const { r, diamond } = ctx;
    const pid = await poolOf(ctx);
    if (!pid) return null;
    const lpId = big(await r.read(diamond, "AmmFacet", "ammLpTokenId", [pid]));
    const farmId = [...((await r.read(diamond, "FarmViewFacet", "farmIdsOfLp", [lpId])) as unknown as bigint[])].map(big)[0];
    if (!farmId) {
      r.log("no field farms the SEND/ETH LP (lib/seeds/farms.ts adds them): no silo yet");
      return null;
    }
    let silo = big(await r.read(diamond, "HarvestViewFacet", "harvestSiloOfFarm", [farmId]));
    if (!silo) {
      await r.send("seed.harvest.silo", { to: diamond, contract: "HarvestAdminFacet", fn: "harvestOpenSilo", args: [farmId] });
      silo = big(await r.read(diamond, "HarvestViewFacet", "harvestSiloOfFarm", [farmId]));
    }
    if (!silo) throw new Error("the silo did not open");
    if (big(get(await r.read(diamond, "HarvestViewFacet", "harvestSilo", [silo]), "totalShares", 6)) === 0n) {
      // the deployer's LP from opening the pool, topped up at the pool's own price when it is short
      const lp = big(await r.read(diamond, "LedgerFacet", "balanceOf", [r.deployer, lpId]));
      if (lp < SILO_LP) {
        const [t0, , r0, r1] = (await r.read(diamond, "AmmFacet", "ammReserves", [pid])) as unknown as bigint[];
        const [eth, send] = big(t0) === ETH_ID ? [big(r0), big(r1)] : [big(r1), big(r0)];
        const supply = big(await r.read(diamond, "LedgerFacet", "totalSupply", [lpId]));
        const ethIn = (((SILO_LP - lp) * eth) / supply) * 102n / 100n + 1n;
        const sendIn = (ethIn * send) / eth + 1n;
        await ledgerSend(ctx, "seed.harvest.lpDeposit", sendIn);
        await r.send("seed.harvest.lp", { to: diamond, contract: "AmmFacet", fn: "ammAddLiquidityEth", args: [SEND_ID, sendIn, 0n, 0n, r.deployer, NO_DEADLINE], value: ethIn });
      }
      // a fresh silo has nothing waiting to be pooled, so the deposit needs no SEND or ETH beside the LP
      await r.send("seed.harvest.pour", { to: diamond, contract: "HarvestFacet", fn: "harvestDeposit", args: [silo, SILO_LP] });
    }
    const s = await r.read(diamond, "HarvestViewFacet", "harvestSilo", [silo]);
    return { farmId: farmId.toString(), siloId: silo.toString(), staked: big(get(s, "staked", 8)).toString() };
  },
};

/**
 * The Credit Union's price, testnet only. It reads the Oracle Tower's 30-minute
 * average of the SEND/ETH pool, which answers only once the owner's four
 * bootstrap snapshots are in (15 minutes apart, and nobody else may take them).
 * twapBootstrap takes them when the deploy may wait for real time; a deploy that
 * skipped the wait (FORGE_SEED_WAIT=0, the local stand-in) or gave up left the
 * oracle at one of four, and no player could borrow. This seed, last of all,
 * finishes them the same way: the same step key per snapshot
 * (`seed.twap.obs<n>`, so nothing is sent twice) and the same wait, so a resumed
 * deploy picks it up; when it still cannot, it says so in the deploy's log.
 * Borrowing opens 30 minutes after the fourth snapshot, by itself.
 */
export const lendingOracle: Seed = {
  id: "lendingOracle",
  async run(ctx) {
    if (ctx.net !== "testnet") return null;
    const { r, diamond } = ctx;
    const pid = await poolOf(ctx);
    if (!pid) return null;
    const ready = await bootstrap(ctx, pid, 4);
    const count = Number(get(await r.read(diamond, "TwapFacet", "twapOracle", [pid]), "count", 1));
    if (!ready) {
      r.log(`seed lendingOracle: the oracle has ${count} of the owner's 4 snapshots, so nobody can borrow at the Credit Union yet: run the deploy again (with the wait on) to take the rest`);
    }
    const price = await r.read(diamond, "LendingViewFacet", "lendingPrice");
    return { snapshots: count, bootstrapped: ready, priceStatus: Number(get(price, "twapStatus", 2)) };
  },
};

const marketFees: Seed = {
  id: "marketFees",
  async run(ctx) {
    if (ctx.net !== "testnet") return null;
    const { r, diamond } = ctx;
    const calls = await marketFeeCalls((contract, fn, args = []) => r.read(diamond, contract, fn, args));
    for (const c of calls) await r.send(`seed.marketFees.${c.fn}`, { to: diamond, contract: c.contract, fn: c.fn, args: c.args });
    // what each fee is now (the same whether this run set it or a run before it did)
    const fee = async (f: string, fn: string) => Number(get(await r.read(diamond, f, fn).catch(() => ({ feeBps: -1 })), "feeBps", 0));
    return { auction: await fee("AuctionViewFacet", "auctionConfig"), bazaar: await fee("BazaarViewFacet", "bazaarConfig"), positionMarket: await fee("PositionMarketViewFacet", "positionMarketConfig") };
  },
};

export const FRONTIER_SEEDS: Seed[] = [lending, lendVault, restaking, harvest, marketFees];
