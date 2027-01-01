/**
 * Starting state for Wearables (contracts/sendlings/WEARABLES.md): the ERC-1155 metadata URI every wearable answers,
 * the gift pieces of the wardrobe catalogue (lib/seeds/wardrobe-catalogue.json, `event: "gift"` and `"find"`) on a world
 * seeded before they were added (the wardrobe seed's own step keys), and the gifts: gift 1, the Sendmas Wrap (earned by
 * opening all 25 Sendmas presents: game/meta/wearables.mjs), then gifts 2–14, the map finds, each given once to a Send ID
 * that finds it at its own spot (game/meta/finds.json). A world built before them gets the missing gifts from the
 * deploy's upgrade (`wearablesCalls`, after the catalogue's types: game/upgrade.mjs).
 *
 * Each step reads the chain first and sends only what is missing; keys are `seed.wearables.<step>`.
 */
import type { Seed } from "./index.ts";
import { CATALOGUE, addTypes } from "./wardrobe.ts";

/** The ERC-1155 metadata URI (`{id}`: the id in 64 hex digits); the game server answers it (game/meta/wearables.mjs). */
export const WEARABLES_URI = process.env.WEARABLES_URI ?? "https://sendy.gg/api/rh/meta/wearables/{id}.json";
/** The gifts, by gift id: the catalogue piece each gives and when it opens (a UTC second; it has no end): the gifts
 *  (2026-12-01Z), then the map finds (2026-12-03Z), then the New Year Hunt's prize (2027-01-01T05:00Z: gift 15), each in
 *  catalogue order. A gift's id is its place here: a new kind goes at the end, or every later one would change. */
export const GIFTS = [
  ...CATALOGUE.fits.filter((t) => t.event === "gift").map((t) => ({ typeId: t.id, start: 1796083200 })),
  ...CATALOGUE.fits.filter((t) => t.event === "find").map((t) => ({ typeId: t.id, start: 1796256000 })),
  ...CATALOGUE.fits.filter((t) => t.event === "newyear-all").map((t) => ({ typeId: t.id, start: 1798779600 })),
].map((g, i) => ({ id: i + 1, ...g }));

/** One owner call a world's gifts still need (the upgrade sends it as the diamond's owner). */
export interface WearablesCall {
  key: string;
  contract: string;
  fn: string;
  args: unknown[];
  what: string;
}
/**
 * The gifts a world built before them still needs, past the chain's count (read first, so a second run finds none);
 * their pieces must be on the diamond by then (the upgrade adds the catalogue's types first). [] without the module.
 */
export async function wearablesCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>): Promise<WearablesCall[]> {
  const have = await read("WearablesViewFacet", "wearablesGifts").catch(() => null);
  if (have === null || have === undefined) return [];
  const name = (id: number) => CATALOGUE.fits.find((t) => t.id === id)?.name ?? `piece ${id}`;
  return GIFTS.filter((g) => g.id > Number(have)).map((g) => ({
    key: `wearables.gift.${g.id}`,
    contract: "WearablesAdminFacet",
    fn: "wearablesAdminSetGift",
    args: [g.id, g.typeId, g.start, 0],
    what: `gift ${g.id}: ${name(g.typeId)}`,
  }));
}

export const wearables: Seed = {
  id: "wearables",
  async run(ctx) {
    if (!GIFTS.length) throw new Error("the wardrobe catalogue has no gift pieces");
    const config = (await ctx.r.read(ctx.diamond, "WardrobeViewFacet", "wardrobeConfig")) as { types: bigint };
    await addTypes(ctx, Number(config.types));
    const uri = (await ctx.r.read(ctx.diamond, "WearablesFacet", "uri", [(1n << 248n) * 9n])) as string;
    if (uri !== WEARABLES_URI) await ctx.r.send("seed.wearables.uri", { to: ctx.diamond, contract: "WearablesAdminFacet", fn: "wearablesAdminSetUri", args: [WEARABLES_URI] });
    const have = Number((await ctx.r.read(ctx.diamond, "WearablesViewFacet", "wearablesGifts")) as bigint);
    for (const g of GIFTS.filter((x) => x.id > have))
      await ctx.r.send(`seed.wearables.gift.${g.id}`, { to: ctx.diamond, contract: "WearablesAdminFacet", fn: "wearablesAdminSetGift", args: [g.id, g.typeId, g.start, 0] });
    return { uri: WEARABLES_URI, gifts: GIFTS };
  },
};

export const WEARABLES_SEEDS: Seed[] = [wearables];
