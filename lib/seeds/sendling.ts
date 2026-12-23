/**
 * Starting state for the sendling module (contracts/sendlings/SENDLING.md): SendlingInit already made batch 1, the
 * starter batch every Send ID claims its one free Toy Box from (no stake), so claiming, opening, adopting and caring
 * need nothing more. This seed:
 *  - marks the player's moves relayable (rhSetRelayable: the starter claim, opening, settling, adopting, the vault's
 *    withdrawal, pats, skill points, the free respec, the ride-along settle, names, the active Sendling, jobs and
 *    treats; never a move that pays SEND, nor a hook);
 *  - opens batch 2, "the Toy Shop": 10,000 boxes at 50,000 SEND each, all 13 tint packs, the roll tilted toward
 *    50–99, a stake unit of 5,000 SEND (so a Sendling of it keeps 50,000, 125,000, 500,000 or 5,000,000 SEND by its
 *    Shine band), so buying and staking can be played too;
 *  - on the practice chain only, gives each of the cast three of every treat, so feeding can be played (treats are
 *    otherwise only the owner's to mint, for players and prize draws).
 *
 * Each step reads the chain first and sends only what is missing; keys are `seed.sendling.<step>`.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

const E18 = 10n ** 18n;
const ALL_TINTS = (1 << 13) - 1;
const RULE_TILT = 1;
export const SHOP_SIZE = 10_000;
export const SHOP_PRICE = 50_000n * E18;
export const SHOP_STAKE_UNIT = 5_000n * E18;
const TREAT_KINDS = [1, 2, 3, 4];
const CAST_TREATS = 3n;
/** A treat's ledger id: kind ITEM, the workshop range, TREAT_BASE (0x300) | kind (LibSendlingIds.treatId). */
export const treatId = (kind: number) => (4n << 248n) | (2n << 200n) | 0x300n | BigInt(kind);

/** The player's moves the game server may relay: none moves SEND (a staked adoption and a paid respec ask for the wallet itself). */
export const RELAYABLE: [string, string][] = [
  ["SendlingFacet", "sendlingClaimStarter"],
  ["SendlingFacet", "sendlingOpen"],
  ["SendlingFacet", "sendlingSettle"],
  ["SendlingFacet", "sendlingAdopt"],
  ["SendlingFacet", "sendlingWithdraw"],
  ["SendlingCareFacet", "sendlingPat"],
  ["SendlingCareFacet", "sendlingSpendPoints"],
  ["SendlingCareFacet", "sendlingRespec"],
  ["SendlingCareFacet", "sendlingSettleXp"],
  ["SendlingCareFacet", "sendlingName"],
  ["SendlingCareFacet", "sendlingSetActive"],
  ["SendlingJobsFacet", "sendlingSetJobs"],
  ["SendlingJobsFacet", "sendlingFeedTreat"],
];

const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;
const at = (ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = []) =>
  ctx.r.send(`seed.sendling.${key}`, { to: ctx.diamond, contract, fn, args });

export const sendling: Seed = {
  id: "sendling",
  async run(ctx) {
    const { r } = ctx;
    // the relay: a world seeded before a move was added marks just that one, under its own step key
    const sel = (contract: string, fn: string) => r.iface(contract).getFunction(fn)!.selector;
    const missing: [string, string][] = [];
    for (const [c, fn] of RELAYABLE) if (!(await read<boolean>(ctx, "RhAccountsViewFacet", "rhIsRelayable", [sel(c, fn)]))) missing.push([c, fn]);
    if (missing.length)
      await at(ctx, missing.length === RELAYABLE.length ? "relayable" : `relayable.${missing.map(([, fn]) => fn).join(".")}`, "RhAccountsAdminFacet", "rhSetRelayable", [missing.map(([c, fn]) => sel(c, fn)), true]);

    // the Toy Shop: batch 2
    const config = (await read<{ batches: bigint; starterBatch: bigint }>(ctx, "SendlingRulesViewFacet", "sendlingConfig")) as unknown as { batches: bigint; starterBatch: bigint };
    if (BigInt(config.batches) < 2n) await at(ctx, "shop", "SendlingAdminFacet", "sendlingBatchCreate", [SHOP_SIZE, SHOP_PRICE, ALL_TINTS, RULE_TILT, true, SHOP_STAKE_UNIT]);

    // the practice chain: treats for the cast
    let treats = 0n;
    if (ctx.net === "local") {
      for (const [i, who] of ctx.cast.entries()) {
        for (const kind of TREAT_KINDS) {
          const have = BigInt((await read<bigint>(ctx, "LedgerFacet", "balanceOf", [who, treatId(kind)])) as bigint);
          if (have === 0n) await at(ctx, `treats.${i}.${kind}`, "SendlingAdminFacet", "sendlingMintTreats", [kind, who, CAST_TREATS]);
          treats += CAST_TREATS;
        }
      }
    }
    return {
      starterBatch: Number(config.starterBatch),
      shopBatch: 2,
      shopSize: SHOP_SIZE,
      shopPrice: SHOP_PRICE.toString(),
      shopStakeUnit: SHOP_STAKE_UNIT.toString(),
      castTreats: treats.toString(),
      relayable: RELAYABLE.map(([, fn]) => fn),
    };
  },
};

export const SENDLING_SEEDS: Seed[] = [sendling];
