/**
 * Starting state for the Sendlands (contracts/citadel/CITADEL.md): the catalogue of
 * game/public/meta/citadel-catalogue.json (the one source the 3D land and the game server read too: written by
 * game/tools/citadel-catalogue.mjs), its nine NPC shops and their stock, every quest's points and which are daily,
 * and the moves the game server may relay for a Send ID (its deposits into the pack, its vault to its own wallet,
 * its barters).
 *
 * Types are added in the catalogue's order from wherever the chain's count stands, in batches, so a resumed or later
 * seed adds only what is new; the last one already there must carry the catalogue's name. The diamond's XP table
 * must equal the catalogue's `xp` (the seed refuses a world whose table differs). Keys are
 * `seed.citadel.types.<first id>`, `seed.citadel.shop.<id>`, `seed.citadel.quests.<first id>`,
 * `seed.citadel.xpcap.<cap>` and `seed.citadel.relayable`.
 */
import { readFileSync } from "node:fs";

import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

export const KINDS = ["material", "tool", "gear", "supply", "relic", "key"] as const;
export const SLOTS = ["", "rhand", "lhand", "head", "body", "feet", "relic", "tool"] as const;
/** Types a batch adds: about 130k gas each (the type, its name and its ledger name), so about 4M a batch. */
export const TYPE_BATCH = 30;

interface CatalogueItem {
  id: number;
  key: string;
  name: string;
  kind: (typeof KINDS)[number];
  slot: (typeof SLOTS)[number];
  skill: string;
  tier: number;
  level: number;
  stats: { atk: number; def: number; mag: number; hp: number };
  bonusBps: number;
  value: number;
  dailyCap: number;
  bound: boolean;
}

export interface CitadelCatalogue {
  xp: number[];
  skills: { index: number; id: string }[];
  items: CatalogueItem[];
  shops: { key: string; stock: string[] }[];
  quests: { id: number; kind: string; rewards: { points?: number } }[];
  rules: { xpPerDayCap: number };
}

export const CITADEL_CATALOGUE: CitadelCatalogue = JSON.parse(
  readFileSync(new URL("../../game/public/meta/citadel-catalogue.json", import.meta.url), "utf8"),
);

/** The moves the game server relays: none of them moves SEND, and each spends only the Send ID's own vault. */
export const CITADEL_RELAYABLE: [string, string][] = [
  ["CitadelFacet", "citadelDeposit"],
  ["CitadelFacet", "citadelWithdraw"], // from the Send ID's own citadel vault to one of its own wallets
  ["CitadelFacet", "citadelBarter"],
];

/** An item's on-chain CitadelType. */
export function typeArg(c: CitadelCatalogue, it: CatalogueItem) {
  const skill = c.skills.find((s) => s.id === it.skill)?.index;
  const kind = KINDS.indexOf(it.kind);
  const slot = SLOTS.indexOf(it.slot);
  if (skill === undefined || kind < 0 || slot < 0) throw new Error(`citadel item ${it.key}: unknown skill ${it.skill}, kind ${it.kind} or slot ${it.slot}`);
  return {
    skill,
    tier: it.tier,
    level: it.level,
    kind,
    slot,
    bound: it.bound,
    atk: it.stats.atk,
    def: it.stats.def,
    mag: it.stats.mag,
    hp: it.stats.hp,
    bonusBps: it.bonusBps,
    value: BigInt(it.value),
    dailyCap: it.dailyCap,
    name: it.name,
  };
}

/** A shop's stock as type ids. */
export function stockIds(c: CitadelCatalogue, shop: CitadelCatalogue["shops"][number]): number[] {
  return shop.stock.map((k) => {
    const id = c.items.findIndex((i) => i.key === k) + 1;
    if (!id) throw new Error(`citadel shop ${shop.key} stocks unknown item ${k}`);
    return id;
  });
}

const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;
const at = (ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = []) =>
  ctx.r.send(`seed.citadel.${key}`, { to: ctx.diamond, contract, fn, args });

export const citadel: Seed = {
  id: "citadel",
  async run(ctx) {
    const c = CITADEL_CATALOGUE;
    // the levels every gate reads are the diamond's: its table must be the catalogue's
    const table = (await read<bigint[]>(ctx, "CitadelViewFacet", "citadelXpTable")).map(Number);
    if (table.length !== c.xp.length || table.some((v, l) => v !== c.xp[l])) throw new Error("the diamond's citadel XP table differs from the catalogue's xp");

    const config = await read<bigint[]>(ctx, "CitadelViewFacet", "citadelConfig");
    const [types, shops, questMax, xpCap] = config.map(Number);

    if (types > c.items.length) throw new Error(`the diamond has ${types} citadel types, more than the catalogue's ${c.items.length}`);
    if (types > 0) {
      const name = (await read<{ name: string }>(ctx, "CitadelViewFacet", "citadelType", [types])).name;
      if (name !== c.items[types - 1].name) throw new Error(`citadel type ${types} on the diamond is "${name}", the catalogue's is "${c.items[types - 1].name}"`);
    }
    for (let i = types; i < c.items.length; i += TYPE_BATCH) {
      await at(ctx, `types.${i + 1}`, "CitadelAdminFacet", "citadelAddTypes", [c.items.slice(i, i + TYPE_BATCH).map((it) => typeArg(c, it))]);
    }

    // shop id = position + 1; a shop already there is the owner's to change
    if (shops > c.shops.length) throw new Error(`the diamond has ${shops} citadel shops, more than the catalogue's ${c.shops.length}`);
    for (let s = shops; s < c.shops.length; s++) await at(ctx, `shop.${s + 1}`, "CitadelAdminFacet", "citadelSetShop", [s + 1, true, stockIds(c, c.shops[s])]);

    const quests = c.quests.slice(questMax);
    if (quests.length) {
      await at(ctx, `quests.${questMax + 1}`, "CitadelAdminFacet", "citadelSetQuests", [quests.map((q) => q.id), quests.map((q) => q.rewards.points ?? 0), quests.map((q) => q.kind === "daily")]);
    }

    if (xpCap !== c.rules.xpPerDayCap) await at(ctx, `xpcap.${c.rules.xpPerDayCap}`, "CitadelAdminFacet", "citadelSetXpCap", [c.rules.xpPerDayCap]);

    // the relay: the land's Vault and Barter Row act with no pop-up. A world seeded before a move was added marks
    // just that one, under its own step key.
    const sel = ([contract, fn]: [string, string]) => ctx.r.iface(contract).getFunction(fn)!.selector;
    const missing: [string, string][] = [];
    for (const mv of CITADEL_RELAYABLE) if (!(await read<boolean>(ctx, "RhAccountsViewFacet", "rhIsRelayable", [sel(mv)]))) missing.push(mv);
    if (missing.length) {
      const key = missing.length === CITADEL_RELAYABLE.length ? "relayable" : `relayable.${missing.map((mv) => mv[1]).join(".")}`;
      await at(ctx, key, "RhAccountsAdminFacet", "rhSetRelayable", [missing.map(sel), true]);
    }

    return {
      types: c.items.length,
      shops: c.shops.length,
      quests: c.quests.length,
      daily: c.quests.filter((q) => q.kind === "daily").map((q) => q.id),
      relayable: CITADEL_RELAYABLE.map((mv) => mv[1]),
    };
  },
};

/**
 * What a world's Sendlands still lacks of the catalogue's quests (the ones added since its seed ran: the buildings'
 * daily loops, 2026-12-03), as the diamond owner's calls for game/upgrade.mjs: [] when nothing (or no Sendlands).
 */
export async function citadelQuestCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>) {
  const config = await read("CitadelViewFacet", "citadelConfig").catch(() => null);
  if (!config) return [];
  const c = CITADEL_CATALOGUE, questMax = Number(config[2]), quests = c.quests.slice(questMax);
  if (!quests.length) return [];
  return [{
    key: `citadel.quests.${questMax + 1}`, label: "Sendlands", contract: "CitadelAdminFacet", fn: "citadelSetQuests",
    args: [quests.map((q) => q.id), quests.map((q) => q.rewards.points ?? 0), quests.map((q) => q.kind === "daily")],
    what: `the Sendlands' quests ${questMax + 1}–${c.quests.length} (${quests.map((q) => (q as { name?: string }).name ?? q.id).join(", ")})`,
  }];
}

export const CITADEL_SEEDS: Seed[] = [citadel];
