/**
 * Starting state for Borrow a Buddy (contracts/sendlings/RENTAL.md): the relay. Cancelling an open listing,
 * claiming a rental's Fuel shares and offering an extension move none of the caller's SEND and pay everyone only
 * what the terms already say, so the game server may play them for a Send ID (rhSetRelayable). Listing, taking,
 * ending, accepting an extension and collecting are signed by the player's own wallet and are never marked.
 * The module's limits (three rentals at once per Send ID, a day's grace) come from RentalInit.
 *
 * Each step reads the chain first and sends only what is missing; keys are `seed.rental.<step>`.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

export const RENTAL_RELAYABLE = ["rentalCancel", "rentalClaim", "rentalExtendOffer", "rentalSetAutoRelist"];

const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;

export const rental: Seed = {
  id: "rental",
  async run(ctx) {
    const { r } = ctx;
    const sel = (fn: string) => r.iface("RentalFacet").getFunction(fn)!.selector;
    const missing: string[] = [];
    for (const fn of RENTAL_RELAYABLE) if (!(await read<boolean>(ctx, "RhAccountsViewFacet", "rhIsRelayable", [sel(fn)]))) missing.push(fn);
    if (missing.length)
      await r.send(missing.length === RENTAL_RELAYABLE.length ? "seed.rental.relayable" : `seed.rental.relayable.${missing.join(".")}`, {
        to: ctx.diamond,
        contract: "RhAccountsAdminFacet",
        fn: "rhSetRelayable",
        args: [missing.map(sel), true],
      });
    return { relayable: RENTAL_RELAYABLE };
  },
};

export const RENTAL_SEEDS: Seed[] = [rental];
