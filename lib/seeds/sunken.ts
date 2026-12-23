/**
 * Starting state for the Sunken Treasure (contracts/sendlings/SUNKEN.md): the treasure pieces of the wardrobe
 * catalogue (lib/seeds/wardrobe-catalogue.json, `event: "sunken"`: water, ocean, pirate and gold) on a world seeded
 * before they were added (the wardrobe seed's own step keys), and the chests on the deep sea floor with their pool.
 * Where the chests lie is the game server's (game/meta/sunken.json); the chain knows how many there are.
 *
 * Each step reads the chain first and sends only what is missing; keys are `seed.sunken.<step>`.
 */
import type { Seed } from "./index.ts";
import { CATALOGUE, TYPE_BATCH, addTypes, typeInput } from "./wardrobe.ts";

/** How many chests lie on the deep sea floor (game/meta/sunken.json has a spot for each): 12 on the sand, 10 in the wrecks. */
export const SUNKEN_CHESTS = 22;
/** The pieces a chest may hold, by catalogue id. */
export const SUNKEN_POOL = CATALOGUE.fits.filter((t) => t.event === "sunken").map((t) => t.id);

export const sunken: Seed = {
  id: "sunken",
  async run(ctx) {
    if (!SUNKEN_POOL.length) throw new Error("the wardrobe catalogue has no Sunken Treasure pieces");
    const config = (await ctx.r.read(ctx.diamond, "WardrobeViewFacet", "wardrobeConfig")) as { types: bigint };
    await addTypes(ctx, Number(config.types));
    const v = (await ctx.r.read(ctx.diamond, "SunkenViewFacet", "sunkenInfo")) as { chests: bigint; pool: readonly bigint[] };
    if (Number(v.chests) !== SUNKEN_CHESTS || [...v.pool].map(Number).join() !== SUNKEN_POOL.join())
      await ctx.r.send(`seed.sunken.set.${SUNKEN_CHESTS}.${SUNKEN_POOL.length}`, { to: ctx.diamond, contract: "SunkenAdminFacet", fn: "sunkenAdminSet", args: [SUNKEN_CHESTS, SUNKEN_POOL] });
    return { chests: SUNKEN_CHESTS, pool: SUNKEN_POOL };
  },
};

export const SUNKEN_SEEDS: Seed[] = [sunken];

export interface SunkenCall {
  key: string;
  contract: string;
  fn: string;
  args: unknown[];
  what: string;
}

/**
 * What a world that already has the Sunken Treasure still needs from the diamond's owner, read from the chain (an empty
 * list when nothing): with `types`, the wardrobe types the catalogue has beyond the diamond's (left to presentsCalls when
 * the Present Hunt is there too: it adds the same ones), then the chests and pool when they differ (more chests in the
 * wrecks, their pieces). game/upgrade.mjs sends these with the Present Hunt's on every PRACTICE_UPGRADE.
 */
export async function sunkenCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>, { types = true } = {}): Promise<SunkenCall[]> {
  const v = await read("SunkenViewFacet", "sunkenInfo").catch(() => null);
  if (!v) return [];
  const calls: SunkenCall[] = [];
  if (types) {
    const all = [...CATALOGUE.fits].sort((a, b) => a.id - b.id);
    const have = Number((await read("WardrobeViewFacet", "wardrobeConfig")).types);
    for (let k = have; k < all.length; k += TYPE_BATCH) {
      const batch = all.slice(k, k + TYPE_BATCH);
      calls.push({ key: `types.${k + 1}`, contract: "WardrobeAdminFacet", fn: "wardrobeAdminAddTypes", args: [batch.map(typeInput)], what: `wardrobe types ${k + 1}–${k + batch.length} (${batch.map((t) => t.name).join(", ")})` });
    }
  }
  if (Number(v.chests) !== SUNKEN_CHESTS || [...v.pool].map(Number).join() !== SUNKEN_POOL.join())
    calls.push({ key: `sunken.${SUNKEN_CHESTS}.${SUNKEN_POOL.length}`, contract: "SunkenAdminFacet", fn: "sunkenAdminSet", args: [SUNKEN_CHESTS, SUNKEN_POOL], what: `the Sunken Treasure: ${SUNKEN_CHESTS} chests (the wrecks' among them) and ${SUNKEN_POOL.length} pieces` });
  return calls;
}
