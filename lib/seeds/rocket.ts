/**
 * Rocket Run is retired (the owner, 2026-12-13). What that means on a world, from its owner:
 *
 *   1. the module `sendrh.arcade` is paused, so `rhRocketLaunch` and `rhRocketBoard` refuse. A flight already in the
 *      air can still cash out, be revealed and be claimed, a boost already won lasts out its 24 hours, and past
 *      flights stay on record (RhArcadeFacet; ARCADE.md, "Retired"). Just Spin It lives in the same module and only
 *      reads pure views, so it plays on;
 *   2. no Season Hall challenge asks for a flight: the two that did (the standing set's "Fly Rocket Run" and Season 2's
 *      "Cash out a Rocket Run flight") are swapped in place for `CHECK_IN` and `TEN_GHOSTS`, the same week and XP. A
 *      claim already made stays made, with its XP.
 *
 * `rocketRetireCalls(read, selector)` says what a world still needs from its owner (game/upgrade.mjs runs them with the
 * Send Marketplace's fees): [] once it is all done. The seed does the same for a fresh world.
 */
import { encodeBytes32String } from "ethers";
import type { ChallengeSpec } from "./seasons.ts";
import type { Seed } from "./index.ts";

/** LibRhArcade.MODULE: what AdminFacet pauses. */
export const ROCKET_MODULE = encodeBytes32String("sendrh.arcade");

const ACCOUNT = 1; // (LibSeasons' argument modes, as seasons.ts names them)
const DEREF = 4;

/** In place of "Fly Rocket Run" (week 1): a paid check-in, ever (RhCheckInView.checkinAt). */
export const CHECK_IN: ChallengeSpec = { key: "checkin", region: "town", title: "Check in at the Send Power Tower", contract: "RhPointsViewFacet", fn: "rhCheckInState", mode: ACCOUNT, word: 0, week: 1, xp: 450, arg: 0n, min: 1n };
/** In place of Season 2's "Cash out a Rocket Run flight at 2× or more" (week 4): RhPointsView.eggsFound. */
export const TEN_GHOSTS: ChallengeSpec = { key: "ghosts10", region: "town", title: "Find 10 ghosts", contract: "RhPointsViewFacet", fn: "rhPoints", mode: ACCOUNT | DEREF, word: 8, week: 4, xp: 450, arg: 0n, min: 10n };

/** [selector, mode, word, week, xp, arg, min]: a challenge as the contract takes it. */
type Tuple = readonly [string, number, number, number, number, bigint, bigint];
const FAR = 60_000n; // a season nobody has given challenges of its own: it plays the standing set

/** The call list: `read(contract, fn, args)` reads the diamond, `selector(contract, fn)` is the ABI's. */
export async function rocketRetireCalls(read: (contract: string, fn: string, args?: unknown[]) => Promise<any>, selector: (contract: string, fn: string) => string) {
  const out: { key: string; label: string; contract: string; fn: string; args: unknown[]; what: string }[] = [];
  const label = "Rocket Run";
  const add = (key: string, contract: string, fn: string, args: unknown[], what: string) => out.push({ key: `rocket.${key}`, label, contract, fn, args, what });
  if (!(await read("AdminFacet", "adminIsPaused", [ROCKET_MODULE]))) add("pause", "AdminFacet", "adminSetPaused", [ROCKET_MODULE, true], "no new flights (sendrh.arcade paused; a flight in the air still lands)");

  // the challenges, wherever one still reads a flight
  const now = await read("SeasonsViewFacet", "seasonNow").catch(() => null);
  if (!now) return out; // (no Season Hall on this world)
  const flight = selector("RhArcadeViewFacet", "rhArcadeState").toLowerCase();
  const tuple = (c: ChallengeSpec, at: any): Tuple => [selector(c.contract, c.fn), c.mode, c.word, Number(at[3]), Number(at[4]), c.arg, c.min];
  const swap = (list: any[]) => list.map((c) => (String(c[0]).toLowerCase() !== flight ? [...c] : Number(c[2]) === 3 ? tuple(CHECK_IN, c) : tuple(TEN_GHOSTS, c)));
  const asks = (list: any[]) => list.some((c) => String(c[0]).toLowerCase() === flight);
  const [standing, far] = await read("SeasonsViewFacet", "seasonChallenges", [FAR]);
  if (!far && asks(standing)) add("standing", "SeasonsAdminFacet", "seasonSetStandingChallenges", [swap(standing)], "the standing season challenges without a flight");
  // a season's own list, from the one running now (an ended season's can't be set) to two ahead
  const first = BigInt(now[0]) || 1n;
  for (let n = first; n <= first + 2n; n++) {
    const [list, own] = await read("SeasonsViewFacet", "seasonChallenges", [n]);
    if (own && asks(list)) add(`season${n}`, "SeasonsAdminFacet", "seasonSetChallenges", [n, swap(list)], `season ${n}'s challenges without a flight`);
  }
  return out;
}

const rocketRun: Seed = {
  id: "rocketRun",
  async run(ctx) {
    const { r, diamond } = ctx;
    const calls = await rocketRetireCalls((contract, fn, args = []) => r.read(diamond, contract, fn, args), (contract, fn) => r.iface(contract).getFunction(fn)!.selector);
    for (const c of calls) await r.send(`seed.rocketRun.${c.key}`, { to: diamond, contract: c.contract, fn: c.fn, args: c.args });
    return { retired: true };
  },
};

export const ROCKET_SEEDS: Seed[] = [rocketRun];
