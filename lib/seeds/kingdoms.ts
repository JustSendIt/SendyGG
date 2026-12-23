/**
 * Starting state for the kingdoms area: what a player who is not the owner needs
 * before they can play it (see index.ts). Each step's key is
 * `seed.<id>.<step>`, so a resumed deploy skips what is done.
 *
 * On the practice chain the player owns the diamond and does all of this from
 * the Owner's desks (the story even asks them to fill the pot), and the cast
 * mint heroes from 10,000 ETH accounts, so these seeds leave that world as it
 * was. On the testnet the owner is the deployer, so the seeds do it:
 *
 *   kingdomPot   fills the Kingdom's reward pot. Gold quests, monster bounties
 *                and the arena's daily purse pay out of it and pay nothing
 *                while it is empty; only the owner can pour SEND in.
 *   kingdomCast  opens a free hero drop listing the cast. A hero costs
 *                0.016 ETH (a constant in LibKdHeroMint, with no setter), and
 *                each character holds 0.003 test ETH, so the cast call their
 *                heroes (arena rivals, quest fellows, traders) from this drop.
 *   kingdomGems  a treasure swap, 1 Gem for 1 Kyber Shard. Kyber Shards
 *                otherwise come only from treasure drops, which list accounts
 *                the owner names in advance; with this swap a player's gem
 *                quests climb the ladder: Gems, Kyber Shards, a Gravity Orb.
 *
 * Nothing in the Kingdom other than the hero mint is priced in ETH (drops are
 * priced per drop, and this one is free), so there is no ETH price to shrink.
 */
import { concat, keccak256 } from "ethers";

import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

/** The SEND the testnet's pot starts with: 2,500 hero-days at the default 200,000 SEND daily cap. */
const POT_SEND = 500_000_000n * 10n ** 18n;
/** The cast's drop: its name in the Summoning Circle. */
const CAST_DROP = "Cast";

const ZERO_ROOT = "0x" + "0".repeat(64);
const MAX = (1n << 256n) - 1n;

/**
 * The Merkle root of `addrs`, built exactly as the game builds it
 * (game/public/js/screens/kingdom/common.js merkle()): leaves are
 * keccak256(address), sorted, pairs hashed in sorted order, an odd node moved
 * up. The game finds a drop's list by rebuilding this root from the cast.
 */
export function merkleRoot(addrs: string[]): string {
  const leaf = (a: string) => keccak256(a.toLowerCase());
  const pair = (a: string, b: string) => (BigInt(a) < BigInt(b) ? keccak256(concat([a, b])) : keccak256(concat([b, a])));
  let level = addrs.map(leaf).sort((x, y) => (BigInt(x) < BigInt(y) ? -1 : 1));
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? pair(level[i], level[i + 1]) : level[i]);
    level = next;
  }
  return level[0] ?? ZERO_ROOT;
}

const big = (x: unknown) => BigInt(x as bigint);
const get = (x: unknown, k: string, i: number) => (x as Record<string, unknown>)[k] ?? (x as unknown[])[i];

/** The Kingdom's reward pot, filled from the deployer's $SEND (approve, deposit into the ledger, fund). */
const pot: Seed = {
  id: "kingdomPot",
  async run(ctx: SeedContext) {
    if (ctx.net !== "testnet") return null;
    const { r, diamond, sendToken } = ctx;
    const funded = big(get(await r.read(diamond, "HeroViewFacet", "heroPot"), "totalFunded", 1));
    if (funded < POT_SEND) {
      // the deployer is fee-exempt on the stand-in $SEND, so the deposit arrives whole
      await r.send("seed.kingdomPot.approve", { to: sendToken, contract: "MockSendToken", fn: "approve", args: [diamond, MAX] });
      await r.send("seed.kingdomPot.deposit", { to: diamond, contract: "LedgerFacet", fn: "ledgerDepositSend", args: [POT_SEND] });
      const held = big(await r.read(diamond, "LedgerFacet", "balanceOf", [r.deployer, 2n]));
      await r.send("seed.kingdomPot.fund", { to: diamond, contract: "HeroFacet", fn: "heroFundPot", args: [held < POT_SEND ? held : POT_SEND] });
    }
    const p = await r.read(diamond, "HeroViewFacet", "heroPot");
    r.log(`the Kingdom pot holds ${big(get(p, "balance", 0)) / 10n ** 18n} SEND`);
    return { send: big(get(p, "balance", 0)).toString() };
  },
};

/** Finds the drop with this name and root (so a resumed run never opens a second one). */
async function findDrop(ctx: SeedContext, root: string, name: string): Promise<number> {
  const count = Number(await ctx.r.read(ctx.diamond, "HeroDropFacet", "heroDropCount"));
  for (let id = count; id >= 1; id--) {
    const d = await ctx.r.read(ctx.diamond, "HeroDropFacet", "heroDropGet", [BigInt(id)]);
    if (String(get(d, "merkleRoot", 2)).toLowerCase() === root.toLowerCase() && get(d, "name", 3) === name) return id;
  }
  return 0;
}

/** A free hero drop for the cast: each character calls one hero from it, from their own wallet. */
const castHeroes: Seed = {
  id: "kingdomCast",
  async run(ctx: SeedContext) {
    if (ctx.net !== "testnet") return null;
    const root = merkleRoot(ctx.cast);
    let id = await findDrop(ctx, root, CAST_DROP);
    if (!id) {
      await ctx.r.send("seed.kingdomCast.drop", { to: ctx.diamond, contract: "HeroDropFacet", fn: "heroDropCreate", args: [root, CAST_DROP, 0n] });
      id = await findDrop(ctx, root, CAST_DROP);
    }
    if (!id) throw new Error("the cast's hero drop did not open");
    ctx.r.log(`the cast's free hero drop is #${id}`);
    return { drop: id, root, members: ctx.cast };
  },
};

/** 1 Gem → 1 Kyber Shard at the Treasure Vault's altar, so gem quests feed the treasure ladder. */
const gems: Seed = {
  id: "kingdomGems",
  async run(ctx: SeedContext) {
    if (ctx.net !== "testnet") return null;
    const { r, diamond } = ctx;
    const [gem, kyber] = await Promise.all([r.read(diamond, "TreasureFacet", "treasureFind", ["Gem"]), r.read(diamond, "TreasureFacet", "treasureFind", ["Kyber Shard"])]).then((x) => x.map(big));
    if (!gem || !kyber) throw new Error("the Gem and the Kyber Shard should both be in the treasure catalogue");
    const find = async () => [...((await r.read(diamond, "TreasureFacet", "treasureSwaps")) as unknown[])].find((s) => big(get(s, "fromId", 1)) === gem && big(get(s, "toId", 2)) === kyber);
    let s = await find();
    if (!s) {
      await r.send("seed.kingdomGems.swap", { to: diamond, contract: "TreasureFacet", fn: "treasureCreateSwap", args: [gem, kyber, 1n] });
      s = await find();
    }
    if (!s) throw new Error("the Gem → Kyber Shard swap was not written");
    r.log(`swap #${big(get(s, "id", 0))}: 1 Gem for 1 Kyber Shard`);
    return { swap: Number(big(get(s, "id", 0))), from: Number(gem), to: Number(kyber), quantity: 1 };
  },
};

export const KINGDOMS_SEEDS: Seed[] = [pot, castHeroes, gems];
