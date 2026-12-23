/**
 * Starting state for the Prize Draw (contracts/sendlings/PRIZEDRAW.md): the relay for entering and claiming (the
 * module refuses a relayed claim of a SEND or ETH prize by itself; the earning hook is diamond-only and never
 * marked), and, on the practice chain, one draw of the owner's own ledger SEND (three prizes of 10,000 SEND, a week
 * to enter, a month to claim) so the draw can be played through with the time machine once the owner grants
 * tickets. Tickets are only ever earned or granted, never sold.
 *
 * Each step reads the chain first and sends only what is missing; keys are `seed.prizeDraw.<step>`.
 */
import type { SeedContext } from "../forge-world.ts";
import type { Seed } from "./index.ts";
import { ownerLedgerSend } from "./owner-funds.ts";

const E18 = 10n ** 18n;
const SEND = 2n;
const DAY = 86_400n;

/** The practice chain's first draw: three winners of 10,000 SEND each. */
const LOCAL_PRIZE = 10_000n * E18;
const LOCAL_UNITS = 3n;

/** The player's moves the game server may relay. */
export const RELAYABLE = ["prizeDrawEnter", "prizeDrawClaim"];

const big = (v: unknown) => BigInt(v as bigint);
const read = <T>(ctx: SeedContext, contract: string, fn: string, args: unknown[] = []) => ctx.r.read(ctx.diamond, contract, fn, args) as Promise<T>;
const at = (ctx: SeedContext, key: string, contract: string, fn: string, args: unknown[] = []) =>
  ctx.r.send(`seed.prizeDraw.${key}`, { to: ctx.diamond, contract, fn, args });

export const prizeDraw: Seed = {
  id: "prizeDraw",
  async run(ctx) {
    const { r } = ctx;
    const sel = (fn: string) => r.iface("PrizeDrawFacet").getFunction(fn)!.selector;
    const missing: string[] = [];
    for (const fn of RELAYABLE) if (!(await read<boolean>(ctx, "RhAccountsViewFacet", "rhIsRelayable", [sel(fn)]))) missing.push(fn);
    if (missing.length) await at(ctx, "relayable", "RhAccountsAdminFacet", "rhSetRelayable", [missing.map(sel), true]);

    let draw = 0n;
    if (ctx.net === "local") {
      draw = big(await read(ctx, "PrizeDrawViewFacet", "prizeDrawCount"));
      if (draw === 0n) {
        // the owner's own ledger SEND goes into the draw (topped up from the deployer's stand-in supply)
        await ownerLedgerSend(ctx, LOCAL_PRIZE * LOCAL_UNITS, "seed.prizeDraw");
        // the window starts at the draw's own block (startsAt 0) and ends a week after the chain's clock now
        // (the time machine moves it); claims run a month past that
        const now = big(await read(ctx, "HeroViewFacet", "heroBlockTime"));
        await at(ctx, "draw", "PrizeDrawAdminFacet", "prizeDrawCreate", [[[SEND, LOCAL_PRIZE, LOCAL_UNITS]], 0n, now + 7n * DAY, now + 37n * DAY]);
        draw = 1n;
      }
    }
    return { relayable: RELAYABLE, draw: Number(draw) };
  },
};

export const PRIZE_DRAW_SEEDS: Seed[] = [prizeDraw];
