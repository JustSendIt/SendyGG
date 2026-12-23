/**
 * Starting state for the wardrobe (contracts/sendlings/WARDROBE.md): the whole catalogue of
 * lib/seeds/wardrobe-catalogue.json (302 item types and 166 outfit sets, already Send-named) written by the owner
 * in gas-sized batches (30 types, about 2M gas; 10 sets, about 2.6M: test/sendlings/WardrobeGas.t.sol), and the
 * player's relayable moves (rhSetRelayable: dressing and undressing the Send ID's own Sendlings, the vault's
 * withdrawals to the Send ID's own wallets, saving, wearing, renaming and deleting a Sendling's looks, returning
 * and reclaiming loans; never buying, buying look room, lending or taking a rented loan, which move SEND or lend
 * the wallet's copies away, and never the diamond-only hooks wardrobeMintFor and wardrobeReleaseAll).
 *
 * WardrobeInit already set the tier prices (the catalogue's: a step here re-sets one only if the JSON changed) and
 * the look fee. Ids run on in the contract, so every batch starts
 * where the chain's count stands: a resumed deploy reads it and sends only what is missing. Keys are
 * `seed.wardrobe.types.<first id>`, `seed.wardrobe.sets.<first id>` and `seed.wardrobe.relayable`.
 */
import { readFileSync } from "node:fs";

import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";
import { seasonHallCalls } from "./season-pieces.ts";

/**
 * The sixteen slots of a Sendling, in wardrobeWornOf's order (LibWardrobe.SLOT_*): eleven named (the feet, 10, since
 * 2026-12-04: shoes), five spare. A type's `slots` is a mask over them (bit i = SLOTS[i]): the catalogue's `slot` names
 * one, `slots` (when present) every slot a piece fills at once (a two-handed toy both hands), and the catalogue's
 * "hand" is an either-hand item: its mask the right hand, `eitherHand` true.
 */
export const SLOTS = ["body", "face", "eyes", "head", "handLeft", "handRight", "back", "trail", "pet", "wrap", "feet", "slot11", "slot12", "slot13", "slot14", "slot15"] as const;
/** The catalogue's slot names: SLOTS, and "hand" for either hand. */
export const FITS = [...SLOTS, "hand"] as const;

/** A catalogue type's slot mask and either-hand flag, as wardrobeAdminAddTypes takes them. */
export function slotsOf(t: { id: number; name: string; slot: string; slots?: string[] }): { slots: number; eitherHand: boolean } {
  const bitOf = (name: string) => {
    const i = SLOTS.indexOf(name as (typeof SLOTS)[number]);
    if (i < 0) throw new Error(`wardrobe type ${t.id} (${t.name}) has an unknown slot "${name}"`);
    return 1 << i;
  };
  if (t.slots?.length) return { slots: t.slots.reduce((m, n) => m | bitOf(n), 0), eitherHand: false };
  if (t.slot === "hand") return { slots: bitOf("handRight"), eitherHand: true };
  return { slots: bitOf(t.slot), eitherHand: false };
}

const E18 = 10n ** 18n;

export const TYPE_BATCH = 30;
export const SET_BATCH = 10;

interface CatalogueType {
  id: number;
  name: string;
  slot: (typeof FITS)[number];
  slots?: (typeof SLOTS)[number][]; // every slot it fills at once, when more than its `slot`
  wrap?: string; // a Vehicle wrap's skin (slot "wrap": game/public/js/meta/wrap.js WRAPS)
  trail?: string; // a trail's particle style (slot "trail": game/public/js/meta/social/trails.js)
  event?: string; // the event that hands it out (christmas: Sendy's Present Hunt; sunken: the Sunken Treasure; gift: a Wearables gift), never Season Hall
  hall?: boolean; // one of Season Hall's own pieces (lib/seeds/season-pieces.ts picks it first)
  tier: number;
  maxSupply: number;
  mods: [number, number, number, number];
  forSale: boolean;
}

interface CatalogueSet {
  id: number;
  name: string;
  pieces: number[];
  shine: number;
  mods: [number, number, number, number];
}

export interface Catalogue {
  tiers: { id: number; name: string; shine: number; priceSend: string }[];
  fits: CatalogueType[];
  sets: CatalogueSet[];
}

export const CATALOGUE: Catalogue = JSON.parse(readFileSync(new URL("./wardrobe-catalogue.json", import.meta.url), "utf8"));

/** A type as wardrobeAdminAddTypes takes it: (id, name, slots, eitherHand, tier, maxSupply, mods, forSale). */
export function typeInput(t: CatalogueType) {
  const { slots, eitherHand } = slotsOf(t);
  return [t.id, t.name, slots, eitherHand, t.tier, t.maxSupply, t.mods, t.forSale] as const;
}

/** A set as wardrobeAdminAddSets takes it: (id, name, pieces, shine, mods). */
export function setInput(s: CatalogueSet) {
  return [s.id, s.name, s.pieces, s.shine, s.mods] as const;
}

/** The moves the game server may relay for a Send ID: none moves SEND, and none takes a copy out of a wallet. */
export const RELAYABLE: [string, string][] = [
  ["WardrobeFacet", "wardrobeEquip"],
  ["WardrobeFacet", "wardrobeUnequip"],
  ["WardrobeFacet", "wardrobeWithdraw"],
  ["WardrobeLookFacet", "wardrobeSaveLook"],
  ["WardrobeLookFacet", "wardrobeWearLook"],
  ["WardrobeLookFacet", "wardrobeRenameLook"],
  ["WardrobeLookFacet", "wardrobeDeleteLook"],
  ["WardrobeLendFacet", "wardrobeReturn"],
  ["WardrobeLendFacet", "wardrobeReclaim"],
  ["WardrobeLendFacet", "wardrobeTakeFreeLoan"],
];

const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;
const at = (ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = []) =>
  ctx.r.send(`seed.wardrobe.${key}`, { to: ctx.diamond, contract, fn, args });

/**
 * The catalogue's types the diamond doesn't have yet, from wherever its count (`have`) stands, in batches; a type already
 * there must be the catalogue's. A later module (Sendy's Present Hunt, lib/seeds/presents.ts) calls it on a world
 * seeded before its types were added, under the same step keys.
 */
export async function addTypes(ctx: SeedContext, have: number) {
  const types = [...CATALOGUE.fits].sort((a, b) => a.id - b.id);
  if (have > types.length) throw new Error(`the diamond has ${have} wardrobe types, more than the catalogue's ${types.length}`);
  if (have > 0) {
    const last = await read<{ name: string }>(ctx, "WardrobeViewFacet", "wardrobeType", [BigInt(have)]);
    if (last.name !== types[have - 1].name) throw new Error(`wardrobe type ${have} on the diamond is "${last.name}", the catalogue's is "${types[have - 1].name}"`);
  }
  for (; have < types.length; have += TYPE_BATCH) {
    const batch = types.slice(have, have + TYPE_BATCH).map(typeInput);
    await at(ctx, `types.${have + 1}`, "WardrobeAdminFacet", "wardrobeAdminAddTypes", [batch]);
  }
}

export const wardrobe: Seed = {
  id: "wardrobe",
  async run(ctx) {
    const { r } = ctx;
    const types = [...CATALOGUE.fits].sort((a, b) => a.id - b.id);
    const sets = [...CATALOGUE.sets].sort((a, b) => a.id - b.id);
    types.forEach((t, i) => {
      if (t.id !== i + 1) throw new Error(`the wardrobe catalogue's type ids must run 1, 2, 3, … (found ${t.id} at ${i + 1})`);
    });
    sets.forEach((s, i) => {
      if (s.id !== i + 1) throw new Error(`the wardrobe catalogue's set ids must run 1, 2, 3, … (found ${s.id} at ${i + 1})`);
    });

    // the tier prices are the catalogue's (WardrobeInit starts with the same; a later edit of the JSON lands here)
    const config = await read<{ types: bigint; sets: bigint; tierPrice: bigint[] }>(ctx, "WardrobeViewFacet", "wardrobeConfig");
    for (const tier of CATALOGUE.tiers) {
      const want = BigInt(tier.priceSend) * E18;
      if (BigInt(config.tierPrice[tier.id]) !== want) await at(ctx, `tier-price.${tier.id}`, "WardrobeAdminFacet", "wardrobeAdminSetTierPrice", [tier.id, want]);
    }

    // the types, from wherever the chain's count stands; a type already there must be the catalogue's
    await addTypes(ctx, Number(config.types));

    // the sets, the same way (their pieces are types, so they come after)
    let haveSets = Number(config.sets);
    if (haveSets > sets.length) throw new Error(`the diamond has ${haveSets} outfit sets, more than the catalogue's ${sets.length}`);
    if (haveSets > 0) {
      const last = await read<{ name: string }>(ctx, "WardrobeViewFacet", "wardrobeSet", [BigInt(haveSets)]);
      if (last.name !== sets[haveSets - 1].name) throw new Error(`outfit set ${haveSets} on the diamond is "${last.name}", the catalogue's is "${sets[haveSets - 1].name}"`);
    }
    for (; haveSets < sets.length; haveSets += SET_BATCH) {
      const batch = sets.slice(haveSets, haveSets + SET_BATCH).map(setInput);
      await at(ctx, `sets.${haveSets + 1}`, "WardrobeAdminFacet", "wardrobeAdminAddSets", [batch]);
    }

    // the relay: wearing and looks go through the game server with no pop-up. A world seeded before a move
    // was added marks just that one, under its own step key.
    const sel = ([contract, fn]: [string, string]) => r.iface(contract).getFunction(fn)!.selector;
    const missing: [string, string][] = [];
    for (const m of RELAYABLE) if (!(await read<boolean>(ctx, "RhAccountsViewFacet", "rhIsRelayable", [sel(m)]))) missing.push(m);
    if (missing.length) {
      const key = missing.length === RELAYABLE.length ? "relayable" : `relayable.${missing.map((m) => m[1]).join(".")}`;
      await at(ctx, key, "RhAccountsAdminFacet", "rhSetRelayable", [missing.map(sel), true]);
    }

    // Season Hall for every Sendling slot: its weekly wardrobe pieces (idx 4–9) for the season running now and the next,
    // and its ten items a week (season-pieces.ts), once the catalogue above is in. A world without Season Hall skips it.
    const hall = await seasonHallCalls((contract, fn, args = []) => read(ctx, contract, fn, args));
    for (const c of hall) await at(ctx, `seasonHall.${c.key}`, c.contract, c.fn, c.args);

    return {
      types: types.length,
      sets: sets.length,
      forSale: types.filter((t) => t.forSale).map((t) => t.id),
      tiers: CATALOGUE.tiers.map((t) => ({ id: t.id, name: t.name, shine: t.shine, priceSend: t.priceSend })),
      relayable: RELAYABLE.map((m) => m[1]),
    };
  },
};

export const WARDROBE_SEEDS: Seed[] = [wardrobe];
