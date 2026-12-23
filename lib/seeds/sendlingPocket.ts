/**
 * Starting state for the Sendling's pocket (contracts/sendlings/SENDLINGPOCKET.md): nothing to set up (the init
 * deployed the SendlingPocket contract), and nothing relayable: both moves are the holding wallet's own (an ERC-20
 * moves from a wallet only on that wallet's approval of the pocket, and a relayed call's sender is the diamond).
 * The seed checks that neither move is marked relayable (it unmarks one that is, by mistake) and reports the pocket's
 * address. Keys are `seed.sendlingPocket.<step>`.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

/** The pocket's moves: never relayable. */
export const NEVER_RELAYABLE = ["sendlingPocketDeposit", "sendlingPocketWithdraw", "sendlingPocketForfeit"];

export const sendlingPocket: Seed = {
  id: "sendlingPocket",
  async run(ctx: SeedContext) {
    const { r } = ctx;
    const sel = (fn: string) => r.iface("SendlingPocketFacet").getFunction(fn)!.selector;
    const marked: string[] = [];
    for (const fn of NEVER_RELAYABLE) if (await r.read(ctx.diamond, "RhAccountsViewFacet", "rhIsRelayable", [sel(fn)])) marked.push(fn);
    if (marked.length) await r.send("seed.sendlingPocket.unrelay", { to: ctx.diamond, contract: "RhAccountsAdminFacet", fn: "rhSetRelayable", args: [marked.map(sel), false] });
    const cfg = (await r.read(ctx.diamond, "SendlingPocketFacet", "sendlingPocketConfig", [])) as { pocket: string };
    return { pocket: cfg.pocket, relayable: [] };
  },
};

export const SENDLING_POCKET_SEEDS: Seed[] = [sendlingPocket];
