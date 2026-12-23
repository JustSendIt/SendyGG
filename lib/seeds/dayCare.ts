/**
 * Starting state for the Sendling Day Care (contracts/sendlings/DAYCARE.md): the init set its price list, so the seed
 * only checks two rules on every world, fresh or upgraded in place:
 *  - nothing of it is relayable: checking in and out move SEND, so they are the holder's wallet's own (it unmarks one
 *    marked by mistake);
 *  - the XP rule (owner, 2026-12-01: a Sendling earns XP only from real play): `game.sendling.settleXp`, the Send Power
 *    a rider earned for settling its own ride-along, is switched off (base 0), since settling is bookkeeping anyone may
 *    do and its Send Power would ride along as Sendling XP. A world whose points module registered it before the change
 *    (LibSendPower's table now registers it at 0) gets it switched off here, as the owner.
 * Keys are `seed.dayCare.<step>`.
 */
import { encodeBytes32String } from "ethers";
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";

/** The Day Care's moves: never relayable. */
export const NEVER_RELAYABLE = ["dayCareCheckIn", "dayCareCheckOut"];
/** Game kinds a passive move earned, switched off by the XP rule: [kind, its daily cap]. */
export const XP_RULE_OFF: [string, number][] = [["game.sendling.settleXp", 1]];

export const dayCare: Seed = {
  id: "dayCare",
  async run(ctx: SeedContext) {
    const { r } = ctx;
    const sel = (fn: string) => r.iface("SendlingDayCareFacet").getFunction(fn)!.selector;
    const marked: string[] = [];
    for (const fn of NEVER_RELAYABLE) if (await r.read(ctx.diamond, "RhAccountsViewFacet", "rhIsRelayable", [sel(fn)])) marked.push(fn);
    if (marked.length) await r.send("seed.dayCare.unrelay", { to: ctx.diamond, contract: "RhAccountsAdminFacet", fn: "rhSetRelayable", args: [marked.map(sel), false] });
    const off: string[] = [];
    let kinds: { kind: string; base: bigint }[] = [];
    try {
      kinds = ((await r.read(ctx.diamond, "RhPointsGameFacet", "rhGameKinds", [0])) as readonly { kind: string; base: bigint }[]).map((k) => ({ kind: String(k.kind).toLowerCase(), base: BigInt(k.base) }));
    } catch {} // no points module on this world: nothing earns Send Power
    for (const [kind, cap] of XP_RULE_OFF) {
      const b32 = encodeBytes32String(kind).toLowerCase();
      const k = kinds.find((x) => x.kind === b32);
      if (!k || k.base === 0n) continue;
      await r.send(`seed.dayCare.xpRule.${kind}`, { to: ctx.diamond, contract: "RhPointsGameFacet", fn: "rhSetGameKind", args: [encodeBytes32String(kind), 0, cap] });
      off.push(kind);
    }
    const p = (await r.read(ctx.diamond, "SendlingDayCareViewFacet", "dayCarePrices", [])) as { hours_: readonly bigint[]; prices: readonly bigint[]; refundBps: bigint };
    return { stays: [...p.hours_].map(Number), prices: [...p.prices].map(String), refundBps: Number(p.refundBps), xpRuleOff: off, relayable: [] };
  },
};

export const DAY_CARE_SEEDS: Seed[] = [dayCare];
