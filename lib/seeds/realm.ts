/**
 * Starting state for the Kingdom Realm (contracts/realm/REALM.md): the catalogue of
 * game/public/meta/realm-catalogue.json (the one source the 3D client and the game server read too) and the
 * moves the game server may relay for a Send ID (making a hero, dressing it, the plot leases, its vault's
 * materials to its own wallet).
 *
 * Gear, materials and recipes are added in the catalogue's order from wherever the chain's counts stand, so a
 * resumed or later seed adds only what is new; the last one already there must carry the catalogue's name.
 * Prices and fees are whole SEND in the catalogue. Keys are `seed.realm.item.<id>`, `seed.realm.material.<id>`,
 * `seed.realm.recipe.<id>` and `seed.realm.relayable`.
 */
import { readFileSync } from "node:fs";

import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

const E18 = 10n ** 18n;
const RARITIES = ["common", "uncommon", "rare", "legendary"] as const;

interface CatalogueItem {
  key: string;
  name: string;
  slot: string;
  rarity: (typeof RARITIES)[number];
  stats: Record<string, number>;
  price: number;
  supply: number;
  forSale: boolean;
}

export interface RealmCatalogue {
  slots: string[];
  stats: string[];
  items: CatalogueItem[];
  materials: { key: string; name: string; dailyCap: number }[];
  recipes: { out: string; needs: Record<string, number>; fee: number }[];
}

export const REALM_CATALOGUE: RealmCatalogue = JSON.parse(
  readFileSync(new URL("../../game/public/meta/realm-catalogue.json", import.meta.url), "utf8"),
);

/** The moves the game server relays: none of them moves SEND or a ledger item. */
export const REALM_RELAYABLE: [string, string][] = [
  ["RealmFacet", "realmJoin"],
  ["RealmFacet", "realmEquip"],
  ["RealmFacet", "realmClaimPlot"],
  ["RealmFacet", "realmRenewPlot"],
  ["RealmFacet", "realmLeavePlot"],
  ["RealmFacet", "realmWithdraw"], // from the Send ID's own realm vault to one of its own wallets
];

/** An item's on-chain arguments: slot index, rarity index, the five stats, price (SEND wei), supply, for sale, name. */
export function itemArgs(c: RealmCatalogue, it: CatalogueItem): unknown[] {
  const slot = c.slots.indexOf(it.slot);
  const rarity = RARITIES.indexOf(it.rarity);
  if (slot < 0 || rarity < 0) throw new Error(`realm item ${it.key}: unknown slot ${it.slot} or rarity ${it.rarity}`);
  return [slot, rarity, c.stats.map((k) => it.stats[k] ?? 0), BigInt(it.price) * E18, it.supply, it.forSale, it.name];
}

/** A recipe's on-chain arguments: the output item id, the fee (SEND wei), material ids and amounts. */
export function recipeArgs(c: RealmCatalogue, r: RealmCatalogue["recipes"][number]): unknown[] {
  const out = c.items.findIndex((i) => i.key === r.out) + 1;
  if (!out) throw new Error(`realm recipe for unknown item ${r.out}`);
  const lines = Object.entries(r.needs).map(([k, n]) => {
    const id = c.materials.findIndex((m) => m.key === k) + 1;
    if (!id) throw new Error(`realm recipe ${r.out} needs unknown material ${k}`);
    return [id, n] as const;
  });
  return [out, BigInt(r.fee) * E18, lines.map((l) => l[0]), lines.map((l) => l[1])];
}

const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;
const at = (ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = []) =>
  ctx.r.send(`seed.realm.${key}`, { to: ctx.diamond, contract, fn, args });

/** Checks the last entry already on the chain is the catalogue's, then returns the count to go on from. */
async function from(ctx: SeedContext, what: string, have: number, total: number, last: () => Promise<string>, want: string | undefined) {
  if (have > total) throw new Error(`the diamond has ${have} realm ${what}, more than the catalogue's ${total}`);
  if (have > 0) {
    const name = await last();
    if (name !== want) throw new Error(`realm ${what} ${have} on the diamond is "${name}", the catalogue's is "${want}"`);
  }
  return have;
}

export const realm: Seed = {
  id: "realm",
  async run(ctx) {
    const c = REALM_CATALOGUE;
    const config = await read<bigint[]>(ctx, "RealmViewFacet", "realmConfig");
    const [items, materials, recipes] = [Number(config[2]), Number(config[3]), Number(config[4])];

    let i = await from(ctx, "items", items, c.items.length, async () => (await read<{ name: string }>(ctx, "RealmViewFacet", "realmItem", [items])).name, c.items[items - 1]?.name);
    for (; i < c.items.length; i++) await at(ctx, `item.${i + 1}`, "RealmAdminFacet", "realmAddItem", itemArgs(c, c.items[i]));

    let m = await from(ctx, "materials", materials, c.materials.length, async () => (await read<{ name: string }>(ctx, "RealmViewFacet", "realmMaterial", [materials])).name, c.materials[materials - 1]?.name);
    for (; m < c.materials.length; m++) await at(ctx, `material.${m + 1}`, "RealmAdminFacet", "realmAddMaterial", [c.materials[m].dailyCap, c.materials[m].name]);

    // a recipe has no name: its output item stands for it
    const outName = async (id: number) => c.items[Number((await read<{ outItem: bigint }>(ctx, "RealmViewFacet", "realmRecipe", [id])).outItem) - 1]?.name ?? "";
    const want = recipes ? c.items.find((x) => x.key === c.recipes[recipes - 1]?.out)?.name : undefined;
    let k = await from(ctx, "recipes", recipes, c.recipes.length, () => outName(recipes), want);
    for (; k < c.recipes.length; k++) await at(ctx, `recipe.${k + 1}`, "RealmAdminFacet", "realmAddRecipe", recipeArgs(c, c.recipes[k]));

    // the relay: the 3D realm makes the hero, dresses it and leases plots with no pop-up. A world seeded before a
    // move was added marks just that one, under its own step key.
    const sel = ([contract, fn]: [string, string]) => ctx.r.iface(contract).getFunction(fn)!.selector;
    const missing: [string, string][] = [];
    for (const mv of REALM_RELAYABLE) if (!(await read<boolean>(ctx, "RhAccountsViewFacet", "rhIsRelayable", [sel(mv)]))) missing.push(mv);
    if (missing.length) {
      const key = missing.length === REALM_RELAYABLE.length ? "relayable" : `relayable.${missing.map((mv) => mv[1]).join(".")}`;
      await at(ctx, key, "RhAccountsAdminFacet", "rhSetRelayable", [missing.map(sel), true]);
    }

    return {
      items: c.items.length,
      materials: c.materials.length,
      recipes: c.recipes.length,
      forSale: c.items.filter((x) => x.forSale).length,
      relayable: REALM_RELAYABLE.map((mv) => mv[1]),
    };
  },
};

export const REALM_SEEDS: Seed[] = [realm];
