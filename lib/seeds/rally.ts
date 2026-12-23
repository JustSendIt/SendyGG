/**
 * Starting state for the Rarity Rally (contracts/sendlings/RALLY.md): the relay for submitting a Sendling (it moves
 * nothing; claims pay into the Sendling and anyone may send them), and, on the practice chain, a pot for the season
 * running now from the owner's own ledger SEND, so the Rally can be played through with the time machine.
 *
 * Each step reads the chain first and sends only what is missing; keys are `seed.rally.<step>`.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";
import { ownerLedgerSend } from "./owner-funds.ts";

const E18 = 10n ** 18n;

/** The practice chain's Rally pot: enough to show every place's share. */
const LOCAL_POT = 1_000_000n * E18;

/** The player's moves the game server may relay. */
export const RELAYABLE = ["rallySubmit", "rallyDropSentOff"];

const big = (v: unknown) => BigInt(v as bigint);
const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;
const at = (ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = []) =>
  ctx.r.send(`seed.rally.${key}`, { to: ctx.diamond, contract, fn, args });

export const rally: Seed = {
  id: "rally",
  async run(ctx) {
    const { r } = ctx;
    const sel = (fn: string) => r.iface("RallyFacet").getFunction(fn)!.selector;
    const missing: string[] = [];
    for (const fn of RELAYABLE) if (!(await read<boolean>(ctx, "RhAccountsViewFacet", "rhIsRelayable", [sel(fn)]))) missing.push(fn);
    if (missing.length) await at(ctx, "relayable", "RhAccountsAdminFacet", "rhSetRelayable", [missing.map(sel), true]);

    let season = 0n;
    let pot = 0n;
    if (ctx.net === "local") {
      season = big((await read<bigint[]>(ctx, "SeasonsViewFacet", "seasonNow"))[0]);
      if (season > 0n) {
        pot = big((await read<Record<string, unknown>>(ctx, "RallyViewFacet", "rallySeason", [season])).funded);
        if (pot === 0n) {
          // the owner's own ledger SEND funds the pot (topped up from the deployer's stand-in supply)
          await ownerLedgerSend(ctx, LOCAL_POT, "seed.rally");
          await at(ctx, "pot", "RallyAdminFacet", "rallyFund", [season, LOCAL_POT]);
          pot = LOCAL_POT;
        }
      }
    }
    return { relayable: RELAYABLE, season: Number(season), pot: pot.toString() };
  },
};

export const RALLY_SEEDS: Seed[] = [rally];
