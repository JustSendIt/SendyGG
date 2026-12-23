/**
 * Starting state for elemental Sendlings (contracts/sendlings/ELEMENTS.md): nothing to make (a Sendling's element is
 * its box's and its gear's tier its level's), only the relay's move: the holder's skill-tree pick
 * (`sendlingElementPick`) is relayable, so an email account picks without a wallet. Keys are `seed.sendlingElements.*`.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

export const sendlingElements: Seed = {
  id: "sendlingElements",
  async run(ctx: SeedContext) {
    const { r } = ctx;
    const sel = r.iface("SendlingElementsFacet").getFunction("sendlingElementPick")!.selector;
    if (!(await r.read(ctx.diamond, "RhAccountsViewFacet", "rhIsRelayable", [sel]))) await r.send("seed.sendlingElements.relay", { to: ctx.diamond, contract: "RhAccountsAdminFacet", fn: "rhSetRelayable", args: [[sel], true] });
    return { relayable: ["sendlingElementPick"] };
  },
};

export const SENDLING_ELEMENTS_SEEDS: Seed[] = [sendlingElements];
