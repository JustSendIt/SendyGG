/**
 * Starting state for Sendy's Present Hunt (contracts/sendlings/PRESENTS.md): the Christmas pieces of the wardrobe
 * catalogue (lib/seeds/wardrobe-catalogue.json, `event: "christmas"`) on a world seeded before they were added (the
 * wardrobe seed's own step keys), and the first hunt: a present a day from December 1, 2026 (00:00 UTC) to
 * December 25 (its presents stay until the year ends: LibPresents.sol endsAt), a new piece each day: the pool is in day order (catalogue order, 303 on day 1 to 327 on day 25), and the
 * server gives day n's present the n-th (game/meta/presents.mjs dayPiece). A hunt made with fewer pieces (the first 13)
 * gets the whole pool (presentsAdminSetPool). `PRESENTS_START` (a UTC second) moves the start, for a rehearsal.
 *
 * Each step reads the chain first and sends only what is missing; keys are `seed.presents.<step>`.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";
import { CATALOGUE, TYPE_BATCH, addTypes, typeInput } from "./wardrobe.ts";

/** The first hunt: day 1 opens 2026-12-01T00:00:00Z, the last on December 25. */
export const CHRISTMAS_2026 = { start: 1_796_083_200, days: 25 };
/** The pieces a Christmas present may hold, by catalogue id, in day order (day n's is the n-th). */
export const CHRISTMAS_POOL = CATALOGUE.fits.filter((t) => t.event === "christmas").map((t) => t.id);

const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;
const at = (ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = []) =>
  ctx.r.send(`seed.presents.${key}`, { to: ctx.diamond, contract, fn, args });

export const presents: Seed = {
  id: "presents",
  async run(ctx) {
    if (!CHRISTMAS_POOL.length) throw new Error("the wardrobe catalogue has no Christmas pieces");
    const config = await read<{ types: bigint }>(ctx, "WardrobeViewFacet", "wardrobeConfig");
    await addTypes(ctx, Number(config.types));
    const hunt = await read<{ hunt: bigint; pool: readonly bigint[] }>(ctx, "PresentsViewFacet", "presentsHunt");
    const start = Number(process.env.PRESENTS_START ?? CHRISTMAS_2026.start);
    if (BigInt(hunt.hunt) === 0n) await at(ctx, "hunt.christmas-2026", "PresentsAdminFacet", "presentsAdminNewHunt", [start, CHRISTMAS_2026.days, CHRISTMAS_POOL]);
    // a hunt made before every day had its own piece: the whole pool, in day order
    else if ([...hunt.pool].map(Number).join() !== CHRISTMAS_POOL.join())
      await at(ctx, `pool.christmas-2026.${CHRISTMAS_POOL.length}`, "PresentsAdminFacet", "presentsAdminSetPool", [CHRISTMAS_POOL]);
    return { hunt: 1, start, days: CHRISTMAS_2026.days, pool: CHRISTMAS_POOL };
  },
};

export const PRESENTS_SEEDS: Seed[] = [presents];

export interface PresentsCall {
  key: string;
  contract: string;
  fn: string;
  args: unknown[];
  what: string;
}

/**
 * What a world that already has the Present Hunt still needs from the diamond's owner, read from the chain (an empty
 * list when nothing, or no hunt): the wardrobe types the catalogue has beyond the diamond's (the new Christmas pieces,
 * in the wardrobe seed's batches), then the running hunt's pool in day order. game/upgrade.mjs sends these after the
 * modules on every PRACTICE_UPGRADE (as Season Hall's), so a live world gets each day's own piece in place.
 */
export async function presentsCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>): Promise<PresentsCall[]> {
  const v = await read("PresentsViewFacet", "presentsHunt").catch(() => null);
  if (!v || BigInt(v.hunt) === 0n) return [];
  const calls: PresentsCall[] = [];
  const all = [...CATALOGUE.fits].sort((a, b) => a.id - b.id);
  const have = Number((await read("WardrobeViewFacet", "wardrobeConfig")).types);
  if (have > all.length) throw new Error(`the diamond has ${have} wardrobe types, more than the catalogue's ${all.length}`);
  if (have < all.length) {
    const last = have > 0 ? await read("WardrobeViewFacet", "wardrobeType", [BigInt(have)]) : null;
    if (last && last.name !== all[have - 1].name) throw new Error(`wardrobe type ${have} on the diamond is "${last.name}", the catalogue's is "${all[have - 1].name}"`);
    for (let k = have; k < all.length; k += TYPE_BATCH) {
      const batch = all.slice(k, k + TYPE_BATCH);
      calls.push({ key: `types.${k + 1}`, contract: "WardrobeAdminFacet", fn: "wardrobeAdminAddTypes", args: [batch.map(typeInput)], what: `wardrobe types ${k + 1}–${k + batch.length} (${batch.map((t) => t.name).join(", ")})` });
    }
  }
  if ([...v.pool].map(Number).join() !== CHRISTMAS_POOL.join())
    calls.push({ key: "pool", contract: "PresentsAdminFacet", fn: "presentsAdminSetPool", args: [CHRISTMAS_POOL], what: `the Present Hunt's pool: ${CHRISTMAS_POOL.length} pieces in day order, a new one each day` });
  return calls;
}
