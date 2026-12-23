/**
 * Starting state for the Toy Workshop (contracts/sendlings/WORKSHOP.md): the wardrobe types it works with, from
 * the wardrobe catalogue (lib/seeds/wardrobe-catalogue.json, the same file the wardrobe module is seeded from),
 * each with its slot and tier and whether a Capsule Egg may hatch it (the types the Drip Shop doesn't sell), set
 * once in batches of 100 (`workshopSetTypes`); and the relay for claiming a finished build (it moves no SEND, and the
 * copy goes to the builder's own wallet). Recycling, building, rushing and cracking take a wallet's own items or
 * SEND, so they are never relayable.
 *
 * Each step reads the chain first and sends only what is missing; keys are `seed.workshop.<step>`.
 */
import { readFileSync } from "node:fs";

import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

interface Fit {
  event?: string;
  id: number;
  name: string;
  slot: string;
  tier: number;
  forSale: boolean;
}

/** The catalogue's slots in the workshop's order (LibWorkshop: 0 head .. 7 backdrop, the Vehicle wrap's slot now). */
export const SLOTS = ["head", "eyes", "face", "body", "hand", "handLeft", "pet", "wrap"];

/** The wardrobe catalogue's item types, as the workshop registers them: [typeId, slot, tier, eggPrize]. */
export function workshopTypes(): [number, number, number, boolean][] {
  const cat = JSON.parse(readFileSync(new URL("./wardrobe-catalogue.json", import.meta.url), "utf8")) as { fits: Fit[] };
  // (an event's pieces come only from it: Sendy's Present Hunt; shoes only from Season Hall: the workshop has no feet slot)
  return cat.fits.filter((f) => !f.event && f.slot !== "feet").map((f) => {
    const slot = SLOTS.indexOf(f.slot);
    if (slot < 0) throw new Error(`wardrobe catalogue: item ${f.id} has an unknown slot ${f.slot}`);
    return [f.id, slot, f.tier, !f.forSale];
  });
}

/** The player's moves the game server may relay (none moves SEND, ETH or a wallet's items). */
export const RELAYABLE = ["workshopClaim", "workshopWithdraw"];

const BATCH = 100;
const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;

export const workshop: Seed = {
  id: "workshop",
  async run(ctx) {
    const { r } = ctx;
    const types = workshopTypes();
    for (let at = 0, n = 0; at < types.length; at += BATCH, n++) {
      const part = types.slice(at, at + BATCH);
      const known = await read<{ set: boolean }[]>(ctx, "WorkshopViewFacet", "workshopTypes", [part.map((t) => t[0])]);
      const missing = part.filter((_, i) => !known[i].set);
      if (!missing.length) continue;
      await r.send(`seed.workshop.types.${n}`, {
        to: ctx.diamond,
        contract: "WorkshopAdminFacet",
        fn: "workshopSetTypes",
        args: [missing.map((t) => t[0]), missing.map((t) => t[1]), missing.map((t) => t[2]), missing.map((t) => t[3])],
      });
    }

    const sel = (fn: string) => r.iface("WorkshopFacet").getFunction(fn)!.selector;
    const missing: string[] = [];
    for (const fn of RELAYABLE) if (!(await read<boolean>(ctx, "RhAccountsViewFacet", "rhIsRelayable", [sel(fn)]))) missing.push(fn);
    if (missing.length) await r.send("seed.workshop.relayable", { to: ctx.diamond, contract: "RhAccountsAdminFacet", fn: "rhSetRelayable", args: [missing.map(sel), true] });

    return { types: types.length, eggPrizes: types.filter((t) => t[3]).length, relayable: RELAYABLE };
  },
};

export const WORKSHOP_SEEDS: Seed[] = [workshop];
