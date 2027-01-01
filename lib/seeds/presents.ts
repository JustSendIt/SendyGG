/**
 * Starting state for the hunts (contracts/sendlings/PRESENTS.md): the pieces of the wardrobe catalogue
 * (lib/seeds/wardrobe-catalogue.json, `event: "christmas"` and `"newyear"`) on a world seeded before they were added (the
 * wardrobe seed's own step keys), and the two hunts. The first, Sendy's Present Hunt (the 25 Days of Sendmas): a present a day from December 1, 2026 (00:00 UTC) to
 * December 25 (its presents stay until the year ends: LibPresents.sol endsAt), a new piece each day: the pool is in day order (catalogue order, 303 on day 1 to 327 on day 25), and the
 * server gives day n's present the n-th (game/meta/presents.mjs dayPiece). A hunt made with fewer pieces (the first 13)
 * gets the whole pool (presentsAdminSetPool). `PRESENTS_START` (a UTC second) moves the start, for a rehearsal.
 * The second, the New Year Hunt of 2027 (the owner, 2026-12-31): 14 days from 2027-01-01T05:00:00Z (midnight in New York,
 * the second the first one ends), a piece of the New Year's outfit each (456 on day 1 to 469 on day 14), all to be found
 * until January ends there. It is set ahead of time: the chain runs the first until it starts (LibPresents currentId).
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

/** The second hunt: day 1 opens 2027-01-01T05:00:00Z (LibPresents NEW_YEAR_2027_START), the last on January 14. */
export const NEW_YEAR_2027 = { start: 1_798_779_600, days: 14 };
/** The New Year's outfit, by catalogue id, in day order (day n's is the n-th). */
export const NEW_YEAR_POOL = CATALOGUE.fits.filter((t) => t.event === "newyear").map((t) => t.id);
/** The pool each hunt has, by its number. */
const POOLS: Record<number, number[]> = { 1: CHRISTMAS_POOL, 2: NEW_YEAR_POOL };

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
    else if (BigInt(hunt.hunt) === 1n && [...hunt.pool].map(Number).join() !== CHRISTMAS_POOL.join())
      await at(ctx, `pool.christmas-2026.${CHRISTMAS_POOL.length}`, "PresentsAdminFacet", "presentsAdminSetPool", [CHRISTMAS_POOL]);
    // the New Year Hunt, set ahead of time (not in a rehearsal that moves the first one's start: its hunt would never be the running one)
    const second = await read<{ v?: { hunt: bigint } } & { hunt: bigint }[]>(ctx, "PresentsViewFacet", "presentsHuntAt", [2]);
    if (start === CHRISTMAS_2026.start && BigInt((second.v ?? second[0]).hunt) === 0n) await at(ctx, "hunt.new-year-2027", "PresentsAdminFacet", "presentsAdminNewHunt", [NEW_YEAR_2027.start, NEW_YEAR_2027.days, NEW_YEAR_POOL]);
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
 * in the wardrobe seed's batches), then the running hunt's pool in day order, and the New Year Hunt when none follows
 * the first yet (set ahead of its start, or on it: the chain runs the first until then). game/upgrade.mjs sends these
 * after the modules on every PRACTICE_UPGRADE (as Season Hall's), so a live world gets each day's own piece in place.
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
  const pool = POOLS[Number(v.hunt)];
  if (pool && [...v.pool].map(Number).join() !== pool.join())
    calls.push({ key: "pool", contract: "PresentsAdminFacet", fn: "presentsAdminSetPool", args: [pool], what: `the hunt's pool: ${pool.length} pieces in day order, a new one each day` });
  // (a diamond whose PresentsViewFacet is still the one before: read again once the run's replaces are in)
  const second = Number(v.hunt) === 1 && Number(v.start) === CHRISTMAS_2026.start ? await read("PresentsViewFacet", "presentsHuntAt", [2n]).catch(() => null) : null;
  if (second && BigInt((second.v ?? second[0]).hunt) === 0n)
    calls.push({ key: "hunt.new-year-2027", contract: "PresentsAdminFacet", fn: "presentsAdminNewHunt", args: [NEW_YEAR_2027.start, NEW_YEAR_2027.days, NEW_YEAR_POOL], what: `the New Year Hunt: ${NEW_YEAR_2027.days} days from ${new Date(NEW_YEAR_2027.start * 1000).toISOString()}, a piece of the New Year's outfit each` });
  return calls;
}
